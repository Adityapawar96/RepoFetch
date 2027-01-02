import Logo from "./Logo.jsx";
import { Progress } from "./ui/progress.jsx";

/**
 * Branded loading screen shown while restoring sessions, completing OAuth/email
 * sign-in, or downloading the lazy workspace chunk. Uses theme tokens so light
 * and dark modes render cleanly without flashing the landing page.
 */
export default function LoadingScreen({
  message = "Restoring your session…",
  detail = "Checking your account and preparing your workspace.",
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      data-rf-loading-screen="true"
      className="flex min-h-dvh w-full flex-col items-center justify-center bg-[var(--rf-ground)] px-6 text-center text-[var(--rf-text)]"
    >
      <div className="flex flex-col items-center gap-4">
        <Logo size={44} blinking decorative />
        <div className="space-y-1">
          <p className="text-[15px] font-semibold tracking-tight text-[var(--rf-text)]">
            {message}
          </p>
          {detail && (
            <p className="text-[13px] text-[var(--rf-text-muted)]">
              {detail}
            </p>
          )}
        </div>
        <Progress className="h-1.5 w-44" aria-label={message} />
      </div>
    </div>
  );
}
