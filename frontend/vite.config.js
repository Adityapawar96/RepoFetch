import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Injects <link rel="preload" as="font"> hints for the two above-the-fold Latin
 * fonts (Inter 400 body and Inter 700 hero H1) so text paints in Hop 1 instead
 * of waiting until JS renders the landing component.
 */
function preloadCriticalFonts() {
  const CRITICAL_FONT_RE = /^assets\/inter-latin-(?:400|700)-normal-[^/]+\.woff2$/;
  return {
    name: "preload-critical-fonts",
    transformIndexHtml: {
      order: "post",
      handler(_html, ctx) {
        if (!ctx.bundle) return [];
        return Object.keys(ctx.bundle)
          .filter((name) => CRITICAL_FONT_RE.test(name))
          .sort()
          .map((href) => ({
            tag: "link",
            attrs: {
              rel: "preload",
              as: "font",
              type: "font/woff2",
              href: `/${href}`,
              crossorigin: "",
            },
            injectTo: "head",
          }));
      },
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), preloadCriticalFonts()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
  },
});
