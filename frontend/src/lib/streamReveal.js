/**
 * Smooth word-by-word reveal buffer for SSE token streams.
 * Keeps indentation and code blocks intact while smoothing bursty LLM chunks.
 */
export function createWordStreamer(onUpdate, { intervalMs = 24 } = {}) {
  let displayed = "";
  let queue = [];
  let timer = null;

  function splitTokens(text) {
    if (!text) return [];
    // Keep whitespace attached so code blocks and Markdown spacing stay exact.
    return text.match(/\S+\s*|\s+/g) || [text];
  }

  function step() {
    timer = null;
    if (queue.length === 0) return;
    // Scale burst flush count dynamically so long bursts feel brisk, never laggy.
    const take = queue.length > 36 ? Math.ceil(queue.length / 10) : queue.length > 14 ? 2 : 1;
    const chunk = queue.splice(0, take).join("");
    displayed += chunk;
    onUpdate(displayed);
    if (queue.length > 0) {
      timer = setTimeout(step, intervalMs);
    }
  }

  return {
    push(text) {
      if (!text) return;
      queue.push(...splitTokens(text));
      if (timer == null) {
        step();
      }
    },
    stop() {
      if (timer != null) {
        clearTimeout(timer);
        timer = null;
      }
      queue = [];
    },
    flushAll() {
      if (timer != null) {
        clearTimeout(timer);
        timer = null;
      }
      if (queue.length > 0) {
        displayed += queue.join("");
        queue = [];
      }
      return displayed;
    },
    getDisplayed() {
      return displayed;
    },
  };
}
