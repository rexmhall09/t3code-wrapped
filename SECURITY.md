# Security

T3 Code Wrapped handles some of the most personal data a developer has: every prompt they've sent to an agent. The design goal is that **this data never leaves the user's device**.

## Threat model & mitigations

| Concern | Mitigation |
| --- | --- |
| Data exfiltration | All analysis runs client-side (SQLite compiled to WebAssembly, in a Web Worker). There is no backend. A strict Content-Security-Policy (`default-src 'none'`, `connect-src 'self'`) stops the page from contacting any third-party origin. |
| Third-party code at runtime | No CDNs, analytics, fonts or trackers. Every asset is self-hosted and bundled at build time. |
| XSS from database contents | Thread titles, project names and prompts are inserted only as text nodes (`src/ui/dom.ts` has no raw-HTML path). No `innerHTML`, no `eval`, and inline scripts/styles are blocked by CSP. |
| Modifying the user's data | The custom SQLite VFS (`src/data/vfs.ts`) is read-only: writes, truncates and deletes are refused, the file is opened `immutable`, and WAL/journal side files are never created. Browsers can't write to a picked file anyway. |
| Memory exhaustion on huge DBs | Pages are read lazily from disk through a bounded LRU cache (~96 MB). The full file is never loaded. |
| Persistence | No cookies, localStorage, IndexedDB or service worker. Closing the tab discards everything. |
| Supply chain | Few dependencies (sqlite-wasm, mediabunny for MP4 muxing, self-hosted fonts, plus Vite/TypeScript at build time), exact version pins, a lockfile, `npm ci --ignore-scripts` in CI, GitHub Actions pinned by commit SHA, least-privilege workflow permissions and Dependabot. |
| Referrer leakage | `<meta name="referrer" content="no-referrer">`, and outbound links use `rel="noopener noreferrer"`. |

GitHub Pages can't set HTTP response headers, so the CSP is delivered as a `<meta>` tag. That means `frame-ancestors` can't be enforced, but the page holds no data until the user picks a file in it, so clickjacking has nothing to steal.

`worker-src` allows `blob:` because mediabunny spins up a tiny same-origin blob worker for timers during video export. Blob URLs can only be created by script that is already running on the page, and `script-src` stays `'self'`, so this doesn't widen what code can load. Exported files are generated in memory and handed to the browser as a download; nothing is uploaded.

## Reporting a vulnerability

Please open a [private security advisory](https://github.com/rexmhall09/t3code-wrapped/security/advisories/new) rather than a public issue.
