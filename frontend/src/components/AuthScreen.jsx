import { useId, useRef, useState } from "react";
import { AlertCircle, ArrowLeft, Eye, EyeOff, Moon, Sun } from "lucide-react";
import Logo from "@/components/Logo";
import GitHubMark from "@/components/GitHubMark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { authClient, clearCachedToken } from "@/lib/auth";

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
  const [showPassword, setShowPassword] = useState(false);
  const [pending, setPending] = useState(false);
  const [socialPending, setSocialPending] = useState(null);
  const [error, setError] = useState("");
  const [errorSource, setErrorSource] = useState(null);
  const [errorSeq, setErrorSeq] = useState(0);
  const signinTabRef = useRef(null);
  const signupTabRef = useRef(null);

  function showError(msg, source = "form") {
    setError(msg);
    setErrorSource(source);
    setErrorSeq((n) => n + 1);
  }

  const nameId = useId();
  const emailId = useId();
  const passwordId = useId();
  const errorId = useId();

  function switchMode(next) {
    setMode(next);
    setError("");
    setErrorSource(null);
  }

  function handleTabKeyDown(event) {
    if (event.key === "ArrowRight" || event.key === "ArrowLeft" || event.key === "Home" || event.key === "End") {
      event.preventDefault();
      const target =
        event.key === "Home"
          ? "signin"
          : event.key === "End"
          ? "signup"
          : mode === "signin"
          ? "signup"
          : "signin";
      switchMode(target);
      requestAnimationFrame(() => {
        (target === "signin" ? signinTabRef : signupTabRef).current?.focus();
      });
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setErrorSource(null);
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
          showError(authErr.message || "Could not create account.", "form");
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
          showError(authErr.message || "Invalid email or password.", "credentials");
          return;
        }
        if (data?.user && onAuthenticated) {
          await onAuthenticated(data.user);
        }
      }
    } catch (err) {
      showError(err?.message || "Authentication failed. Please try again.", "form");
    } finally {
      setPending(false);
    }
  }

  async function handleSocial(provider) {
    setError("");
    setErrorSource(null);
    setSocialPending(provider);
    clearCachedToken();
    try {
      try {
        window.localStorage.setItem("repofetch-oauth-pending", String(Date.now()));
      } catch {
        // Storage may be unavailable; callback URL params still trigger loading screen.
      }
      const result = await authClient.signIn.social({
        provider,
        callbackURL: window.location.origin,
      });
      if (result?.error) {
        try {
          window.localStorage.removeItem("repofetch-oauth-pending");
        } catch {
          // Ignore storage errors.
        }
        showError(result.error.message || `Could not start ${provider} sign-in.`, "social");
      }
    } catch (err) {
      try {
        window.localStorage.removeItem("repofetch-oauth-pending");
      } catch {
        // Ignore storage errors.
      }
      showError(err?.message || `Could not start ${provider} sign-in.`, "social");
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
          <div className="flex items-center">
            <Logo size={24} showName />
          </div>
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
          <div
            role="tablist"
            aria-label="Authentication mode"
            onKeyDown={handleTabKeyDown}
            className="rf-segmented grid grid-cols-2 gap-1"
          >
            <button
              ref={signinTabRef}
              type="button"
              role="tab"
              aria-selected={mode === "signin"}
              tabIndex={mode === "signin" ? 0 : -1}
              data-active={mode === "signin" ? "true" : undefined}
              onClick={() => switchMode("signin")}
              className="rf-pressable rf-segmented-tab min-h-11 cursor-pointer py-1.5 text-[13px] font-medium lg:min-h-8"
            >
              Sign in
            </button>
            <button
              ref={signupTabRef}
              type="button"
              role="tab"
              aria-selected={mode === "signup"}
              tabIndex={mode === "signup" ? 0 : -1}
              data-active={mode === "signup" ? "true" : undefined}
              onClick={() => switchMode("signup")}
              className="rf-pressable rf-segmented-tab min-h-11 cursor-pointer py-1.5 text-[13px] font-medium lg:min-h-8"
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
              id={errorId}
              data-state="error"
              className="rf-error-shake flex items-start gap-2 rounded-[var(--rf-radius-btn)] border border-[var(--rf-danger)]/35 bg-[var(--rf-danger-bg)] p-3 text-[13px] leading-relaxed text-[var(--rf-danger-text)]"
              role="alert"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--rf-danger)]" strokeWidth={1.9} aria-hidden="true" />
              <span className="break-words">{error}</span>
            </div>
          )}

          {/* Email/Password Form */}
          <form key={mode} onSubmit={handleSubmit} className="space-y-3">
            {mode === "signup" && (
              <div className="space-y-1.5">
                <label htmlFor={nameId} className="block text-xs font-medium text-[var(--rf-text-muted)]">
                  Name
                </label>
                <Input
                  id={nameId}
                  name="name"
                  type="text"
                  autoComplete="name"
                  enterKeyHint="next"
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
                name="email"
                type="email"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="next"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                aria-invalid={errorSource === "credentials" ? true : undefined}
                aria-describedby={error && errorSource === "credentials" ? errorId : undefined}
                required
                disabled={busy}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor={passwordId} className="block text-xs font-medium text-[var(--rf-text-muted)]">
                Password
              </label>
              <div className="relative">
                <Input
                  id={passwordId}
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete={mode === "signup" ? "new-password" : "current-password"}
                  enterKeyHint="done"
                  placeholder={mode === "signup" ? "At least 8 characters" : "Enter your password"}
                  minLength={mode === "signup" ? 8 : undefined}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-invalid={errorSource === "credentials" ? true : undefined}
                  aria-describedby={error && errorSource === "credentials" ? errorId : undefined}
                  required
                  disabled={busy}
                  className="pr-11 lg:pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  disabled={busy}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  title={showPassword ? "Hide password" : "Show password"}
                  className="rf-pressable absolute top-1/2 right-0 inline-flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-[var(--rf-radius-btn)] text-[var(--rf-text-muted)] hover:text-[var(--rf-text)] disabled:pointer-events-none disabled:opacity-45 lg:right-0.5 lg:h-8 lg:w-8"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
                  )}
                </button>
              </div>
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
