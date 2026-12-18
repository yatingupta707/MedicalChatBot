import WeeglooServiceLogin from "weegloo-service-user";
import { weegloo } from "./weegloo.config";

export const auth = WeeglooServiceLogin.init({
  spaceId: weegloo.spaceId,
  provider: "google",
});

export function signIn(returnTo = window.location.pathname): void {
  void auth.login({ returnTo });
}

export function signOut(): void {
  void auth.logout();
}

/** Finish a Google return on this page. Gives back the path to open, when there is one. */
export async function finishSignIn(): Promise<string | null> {
  if (!window.location.search.includes("exchangeToken=")) return null;
  await auth.handleCallback();
  const next = auth.consumeReturnTo();
  if (next && next.startsWith("/") && !next.startsWith("//")) return next;
  return "/";
}
