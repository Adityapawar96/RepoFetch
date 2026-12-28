import { useEffect, useRef } from "react";

const SENTINEL_KEY = "__rfOverlay";
const stack = [];
let nextId = 1;
let listenerAttached = false;
let hasSentinel = false;
let pendingBackCount = 0;
let cleanupScheduled = false;

function pushSentinel() {
  if (hasSentinel || pendingBackCount > 0 || typeof window === "undefined") return;
  try {
    const nextState = { ...(window.history.state || {}), [SENTINEL_KEY]: true };
    window.history.pushState(nextState, "");
    hasSentinel = true;
  } catch {
    // Ignore history API errors in restricted contexts.
  }
}

function handlePopState() {
  if (pendingBackCount > 0) {
    pendingBackCount -= 1;
    // If another overlay opened while the cleanup back() was in flight, restore the sentinel.
    if (stack.length > 0 && !hasSentinel) {
      pushSentinel();
    }
    return;
  }

  hasSentinel = false;
  if (stack.length === 0) return;

  const top = stack.pop();
  try {
    top.close();
  } finally {
    // Keep one sentinel active while lower overlays remain open.
    if (stack.length > 0) {
      pushSentinel();
    }
  }
}

function ensureListener() {
  if (listenerAttached || typeof window === "undefined") return;
  listenerAttached = true;
  // Clear a stale sentinel if the page reloaded with an overlay open.
  if (window.history.state?.[SENTINEL_KEY]) {
    try {
      const cleaned = { ...(window.history.state || {}) };
      delete cleaned[SENTINEL_KEY];
      window.history.replaceState(Object.keys(cleaned).length ? cleaned : null, "");
    } catch {
      // Ignore history API errors.
    }
  }
  window.addEventListener("popstate", handlePopState);
}

function scheduleCleanupIfEmpty() {
  if (cleanupScheduled) return;
  cleanupScheduled = true;
  queueMicrotask(() => {
    cleanupScheduled = false;
    if (stack.length === 0 && hasSentinel && typeof window !== "undefined") {
      hasSentinel = false;
      pendingBackCount += 1;
      try {
        window.history.back();
      } catch {
        pendingBackCount = Math.max(0, pendingBackCount - 1);
      }
    }
  });
}

function registerLayer(id, close) {
  ensureListener();
  const idx = stack.findIndex((item) => item.id === id);
  if (idx !== -1) stack.splice(idx, 1);
  stack.push({ id, close });
  pushSentinel();
}

function unregisterLayer(id) {
  const idx = stack.findIndex((item) => item.id === id);
  if (idx === -1) return;
  stack.splice(idx, 1);
  if (stack.length === 0 && hasSentinel) {
    scheduleCleanupIfEmpty();
  }
}

/**
 * Intercepts browser/mobile Back navigation while an overlay is open so pressing
 * Back closes the topmost sidebar, viewer sheet, dialog, or menu first instead
 * of leaving the app.
 */
export function useBackToClose(open, onClose) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open || typeof window === "undefined") return undefined;
    const id = nextId++;
    registerLayer(id, () => onCloseRef.current?.());
    return () => {
      unregisterLayer(id);
    };
  }, [open]);
}
