import { useCallback, useEffect, useState } from "react";
import { flushSync } from "react-dom";

const STORAGE_KEY = "repofetch-theme";
let activeThemeVt = null;

export function getInitialTheme() {
  if (typeof window === "undefined") return "light";
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

export function applyTheme(theme) {
  const normalized = theme === "dark" ? "dark" : "light";
  const root = document.documentElement;
  root.classList.add("theme-switching");
  root.classList.remove("light", "dark");
  root.classList.add(normalized);
  root.style.colorScheme = normalized;
  // Flush styles immediately so every control flips in unison without mid-transition contrast lag.
  void root.offsetHeight;
  requestAnimationFrame(() => {
    root.classList.remove("theme-switching");
  });
  try {
    window.localStorage.setItem(STORAGE_KEY, normalized);
  } catch {
    // Ignore storage errors (private mode / quota).
  }
}

export function useTheme() {
  const [theme, setTheme] = useState(getInitialTheme);

  useEffect(() => {
    const root = document.documentElement;
    if (!root.classList.contains(theme) || root.style.colorScheme !== theme) {
      applyTheme(theme);
    }
  }, [theme]);

  const toggleTheme = useCallback((event) => {
    const root = document.documentElement;
    const next = root.classList.contains("dark") ? "light" : "dark";
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (activeThemeVt) {
      try {
        activeThemeVt.skipTransition();
      } catch {
        // Transition may already be finishing.
      }
      activeThemeVt = null;
    }

    const commitTheme = () => {
      applyTheme(next);
      setTheme(next);
    };

    if (!document.startViewTransition || still) {
      root.classList.remove("theme-switch");
      commitTheme();
      return;
    }

    const box = event?.currentTarget?.getBoundingClientRect?.();
    const x =
      event?.detail && typeof event.clientX === "number"
        ? event.clientX
        : box
        ? box.x + box.width / 2
        : window.innerWidth / 2;
    const y =
      event?.detail && typeof event.clientY === "number"
        ? event.clientY
        : box
        ? box.y + box.height / 2
        : window.innerHeight / 2;
    const r = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y)
    );

    root.classList.add("theme-switch");
    let vt;
    try {
      vt = document.startViewTransition(() => flushSync(commitTheme));
    } catch {
      root.classList.remove("theme-switch");
      commitTheme();
      return;
    }
    activeThemeVt = vt;
    vt.ready
      .then(() =>
        root.animate(
          { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
          {
            duration: 400,
            easing: "ease-in-out",
            pseudoElement: "::view-transition-new(root)",
          }
        )
      )
      .catch(() => {});
    vt.finished
      .catch(() => {})
      .finally(() => {
        if (activeThemeVt === vt) {
          activeThemeVt = null;
          root.classList.remove("theme-switch");
        }
      });
  }, []);

  return { theme, setTheme, toggleTheme, isDark: theme === "dark" };
}
