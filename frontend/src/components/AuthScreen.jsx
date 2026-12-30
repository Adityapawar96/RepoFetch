import { useId, useState } from "react";
import { AlertCircle, ArrowLeft, Moon, Sun } from "lucide-react";
import GitHubMark from "@/components/GitHubMark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { authClient, clearCachedToken } from "@/lib/auth";
import { cn } from "@/lib/utils";

function GoogleIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

export default function AuthScreen({
  onAuthenticated,
  isDark = false,
  onToggleTheme,
  initialMode = "signin",
  onBack = null,
}) {
  const [mode, setMode] = useState(initialMode === "signup" ? "signup" : "signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [socialPending, setSocialPending] = useState(null);
  const [error, setError] = useState("");
  const [errorSeq, setErrorSeq] = useState(0);

  function showError(msg) {
    setError(msg);
    setErrorSeq((n) => n + 1);
  }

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
          showError(authErr.message || "Could not create account.");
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
          showError(authErr.message || "Invalid email or password.");
          return;
        }
        if (data?.user && onAuthenticated) {
          await onAuthenticated(data.user);
        }
      }
    } catch (err) {
      showError(err?.message || "Authentication failed. Please try again.");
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
        showError(result.error.message || `Could not start ${provider} sign-in.`);
      }
    } catch (err) {
      showError(err?.message || `Could not start ${provider} sign-in.`);
    } finally {
      setSocialPending(null);
    }
  }

  const busy = pending || Boolean(socialPending);

  return (
    <div className="relative flex min-h-dvh w-full items-center justify-center bg-[var(--rf-sidebar)] px-4 py-10 text-[var(--rf-text)]">
      {onToggleTheme && (
        <Button
          variant="outline"
          size="icon-sm"
          onClick={onToggleTheme}
          title={isDark ? "Switch to light theme" : "Switch to dark theme"}
          aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
          className="rf-top-safe rf-right-safe fixed"
        >
          {isDark ? (
            <Sun className="h-3.5 w-3.5" strokeWidth={1.8} />
          ) : (
            <Moon className="h-3.5 w-3.5" strokeWidth={1.8} />
          )}
        </Button>
      )}

      <div className="w-full max-w-[400px] overflow-hidden rounded-[var(--rf-radius-dialog)] border border-[var(--rf-hairline)] bg-[var(--rf-surface)] shadow-[var(--rf-shadow-float)]">
        {/* Brand Header */}
        <div className="flex items-center justify-between border-b border-[var(--rf-hairline)] px-6 py-4">
          <span className="text-[16px] font-semibold tracking-tight text-[var(--rf-text)]">
            RepoFetch
          </span>
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="rf-pressable inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-[var(--rf-radius-btn)] px-2 text-[13px] font-medium text-[var(--rf-text-muted)] hover:bg-[var(--rf-surface-hover)] hover:text-[var(--rf-text)] lg:min-h-8"
            >
              <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.8} />
              <span>Back</span>
            </button>
          )}
        </div>

        <div className="space-y-4 p-6">
          <div>
            <h1 className="text-[20px] font-semibold tracking-tight text-[var(--rf-text)]">
              {mode === "signin" ? "Sign in to your workspace" : "Create your account"}
            </h1>
            <p className="mt-1.5 text-[14px] leading-relaxed text-[var(--rf-text-muted)]">
              Your repositories and documents are isolated between RepoFetch accounts.
            </p>
          </div>

          {/* Mode Tabs (recessed Instrument track) */}
          <div className="grid grid-cols-2 gap-1 rounded-[var(--rf-radius-btn)] bg-[color-mix(in_srgb,var(--rf-text)_6%,transparent)] p-[3px]">
            <button
              type="button"
              onClick={() => {
                setMode("signin");
                setError("");
              }}
              className={cn(
                "rf-pressable min-h-11 cursor-pointer rounded-[7px] py-1.5 text-[13px] font-medium lg:min-h-8",
                mode === "signin"
                  ? "bg-[var(--rf-surface)] text-[var(--rf-text)] shadow-[0_1px_2px_rgba(0,0,0,0.08)] ring-1 ring-inset ring-[var(--rf-hairline)] dark:bg-[var(--rf-surface-hover)]"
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
                "rf-pressable min-h-11 cursor-pointer rounded-[7px] py-1.5 text-[13px] font-medium lg:min-h-8",
                mode === "signup"
                  ? "bg-[var(--rf-surface)] text-[var(--rf-text)] shadow-[0_1px_2px_rgba(0,0,0,0.08)] ring-1 ring-inset ring-[var(--rf-hairline)] dark:bg-[var(--rf-surface-hover)]"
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
              loading={socialPending === "google"}
              onClick={() => handleSocial("google")}
              className="justify-center"
            >
              <GoogleIcon />
              <span>Google</span>
            </Button>
            <Button
              variant="outline"
              disabled={busy}
              loading={socialPending === "github"}
              onClick={() => handleSocial("github")}
              className="justify-center"
            >
              <GitHubMark className="h-4 w-4 shrink-0" />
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
              key={errorSeq}
              data-state="error"
              className="rf-error-shake flex items-start gap-2 rounded-[var(--rf-radius-btn)] border border-[var(--rf-danger)]/35 bg-[var(--rf-danger-bg)] p-3 text-[13px] leading-relaxed text-[var(--rf-danger-text)]"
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
                <label htmlFor={nameId} className="block text-xs font-medium text-[var(--rf-text-muted)]">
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
              <label htmlFor={emailId} className="block text-xs font-medium text-[var(--rf-text-muted)]">
                Email
              </label>
              <Input
                id={emailId}
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                aria-invalid={Boolean(error) || undefined}
                required
                disabled={busy}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor={passwordId} className="block text-xs font-medium text-[var(--rf-text-muted)]">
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
                aria-invalid={Boolean(error) || undefined}
                required
                disabled={busy}
              />
            </div>

            <Button type="submit" disabled={busy} loading={pending} className="mt-1 w-full">
              <span>{mode === "signup" ? "Create account" : "Sign in"}</span>
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}
