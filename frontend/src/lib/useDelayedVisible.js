import { useEffect, useState } from "react";

/**
 * Delays showing a loading skeleton or spinner so fast (< delayMs) responses
 * never flash transient loading chrome.
 */
export function useDelayedVisible(active, delayMs = 300) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!active) {
      setVisible(false);
      return undefined;
    }
    const timer = window.setTimeout(() => setVisible(true), delayMs);
    return () => window.clearTimeout(timer);
  }, [active, delayMs]);

  return visible;
}
