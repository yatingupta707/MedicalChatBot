import { useCallback, useEffect, useRef, useState } from "react";
import { CircleUserRound } from "lucide-react";
import { auth, finishSignIn, signIn, signOut } from "./auth";
import DiagnosePage from "./DiagnosePage";

const VIDEO_SRC = "/hero.mp4";
const POSTER_SRC = "/hero-poster.jpg";

function usePath() {
  const [path, setPath] = useState(() => window.location.pathname);

  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const navigate = useCallback((next: string) => {
    if (window.location.pathname !== next) {
      window.history.pushState({}, "", next);
    }
    setPath(next);
  }, []);

  return [path, navigate] as const;
}

function Logo() {
  return (
    <svg
      viewBox="0 0 256 256"
      className="h-8 w-8 md:h-9 md:w-9"
      fill="white"
      aria-hidden="true"
    >
      <path d="M 128 128 C 198.692 128 256 185.308 256 256 L 151.883 256 C 149.812 220.307 120.213 192 84 192 C 47.787 192 18.188 220.307 16.117 256 L 0 256 C 0 185.308 57.308 128 128 128 Z M 104.117 0 C 106.188 35.694 135.787 64 172 64 C 208.213 64 237.812 35.694 239.883 0 L 256 0 C 256 70.692 198.692 128 128 128 C 57.308 128 0 70.692 0 0 Z" />
    </svg>
  );
}

function AccountButton({
  signedIn,
  onChange,
}: {
  signedIn: boolean;
  onChange: () => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="relative">
      <button
        type="button"
        className="liquid-glass flex h-10 w-10 items-center justify-center rounded-full"
        aria-label={signedIn ? "Account menu" : "Sign in"}
        aria-expanded={signedIn ? open : undefined}
        onClick={() => {
          if (!signedIn) {
            signIn(window.location.pathname);
            return;
          }
          setOpen((current) => !current);
        }}
      >
        <CircleUserRound className="h-5 w-5 text-white/80" strokeWidth={1.5} />
      </button>
      {signedIn && open && (
        <button
          type="button"
          className="liquid-glass absolute right-0 z-30 mt-2 rounded-full px-4 py-2 text-sm font-medium text-white"
          onClick={() => {
            setOpen(false);
            signOut();
            onChange();
          }}
        >
          Sign out
        </button>
      )}
    </div>
  );
}

export default function App() {
  const [path, navigate] = usePath();
  const [signedIn, setSignedIn] = useState(() => auth.isLoggedIn());
  const [authReady, setAuthReady] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const diagnosing = path === "/diagnose";
  const [reduceMotion, setReduceMotion] = useState(
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const [videoFailed, setVideoFailed] = useState(false);
  const showVideo = !reduceMotion && !videoFailed;

  const go = (next: string) => {
    navigate(next);
  };

  useEffect(() => {
    if (path === "/approach") navigate("/");
  }, [path, navigate]);

  useEffect(() => {
    const stop = auth.onChange(() => setSignedIn(auth.isLoggedIn()));
    let cancelled = false;
    void finishSignIn()
      .then((next) => {
        if (cancelled) return;
        setSignedIn(auth.isLoggedIn());
        setAuthReady(true);
        if (next) navigate(next);
      })
      .catch(() => {
        if (cancelled) return;
        setSignedIn(auth.isLoggedIn());
        setAuthReady(true);
      });
    return () => {
      cancelled = true;
      stop();
    };
  }, [navigate]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReduceMotion(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    if (!showVideo) return;
    const video = videoRef.current;
    if (!video) return;
    void video.play().catch(() => setVideoFailed(true));
  }, [showVideo]);

  return (
    <section className="relative flex h-screen flex-col overflow-hidden bg-black font-sans text-white">
      {showVideo ? (
        <video
          ref={videoRef}
          className={`pointer-events-none absolute inset-0 h-full w-full object-cover ${
            diagnosing ? "diagnose-video" : ""
          }`}
          src={VIDEO_SRC}
          poster={POSTER_SRC}
          autoPlay
          loop
          muted
          playsInline
          aria-hidden="true"
          onError={() => setVideoFailed(true)}
        />
      ) : (
        <img
          src={POSTER_SRC}
          alt=""
          className="pointer-events-none absolute inset-0 h-full w-full object-cover"
        />
      )}

      <nav
        aria-label="Primary"
        className="relative z-20 flex items-center justify-between px-5 pt-6 sm:px-8 sm:pt-8 md:px-16 lg:px-20"
      >
        <a
          href="/"
          aria-label="Vibrant Wellness"
          onClick={(event) => {
            event.preventDefault();
            go("/");
          }}
        >
          <Logo />
        </a>

        <AccountButton signedIn={signedIn} onChange={() => setSignedIn(auth.isLoggedIn())} />
      </nav>

      <main
        className={`relative z-10 flex min-h-0 flex-1 ${
          diagnosing
            ? "items-center justify-center overflow-y-auto px-4 py-6 sm:px-8"
            : "items-center justify-center overflow-y-auto px-5 py-8 sm:px-8"
        }`}
      >
        {diagnosing ? (
          !authReady ? (
            <p className="text-sm font-light text-white/80" role="status">
              Checking…
            </p>
          ) : signedIn ? (
            <DiagnosePage />
          ) : (
            <div className="liquid-glass w-full max-w-xl rounded-3xl px-6 py-8 text-center sm:px-8 sm:py-10">
              <div className="relative z-10">
                <h1 className="text-2xl font-normal text-white sm:text-3xl">Please log in first</h1>
                <p className="mt-3 text-sm font-light text-white/70">
                  Sign in with Google to use the assistant.
                </p>
                <button
                  type="button"
                  className="liquid-glass mt-6 rounded-full px-6 py-3 text-sm font-medium text-white"
                  onClick={() => signIn("/diagnose")}
                >
                  <span className="relative z-10">Log in with Google</span>
                </button>
              </div>
            </div>
          )
        ) : (
          <div className="flex w-full max-w-4xl flex-col items-center text-center">
            <p className="text-[11px] font-medium tracking-[0.22em] text-white/80 uppercase sm:text-xs">
              AI HEALTH ASSISTANT
            </p>

            <h1 className="home-headline font-serif mt-4 text-[2.35rem] leading-[1.08] font-medium text-white italic sm:mt-5 sm:text-5xl md:text-6xl lg:text-7xl">
              Diagnose your Body,
              <br />
              Yourself.
            </h1>

            <p className="mt-4 max-w-3xl text-sm leading-relaxed font-light text-white/80 sm:mt-5 sm:text-base md:text-lg">
              Describe a symptom or share a photo, and get clear AI guidance on what to do next.
            </p>

            <button
              type="button"
              className="diagnosis-cta mt-8 sm:mt-10"
              onClick={() => go("/diagnose")}
            >
              Begin your diagnosis
            </button>
          </div>
        )}
      </main>
    </section>
  );
}
