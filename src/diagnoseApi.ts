import { auth } from "./auth";
import { weegloo } from "./weegloo.config";

export type Urgency = "emergency" | "urgent" | "soon" | "routine";

export type DiagnosisReply = {
  needsFollowUp: boolean;
  message: string;
  urgency: Urgency;
  possibleCauses: string[];
  nextSteps: string[];
  seeDoctor: string;
  disclaimer: string;
};

export type DiagnosisRequest = {
  transcript: string;
  photoBase64?: string;
  mimeType?: string;
};

const DISCLAIMER = "This is not a medical diagnosis";

function asStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.trim() !== "");
}

function asUrgency(value: unknown): Urgency {
  const urgency = typeof value === "string" ? value.toLowerCase() : "";
  if (urgency === "emergency" || urgency === "urgent" || urgency === "soon" || urgency === "routine") {
    return urgency;
  }
  return "routine";
}

function readReply(value: unknown): DiagnosisReply {
  const body = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const urgency = asUrgency(body.urgency);
  const emergency = urgency === "emergency";
  return {
    needsFollowUp: emergency ? false : body.needsFollowUp === true,
    message:
      typeof body.message === "string" && body.message.trim()
        ? body.message
        : emergency
          ? "This may be an emergency. Call 112 or get urgent care immediately."
          : "I need a little more detail before I can suggest a next step.",
    urgency,
    possibleCauses: asStringList(body.possibleCauses),
    nextSteps: emergency
      ? ["Call 112 now, or go to the nearest emergency department."]
      : asStringList(body.nextSteps),
    seeDoctor:
      typeof body.seeDoctor === "string" && body.seeDoctor.trim()
        ? body.seeDoctor
        : emergency
          ? "Emergency services"
          : "A clinician who can examine this in person",
    disclaimer: DISCLAIMER,
  };
}

const CLIENT_WAIT_MS = 45_000;
export const TOO_LONG = "took too long";
export const PHOTO_TOO_LARGE = "photo too large";
export const UPLOAD_FAILED = "upload failed";
export const SIGN_IN = "Sign in to continue.";

/** Bytes of the JSON body `requestDiagnosis` will send. */
export function diagnosisRequestBytes(transcript: string, photoBase64?: string): number {
  const body = JSON.stringify({
    transcript,
    ...(photoBase64 ? { photoBase64, mimeType: "image/jpeg" } : {}),
  });
  return new TextEncoder().encode(body).length;
}

function errorText(error: unknown): string {
  if (typeof error === "string") return error;
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string") return message;
  }
  return "";
}

function isTimeout(status: number, text: string): boolean {
  if (status === 504 || /took too long|timed out|timeout/i.test(text)) return true;
  return status === 502 && /bad gateway|<html/i.test(text);
}

export async function requestDiagnosis(input: DiagnosisRequest): Promise<DiagnosisReply> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CLIENT_WAIT_MS);
  const accessToken = await auth.getAccessToken();
  if (!accessToken) throw new Error(SIGN_IN);

  let response: Response;
  try {
    response = await fetch(
      `https://script.weegloo.com/v1/spaces/${weegloo.spaceId}/scripts/${weegloo.scriptId}/execute`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          transcript: input.transcript,
          ...(input.photoBase64
            ? { photoBase64: input.photoBase64, mimeType: "image/jpeg" }
            : {}),
        }),
      },
    );
  } catch (caught) {
    if (caught instanceof DOMException && caught.name === "AbortError") {
      throw new Error(TOO_LONG);
    }
    throw new Error(UPLOAD_FAILED);
  } finally {
    clearTimeout(timer);
  }

  let payload: unknown = null;
  const raw = await response.text();
  try {
    payload = raw ? JSON.parse(raw) : null;
  } catch {
    if (response.status === 413 || isTimeout(response.status, raw)) {
      throw new Error(response.status === 413 ? PHOTO_TOO_LARGE : TOO_LONG);
    }
    throw new Error(UPLOAD_FAILED);
  }

  const envelope = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
  if (!response.ok || envelope.error) {
    const text = errorText(envelope.error) || raw;
    if (response.status === 413) throw new Error(PHOTO_TOO_LARGE);
    if (response.status === 401 || response.status === 403) throw new Error(SIGN_IN);
    throw new Error(isTimeout(response.status, text) ? TOO_LONG : UPLOAD_FAILED);
  }

  return readReply(envelope.return);
}
