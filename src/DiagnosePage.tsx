import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { ImagePlus, X } from "lucide-react";
import { PHOTO_TOO_LARGE, SCRIPT_BODY_LIMIT, preparePhoto } from "./compressPhoto";
import {
  diagnosisRequestBytes,
  requestDiagnosis,
  type DiagnosisReply,
  type Urgency,
} from "./diagnoseApi";

type ChatMessage = { role: "user" | "assistant"; text: string; reply?: DiagnosisReply };
type Photo = { previewUrl: string; base64: string; mimeType: "image/jpeg" };

const URGENCY_LABEL: Record<Urgency, string> = {
  emergency: "Emergency",
  urgent: "Urgent",
  soon: "Soon",
  routine: "Routine",
};

function isFollowUpOnly(reply: DiagnosisReply): boolean {
  if (reply.urgency === "emergency") return false;
  const causes = reply.possibleCauses.some((item) => item.trim());
  const steps = reply.nextSteps.some((item) => item.trim());
  return reply.needsFollowUp && !causes && !steps;
}

function AnswerMessage({ reply }: { reply: DiagnosisReply }) {
  if (isFollowUpOnly(reply)) {
    return <p className="answer-card answer-followup">{reply.message}</p>;
  }

  const emergency = reply.urgency === "emergency";
  const sections: { label: string; items: string[] }[] = [
    {
      label: "Possible causes",
      items: reply.possibleCauses.length ? reply.possibleCauses : ["Not enough detail yet."],
    },
    {
      label: "Next steps",
      items: reply.nextSteps.length ? reply.nextSteps : ["Not enough detail yet."],
    },
    { label: "Who to see", items: [reply.seeDoctor] },
  ];

  return (
    <article className={`answer-card ${emergency ? "answer-card-emergency" : ""}`}>
      <p className="answer-summary">{reply.message}</p>
      <p className={`urgency-pill urgency-${reply.urgency}`}>{URGENCY_LABEL[reply.urgency]}</p>
      <div className="answer-sections">
        {sections.map((section) => (
          <section key={section.label} className="answer-section">
            <h2>{section.label}</h2>
            <ul>
              {section.items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <p className="answer-disclaimer">{reply.disclaimer}</p>
    </article>
  );
}

export default function DiagnosePage() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const sendingRef = useRef(false);

  const clearPhoto = () => {
    setPhoto((current) => {
      if (current) URL.revokeObjectURL(current.previewUrl);
      return null;
    });
    if (fileRef.current) fileRef.current.value = "";
  };

  const onPickPhoto = async (file: File | undefined) => {
    if (!file) return;
    try {
      const prepared = await preparePhoto(file);
      setPhoto((current) => {
        if (current) URL.revokeObjectURL(current.previewUrl);
        return prepared;
      });
      setError("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "unsupported format");
    }
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const field = event.currentTarget.elements.namedItem("problem");
    const text = (field instanceof HTMLTextAreaElement ? field.value : draft).trim();
    if (!text && !photo) {
      setError("Describe the problem or add a photo.");
      return;
    }
    if (loading || sendingRef.current) return;
    sendingRef.current = true;

    const release = () => {
      sendingRef.current = false;
    };

    const nextMessages: ChatMessage[] = [
      ...messages,
      { role: "user", text: text || "Photo attached." },
    ];
    const transcript = nextMessages
      .map((message) => `${message.role === "user" ? "User" : "Assistant"}: ${message.text}`)
      .join("\n");

    if (photo && diagnosisRequestBytes(transcript, photo.base64) > SCRIPT_BODY_LIMIT) {
      release();
      setError(PHOTO_TOO_LARGE);
      return;
    }

    setMessages(nextMessages);
    setDraft("");
    setError("");
    setLoading(true);

    try {
      const reply = await requestDiagnosis({
        transcript,
        photoBase64: photo?.base64,
        mimeType: photo?.mimeType,
      });
      setMessages((current) => [
        ...current,
        { role: "assistant", text: reply.message, reply },
      ]);
      clearPhoto();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "upload failed");
    } finally {
      release();
      setLoading(false);
    }
  };

  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const last = scroller.lastElementChild;
    if (!(last instanceof HTMLElement)) return;
    const top =
      last.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
    const next =
      last.offsetHeight > scroller.clientHeight
        ? top
        : Math.max(0, top + last.offsetHeight - scroller.clientHeight);
    scroller.scrollTo({ top: next, behavior: "smooth" });
  }, [messages, loading, error]);

  const onDraftKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const isEnter = event.key === "Enter" || event.code === "Enter";
    if (!isEnter || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    const text = event.currentTarget.value.trim();
    if (loading || sendingRef.current || !text) return;
    event.currentTarget.form?.requestSubmit();
  };

  return (
    <div className="liquid-glass flex max-h-[min(42rem,calc(100dvh-7.5rem))] w-full max-w-xl flex-col rounded-3xl px-4 py-5 sm:px-6 sm:py-6">
      <div className="relative z-10 flex min-h-0 flex-1 flex-col">
        <p className="text-sm font-light text-white/70">
          Describe a problem, add a photo, or both. This is not a medical diagnosis.
        </p>

        <div ref={scrollRef} className="chat-scroll mt-4 min-h-28 flex-1 space-y-3 overflow-y-auto pr-1">
          {messages.length === 0 && (
            <p className="text-sm font-light text-white/50">Your notes will appear here.</p>
          )}
          {messages.map((message, index) =>
            message.reply ? (
              <AnswerMessage key={`${message.role}-${index}`} reply={message.reply} />
            ) : (
              <p
                key={`${message.role}-${index}`}
                className={`max-w-[90%] rounded-2xl px-3 py-2 text-sm font-light leading-relaxed ${
                  message.role === "user"
                    ? "ml-auto bg-white/15 text-white"
                    : "bg-white/10 text-white/90"
                }`}
              >
                {message.text}
              </p>
            ),
          )}
          {loading && (
            <p className="text-sm font-light text-white/70" role="status" aria-live="polite">
              Looking at this…
            </p>
          )}
        </div>

        <form className="mt-4 shrink-0" onSubmit={onSubmit}>
          {photo && (
            <div className="mb-3 flex items-center gap-3">
              <img
                src={photo.previewUrl}
                alt="Selected problem"
                className="h-16 w-16 rounded-xl object-cover"
              />
              <button
                type="button"
                className="inline-flex items-center gap-1 text-xs font-medium text-white/80"
                onClick={clearPhoto}
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.5} />
                Remove photo
              </button>
            </div>
          )}
          {error && (
            <p className="mb-3 text-sm font-light text-white" role="alert">
              {error}
            </p>
          )}
          <label className="sr-only" htmlFor="problem">
            Describe the problem
          </label>
          <textarea
            id="problem"
            name="problem"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onDraftKeyDown}
            enterKeyHint="send"
            rows={3}
            placeholder="What are you noticing?"
            className="w-full resize-none rounded-2xl bg-white/10 px-3 py-2 text-sm font-light text-white outline-none placeholder:text-white/40"
            disabled={loading}
          />
          <div className="mt-3 flex items-center justify-between gap-3">
            <button
              type="button"
              className="inline-flex items-center gap-2 text-sm font-medium text-white/80"
              onClick={() => fileRef.current?.click()}
              disabled={loading}
            >
              <ImagePlus className="h-4 w-4" strokeWidth={1.5} />
              Add photo
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
              className="hidden"
              onChange={(event) => {
                void onPickPhoto(event.target.files?.[0]);
              }}
            />
            <button
              type="submit"
              disabled={loading}
              className="rounded-full bg-white/15 px-4 py-2 text-sm font-medium text-white transition duration-300 hover:bg-white/25 disabled:opacity-60"
            >
              {loading ? "Looking at this…" : "Submit"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
