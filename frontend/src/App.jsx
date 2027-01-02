import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import LandingPage from "./components/LandingPage.jsx";
import LoadingScreen from "./components/LoadingScreen.jsx";
import { useTheme } from "./lib/theme.js";

const SESSION_HINT_KEY = "repofetch-has-session";
const OAUTH_PENDING_KEY = "repofetch-oauth-pending";
const OAUTH_PENDING_TTL_MS = 2 * 60 * 1000;

function hasFreshOAuthPending() {
  try {
    const raw = window.localStorage.getItem(OAUTH_PENDING_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    if (!Number.isFinite(ts) || Date.now() - ts > OAUTH_PENDING_TTL_MS) {
      window.localStorage.removeItem(OAUTH_PENDING_KEY);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function hasAuthCallbackParam() {
  return /[?&][^=]*(?:code|state|verifier|token|neon_auth|session|oauth)[^=]*=/i.test(
    window.location.search
  );
}

function shouldBootAuthImmediately() {
  if (typeof window === "undefined") return true;
  if (hasAuthCallbackParam() || hasFreshOAuthPending()) {
    return true;
  }
  try {
    return window.localStorage.getItem(SESSION_HINT_KEY) === "1";
  } catch {
    return false;
  }
}

const AuthGate = lazy(() => import("./AuthGate.jsx"));

export default function App() {
  const { isDark, toggleTheme } = useTheme();
  const [authView, setAuthView] = useState("landing");
  const [initialBootMessage] = useState(() =>
    typeof window !== "undefined" && (hasAuthCallbackParam() || hasFreshOAuthPending())
      ? "Signing you in…"
      : "Restoring your session…"
  );
  const [authActive, setAuthActive] = useState(shouldBootAuthImmediately);
  const [probeReady, setProbeReady] = useState(false);

  // Defer the silent session cookie probe for signed-out visitors until idle or first interaction
  // so @neon/auth / better-auth / zod never block initial mobile main-thread rendering.
  // Signed-in users and OAuth callbacks boot AuthGate immediately above with LoadingScreen.
  useEffect(() => {
    if (authActive) return undefined;
    let triggered = false;
    const trigger = () => {
      if (triggered) return;
      triggered = true;
      setProbeReady(true);
      cleanup();
    };
    const onInteract = () => trigger();
    window.addEventListener("pointerdown", onInteract, { once: true, passive: true });
    window.addEventListener("keydown", onInteract, { once: true, passive: true });
    window.addEventListener("touchstart", onInteract, { once: true, passive: true });

    let idleId = null;
    let timerId = null;
    if (typeof window.requestIdleCallback === "function") {
      timerId = setTimeout(() => {
        idleId = window.requestIdleCallback(trigger, { timeout: 2000 });
      }, 5000);
    } else {
      timerId = setTimeout(trigger, 6000);
    }

    const cleanup = () => {
      window.removeEventListener("pointerdown", onInteract);
      window.removeEventListener("keydown", onInteract);
      window.removeEventListener("touchstart", onInteract);
      if (timerId != null) clearTimeout(timerId);
      if (idleId != null && typeof window.cancelIdleCallback === "function") {
        window.cancelIdleCallback(idleId);
      }
    };
    return cleanup;
  }, [authActive]);

  const handleSessionResolved = useCallback((user) => {
    if (user) setAuthActive(true);
  }, []);

  if (authActive || authView !== "landing") {
    return (
      <Suspense fallback={<LoadingScreen message={initialBootMessage} />}>
        <AuthGate
          authView={authView}
          bootMessage={initialBootMessage}
          onChangeAuthView={(next) => {
            setAuthView(next);
            if (next === "landing") setAuthActive(false);
          }}
          onSessionResolved={handleSessionResolved}
          isDark={isDark}
          toggleTheme={toggleTheme}
        />
      </Suspense>
    );
  }

  return (
    <>
      <LandingPage
        isDark={isDark}
        onToggleTheme={toggleTheme}
        onOpenAuth={(mode) => {
          setAuthView(mode === "signup" ? "signup" : "signin");
          setAuthActive(true);
        }}
      />
      {probeReady && (
        <Suspense fallback={null}>
          <AuthGate
            silent
            authView="landing"
            onSessionResolved={handleSessionResolved}
            isDark={isDark}
            toggleTheme={toggleTheme}
          />
        </Suspense>
      )}
    </>
  );
}
