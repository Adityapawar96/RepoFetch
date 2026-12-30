import { lazy, Suspense, useEffect } from "react";
import { Spinner } from "./components/ui/progress.jsx";
import { authClient } from "./lib/auth.js";
import { useDelayedVisible } from "./lib/useDelayedVisible.js";

const SESSION_HINT_KEY = "repofetch-has-session";
const AuthScreen = lazy(() => import("./components/AuthScreen.jsx"));
const WorkspaceApp = lazy(() => import("./WorkspaceApp.jsx"));

/**
 * Lazy-loaded Neon Auth session gatekeeper so @neon/auth, better-auth, and zod
 * never block initial landing page paint for signed-out visitors.
 */
export default function AuthGate({
  authView,
  onChangeAuthView,
  onSessionResolved,
  silent = false,
  isDark,
  toggleTheme,
}) {
  const { data: sessionData, isPending: sessionPending, refetch: refetchSession } =
    authClient.useSession();
  const user = sessionData?.user || null;
  const showSessionSplash = useDelayedVisible(sessionPending && !silent, 250);

  useEffect(() => {
    if (sessionPending) return;
    try {
      if (user) {
        window.localStorage.setItem(SESSION_HINT_KEY, "1");
      } else {
        window.localStorage.removeItem(SESSION_HINT_KEY);
      }
    } catch {
      // Storage may be blocked; auth state still works via session API.
    }
    onSessionResolved?.(user);
  }, [sessionPending, user, onSessionResolved]);

  if (silent) return null;

  if (sessionPending) {
    return (
      <div className="flex h-dvh w-full flex-col items-center justify-center gap-3 bg-[var(--rf-ground)] text-[var(--rf-text)]">
        {showSessionSplash && (
          <div className="rf-fade-enter flex items-center gap-2.5 text-[14px] text-[var(--rf-text-muted)]">
            <Spinner size={15} label="Restoring session" />
            <span>Restoring session…</span>
          </div>
        )}
      </div>
    );
  }

  if (!user) {
    return (
      <Suspense fallback={<div className="min-h-dvh bg-[var(--rf-sidebar)]" />}>
        <AuthScreen
          initialMode={authView === "signup" ? "signup" : "signin"}
          onBack={() => onChangeAuthView?.("landing")}
          onAuthenticated={() => refetchSession?.()}
          isDark={isDark}
          onToggleTheme={toggleTheme}
        />
      </Suspense>
    );
  }

  return (
    <Suspense fallback={<div className="min-h-dvh bg-[var(--rf-ground)]" />}>
      <WorkspaceApp
        user={user}
        refetchSession={refetchSession}
        isDark={isDark}
        toggleTheme={toggleTheme}
      />
    </Suspense>
  );
}
