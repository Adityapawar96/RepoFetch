import { useId, useState } from "react";
import { AlertCircle, Loader2, Moon, Sun } from "lucide-react";
import GitHubMark from "@/components/GitHubMark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { authClient, clearCachedToken } from "@/lib/auth";
import { cn } from "@/lib/utils";

function GoogleIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M12 10.2v3.9h5.5c-.2 1.3-1.6 3.9-5.5 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.9 1.5l2.6-2.5C16.9 3.5 14.7 2.5 12 2.5 6.8 2.5 2.5 6.8 2.5 12s4.3 9.5 9.5 9.5c5.5 0 9.1-3.9 9.1-9.3 0-.6-.1-1.1-.2-1.6H12z"
      />
    </svg>
  );
}

export default function AuthScreen({ onAuthenticated, isDark = false, onToggleTheme }) {
  const [mode, setMode] = useState("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [socialPending, setSocialPending] = useState(null);
  const [error, setError] = useState("");

  const nameId = useId();
  const emailId = useId();
  const passwordId = useId();

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setPending(true);
    clearCachedToken();

    try {
      if (mode === "signup") {
        const { data, error: authErr } = await authClient.signUp.email({
          email: email.trim(),
          password,
          name: name.trim() || email.trim().split("@")[0],
        });
        if (authErr) {
          setError(authErr.message || "Could not create account.");
          return;
        }
        if (data?.user && onAuthenticated) {
          await onAuthenticated(data.user);
        }
      } else {
        const { data, error: authErr } = await authClient.signIn.email({
          email: email.trim(),
          password,
        });
        if (authErr) {
          setError(authErr.message || "Invalid email or password.");
          return;
        }
        if (data?.user && onAuthenticated) {
          await onAuthenticated(data.user);
        }
      }
    } catch (err) {
      setError(err?.message || "Authentication failed. Please try again.");
    } finally {
      setPending(false);
    }
  }

  async function handleSocial(provider) {
    setError("");
    setSocialPending(provider);
    clearCachedToken();
    try {
      const result = await authClient.signIn.social({
        provider,
        callbackURL: window.location.origin,
      });
      if (result?.error) {
        setError(result.error.message || `Could not start ${provider} sign-in.`);
      }
    } catch (err) {
      setError(err?.message || `Could not start ${provider} sign-in.`);
    } finally {
      setSocialPending(null);
    }
  }

  const busy = pending || Boolean(socialPending);

  return (
    <div className="relative flex min-h-dvh w-full items-center justify-center bg-[var(--rf-ground)] px-4 py-10 text-[var(--rf-text)]">
      {onToggleTheme && (
        <Button
          variant="outline"
          size="icon-sm"
          onClick={onToggleTheme}
          title={isDark ? "Switch to light theme" : "Switch to dark theme"}
          aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
          className="fixed top-4 right-4"
        >
          {isDark ? (
            <Sun className="h-3.5 w-3.5" strokeWidth={1.8} />
          ) : (
            <Moon className="h-3.5 w-3.5" strokeWidth={1.8} />
          )}
        </Button>
      )}

      <div className="w-full max-w-[400px] overflow-hidden rounded-[16px] border border-[var(--rf-hairline)] bg-[var(--rf-surface)] shadow-[var(--rf-shadow-float)]">
        {/* Brand Header */}
        <div className="flex items-center justify-between border-b border-[var(--rf-hairline)] px-6 py-4">
          <span className="text-[16px] font-semibold tracking-tight text-[var(--rf-text)]">
            RepoFetch
          </span>
          <span className="text-[12px] font-medium text-[var(--rf-text-muted)]">
            {mode === "signin" ? "Sign in" : "Sign up"}
          </span>
        </div>

        <div className="space-y-4 p-6">
          <div>
            <h1 className="text-[20px] font-semibold tracking-tight text-[var(--rf-text)]">
              {mode === "signin" ? "Sign in to your workspace" : "Create your account"}
            </h1>
            <p className="mt-1.5 text-[14px] leading-relaxed text-[var(--rf-text-muted)]">
              Your repositories and documents stay private to your account.
            </p>
          </div>

          {/* Mode Tabs */}
          <div className="grid grid-cols-2 gap-1 rounded-[8px] bg-[var(--rf-sidebar)] p-1">
            <button
              type="button"
              onClick={() => {
                setMode("signin");
                setError("");
              }}
              className={cn(
                "min-h-10 cursor-pointer rounded-[6px] py-1.5 text-[13px] font-medium transition-colors lg:min-h-8",
                mode === "signin"
                  ? "bg-[var(--rf-surface)] text-[var(--rf-text)]"
                  : "text-[var(--rf-text-muted)] hover:text-[var(--rf-text)]"
              )}
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("signup");
                setError("");
              }}
              className={cn(
                "min-h-10 cursor-pointer rounded-[6px] py-1.5 text-[13px] font-medium transition-colors lg:min-h-8",
                mode === "signup"
                  ? "bg-[var(--rf-surface)] text-[var(--rf-text)]"
                  : "text-[var(--rf-text-muted)] hover:text-[var(--rf-text)]"
              )}
            >
              Sign up
            </button>
          </div>

          {/* Social OAuth */}
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => handleSocial("google")}
              className="justify-center"
            >
              {socialPending === "google" ? (
                <Loader2 className="spin-snap h-4 w-4" />
              ) : (
                <GoogleIcon />
              )}
              <span>Google</span>
            </Button>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => handleSocial("github")}
              className="justify-center"
            >
              {socialPending === "github" ? (
                <Loader2 className="spin-snap h-4 w-4" />
              ) : (
                <GitHubMark className="h-4 w-4 shrink-0" />
              )}
              <span>GitHub</span>
            </Button>
          </div>

          <div className="flex items-center gap-3 text-xs font-medium text-[var(--rf-text-muted)]">
            <span className="h-px flex-1 bg-[var(--rf-hairline)]" />
            <span>or email</span>
            <span className="h-px flex-1 bg-[var(--rf-hairline)]" />
          </div>

          {error && (
            <div
              className="flex items-start gap-2 rounded-[20px] bg-[var(--rf-danger-bg)] p-3 text-[13px] leading-relaxed text-[var(--rf-danger-text)]"
              role="alert"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--rf-danger)]" strokeWidth={1.9} />
              <span className="break-words">{error}</span>
            </div>
          )}

          {/* Email/Password Form */}
          <form onSubmit={handleSubmit} className="space-y-3">
            {mode === "signup" && (
              <div className="space-y-1.5">
                <label htmlFor={nameId} className="block pl-2 text-xs font-medium text-[var(--rf-text-muted)]">
                  Name
                </label>
                <Input
                  id={nameId}
                  type="text"
                  autoComplete="name"
                  placeholder="Your name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  disabled={busy}
                />
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor={emailId} className="block pl-2 text-xs font-medium text-[var(--rf-text-muted)]">
                Email
              </label>
              <Input
                id={emailId}
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                disabled={busy}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor={passwordId} className="block pl-2 text-xs font-medium text-[var(--rf-text-muted)]">
                Password
              </label>
              <Input
                id={passwordId}
                type="password"
                autoComplete={mode === "signup" ? "new-password" : "current-password"}
                placeholder={mode === "signup" ? "At least 8 characters" : "••••••••"}
                minLength={mode === "signup" ? 8 : undefined}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                disabled={busy}
              />
            </div>

            <Button type="submit" disabled={busy} className="mt-1 w-full">
              {pending ? (
                <>
                  <Loader2 className="spin-snap h-4 w-4" strokeWidth={2.2} />
                  <span>{mode === "signup" ? "Creating account" : "Signing in"}</span>
                </>
              ) : (
                <span>{mode === "signup" ? "Create account" : "Sign in"}</span>
              )}
            </Button>
          </form>
        </div>

        <div className="bg-[var(--rf-surface-elevated)]/70 px-6 py-3.5 text-center text-xs text-[var(--rf-text-muted)]">
          Secured by Neon Auth · Per-user Postgres RLS
        </div>
      </div>
    </div>
  );
}
