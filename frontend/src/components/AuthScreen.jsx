import { useId, useState } from "react";
import { AlertCircle, Loader2, Moon, Sun, Terminal } from "lucide-react";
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

function GitHubIcon() {
  return (
    <svg className="h-4 w-4 shrink-0 fill-current" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2z" />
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

      <div className="anim-snap-1 w-full max-w-[400px] rounded-md border border-[var(--rf-hairline)] bg-[var(--rf-surface)] shadow-[var(--rf-shadow-card)]">
        {/* Brand Header */}
        <div className="flex items-center justify-between border-b border-[var(--rf-hairline)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded border border-[var(--rf-primary-border)] bg-[var(--rf-primary-muted)] text-[var(--rf-primary)]">
              <Terminal className="h-3.5 w-3.5" strokeWidth={2.2} aria-hidden="true" />
            </span>
            <span className="font-mono text-[14px] font-semibold text-[var(--rf-text)]">
              RepoFetch
            </span>
          </div>
          <span className="rounded border border-[var(--rf-primary-border)] bg-[var(--rf-primary-muted)] px-1.5 py-0.5 font-mono text-xs text-[var(--rf-primary)]">
            AUTH
          </span>
        </div>

        <div className="space-y-4 p-5">
          <div>
            <h1 className="font-mono text-[16px] font-semibold text-[var(--rf-text)]">
              {mode === "signin" ? "Sign in to your workspace" : "Create your account"}
            </h1>
            <p className="mt-1 text-sm leading-relaxed text-[var(--rf-text-muted)]">
              Your indexed repositories and chat history stay private to your account.
            </p>
          </div>

          {/* Mode Tabs */}
          <div className="grid grid-cols-2 gap-1 rounded border border-[var(--rf-hairline)] bg-[var(--rf-sidebar)] p-1">
            <button
              type="button"
              onClick={() => {
                setMode("signin");
                setError("");
              }}
              className={cn(
                "min-h-11 rounded py-1.5 font-mono text-xs font-medium transition-colors duration-100 cursor-pointer lg:min-h-0",
                mode === "signin"
                  ? "bg-[var(--rf-surface)] text-[var(--rf-text)] shadow-xs"
                  : "text-[var(--rf-text-subtle)] hover:text-[var(--rf-text)]"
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
                "min-h-11 rounded py-1.5 font-mono text-xs font-medium transition-colors duration-100 cursor-pointer lg:min-h-0",
                mode === "signup"
                  ? "bg-[var(--rf-surface)] text-[var(--rf-text)] shadow-xs"
                  : "text-[var(--rf-text-subtle)] hover:text-[var(--rf-text)]"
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
              className="min-h-11 justify-center font-mono text-xs font-medium text-[var(--rf-text)] lg:h-9 lg:min-h-0"
            >
              {socialPending === "google" ? (
                <Loader2 className="spin-snap h-3.5 w-3.5" />
              ) : (
                <GoogleIcon />
              )}
              <span>Google</span>
            </Button>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => handleSocial("github")}
              className="min-h-11 justify-center font-mono text-xs font-medium text-[var(--rf-text)] lg:h-9 lg:min-h-0"
            >
              {socialPending === "github" ? (
                <Loader2 className="spin-snap h-3.5 w-3.5" />
              ) : (
                <GitHubIcon />
              )}
              <span>GitHub</span>
            </Button>
          </div>

          <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-widest text-[var(--rf-text-subtle)]">
            <span className="h-px flex-1 bg-[var(--rf-hairline)]" />
            <span>or email</span>
            <span className="h-px flex-1 bg-[var(--rf-hairline)]" />
          </div>

          {error && (
            <div
              className="flex items-start gap-2 rounded border border-[var(--rf-danger)]/35 bg-[var(--rf-danger-bg)] p-2.5 font-mono text-xs leading-relaxed text-[var(--rf-danger-text)]"
              role="alert"
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--rf-danger)]" strokeWidth={1.8} />
              <span className="break-words">{error}</span>
            </div>
          )}

          {/* Email/Password Form */}
          <form onSubmit={handleSubmit} className="space-y-3">
            {mode === "signup" && (
              <div className="space-y-1">
                <label htmlFor={nameId} className="block font-mono text-xs text-[var(--rf-text-muted)]">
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
                  className="lg:h-9"
                />
              </div>
            )}

            <div className="space-y-1">
              <label htmlFor={emailId} className="block font-mono text-xs text-[var(--rf-text-muted)]">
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
                className="lg:h-9"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor={passwordId} className="block font-mono text-xs text-[var(--rf-text-muted)]">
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
                className="lg:h-9"
              />
            </div>

            <Button type="submit" disabled={busy} className="w-full lg:h-9">
              {pending ? (
                <>
                  <Loader2 className="spin-snap h-3.5 w-3.5" strokeWidth={2.2} />
                  <span>{mode === "signup" ? "Creating account" : "Signing in"}</span>
                </>
              ) : (
                <span>{mode === "signup" ? "Create account" : "Sign in"}</span>
              )}
            </Button>
          </form>
        </div>

        <div className="border-t border-[var(--rf-hairline)] bg-[var(--rf-sidebar)]/70 px-5 py-3 text-center font-mono text-xs text-[var(--rf-text-subtle)]">
          Secured by Neon Auth · Per-user Postgres RLS
        </div>
      </div>
    </div>
  );
}
