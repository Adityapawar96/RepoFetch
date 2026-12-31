import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import LandingPage from "./components/LandingPage.jsx";
import { useTheme } from "./lib/theme.js";

const SESSION_HINT_KEY = "repofetch-has-session";

function shouldBootAuthImmediately() {
  if (typeof window === "undefined") return true;
  if (/[?&](code|state|verifier|token|neon_auth|session)=/i.test(window.location.search)) {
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
  const [authActive, setAuthActive] = useState(shouldBootAuthImmediately);
  const [probeReady, setProbeReady] = useState(false);

  // Defer the silent session cookie probe for signed-out visitors until idle or first interaction
  // so @neon/auth / better-auth / zod never block initial mobile main-thread rendering.
  // Signed-in users already have SESSION_HINT_KEY='1' and boot AuthGate immediately above.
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
      <Suspense fallback={<div className="min-h-dvh bg-[var(--rf-ground)]" />}>
        <AuthGate
          authView={authView}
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
