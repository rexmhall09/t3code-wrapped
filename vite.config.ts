import { defineConfig, type Plugin } from "vite";

/**
 * Strict Content-Security-Policy, injected only into production builds (the
 * dev server needs inline scripts for HMR). GitHub Pages can't set response
 * headers, so a <meta> tag is the strongest option available there.
 *
 * - No third-party origins at all: fonts, wasm and scripts are self-hosted.
 * - connect-src 'self' only allows fetching our own sqlite3.wasm.
 * - 'wasm-unsafe-eval' is required to instantiate WebAssembly; it does NOT
 *   allow JS eval().
 */
const CSP = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  // blob: lets the video encoder (mediabunny) spin up its tiny timer worker,
  // which keeps exports running when the tab is in the background.
  "worker-src 'self' blob:",
  "connect-src 'self'",
  "img-src 'self' data: blob:",
  "style-src 'self'",
  "font-src 'self'",
  "manifest-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "object-src 'none'",
].join("; ");

const cspPlugin = (): Plugin => ({
  name: "inject-csp",
  apply: "build",
  transformIndexHtml: (html) => html.replace("<!-- CSP is injected at build time (see vite.config.ts) so the dev server's HMR keeps working. -->", `<meta http-equiv="Content-Security-Policy" content="${CSP}" />`),
});

export default defineConfig({
  base: "/t3code-wrapped/",
  plugins: [cspPlugin()],
  optimizeDeps: { exclude: ["@sqlite.org/sqlite-wasm"] },
  worker: { format: "es" },
  build: {
    target: "es2022",
    sourcemap: true,
    assetsInlineLimit: 0,
  },
});
