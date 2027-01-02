import { lazy, Suspense, useEffect, useRef, useState } from "react";
import LoadingScreen from "./components/LoadingScreen.jsx";
import { authClient } from "./lib/auth.js";

const SESSION_HINT_KEY = "repofetch-has-session";
const OAUTH_PENDING_KEY = "repofetch-oauth-pending";
const AuthScreen = lazy(() => import("./components/AuthScreen.jsx"));
const WorkspaceApp = lazy(() => import("./WorkspaceApp.jsx"));

/**
 * Lazy-loaded Neon Auth session gatekeeper so @neon/auth, better-auth, and zod
 * never block initial landing page paint for signed-out visitors.
 */
export default function AuthGate({
  authView,
  bootMessage = "Restoring your session…",
  onChangeAuthView,
  onSessionResolved,
  silent = false,
  isDark,
  toggleTheme,
}) {
  const { data: sessionData, isPending: sessionPending, refetch: refetchSession } =
    authClient.useSession();
  const [signingIn, setSigningIn] = useState(false);
  const signinTimerRef = useRef(null);
  const user = sessionData?.user || null;

  useEffect(() => () => {
    if (signinTimerRef.current) clearTimeout(signinTimerRef.current);
  }, []);

  useEffect(() => {
    if (sessionPending) return;
    try {
      window.localStorage.removeItem(OAUTH_PENDING_KEY);
      if (user) {
        window.localStorage.setItem(SESSION_HINT_KEY, "1");
      } else {
        window.localStorage.removeItem(SESSION_HINT_KEY);
      }
    } catch {
      // Storage may be blocked; auth state still works via session API.
    }
    if (user) setSigningIn(false);
    onSessionResolved?.(user);
  }, [sessionPending, user, onSessionResolved]);

  if (silent) return null;

  if (sessionPending || (signingIn && !user)) {
    return (
      <LoadingScreen
        message={signingIn ? "Signing you in…" : bootMessage}
        detail="Checking your account and preparing your workspace."
      />
    );
  }

  if (!user) {
    return (
      <Suspense fallback={<div className="min-h-dvh bg-[var(--rf-sidebar)]" />}>
        <AuthScreen
          initialMode={authView === "signup" ? "signup" : "signin"}
          onBack={() => {
            try {
              window.localStorage.removeItem(OAUTH_PENDING_KEY);
            } catch {
              // Ignore storage errors.
            }
            onChangeAuthView?.("landing");
          }}
          onAuthenticated={async () => {
            setSigningIn(true);
            try {
              window.localStorage.setItem(SESSION_HINT_KEY, "1");
            } catch {
              // Ignore storage errors.
            }
            try {
              await refetchSession?.();
            } finally {
              // Keep loading until useSession flips to user; if it fails, recover safely.
              if (signinTimerRef.current) clearTimeout(signinTimerRef.current);
              signinTimerRef.current = setTimeout(() => {
                signinTimerRef.current = null;
                setSigningIn(false);
              }, 6000);
            }
          }}
          isDark={isDark}
          onToggleTheme={toggleTheme}
        />
      </Suspense>
    );
  }

  return (
    <Suspense fallback={<LoadingScreen message="Loading your workspace…" />}>
      <WorkspaceApp
        user={user}
        refetchSession={refetchSession}
        isDark={isDark}
        toggleTheme={toggleTheme}
      />
    </Suspense>
  );
}
