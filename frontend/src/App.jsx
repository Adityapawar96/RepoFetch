import { lazy, Suspense, useCallback, useEffect, useState } from "react";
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

const LandingPage = lazy(() => import("./components/LandingPage.jsx"));
const AuthGate = lazy(() => import("./AuthGate.jsx"));

export default function App() {
  const { isDark, toggleTheme } = useTheme();
  const [authView, setAuthView] = useState("landing");
  const [authActive, setAuthActive] = useState(shouldBootAuthImmediately);
  const [probeReady, setProbeReady] = useState(false);

  // After landing paints, lazily probe for an existing session cookie without competing with FCP/LCP.
  useEffect(() => {
    if (authActive) return undefined;
    const id = setTimeout(() => setProbeReady(true), 1200);
    return () => clearTimeout(id);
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
      <Suspense fallback={<div className="min-h-dvh bg-[var(--rf-surface)]" />}>
        <LandingPage
          isDark={isDark}
          onToggleTheme={toggleTheme}
          onOpenAuth={(mode) => {
            setAuthView(mode === "signup" ? "signup" : "signin");
            setAuthActive(true);
          }}
        />
      </Suspense>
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
