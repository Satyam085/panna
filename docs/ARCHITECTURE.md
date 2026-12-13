# architecture

panna is a static site. It does all PDF work on the device: no server code, and no request ever carries user data.

```
apps/web/                 the PWA (React 19, TanStack Router, Zustand)
  src/routes/             home, /$toolId (all tools), /workspace, /workflows, /settings, /about, /dev/components
  src/tools/              registry.ts (metadata + lazy import per tool), ToolPage.tsx (shared shell), one file per tool
  src/components/         NeoPOP primitives (ui.tsx), Dialog/Sheet, Toast, Dropzone, PageThumb, CommandPalette …
  src/design/             neopop.css (foundation), tokens.css (fonts, category accents), app.css (layout, pn-* classes)
  src/engines/            registry.ts (workers), install.ts + cache.ts (engine packs), manifest.ts, workers/*.ts
  src/workspace/          db.ts (IndexedDB), store.ts (Zustand + OPFS), thumbs.ts, intake.ts, download.ts
  src/sw.ts               service worker (custom, built by vite-plugin-pwa injectManifest)
  public/_headers         CSP, COOP/COEP, cache rules (Cloudflare Pages)
packages/tool-sdk/        shared types (Tool, FileRef, engine manifest), page ranges, geometry, OPFS helpers
packages/engine-core/     worker: pdf-lib (@cantoo fork) for writing, pdf.js for reading/rendering
packages/engine-agpl/     optional AGPL pack: MuPDF worker (redaction); its WASM is the `agpl` engine pack
packages/engine-ocr/      OCR worker (Tesseract WASM); its wasm and language data are the `ocr` engine pack
packages/engine-*/        later packs (office)
tools/                    build scripts: chunk-assets, gen-licenses, verify-offline-manifest, serve-dist, make-icons
tests/                    corpus generator, unit (Vitest), e2e (Playwright)
```

## files and data

- **Intake.** Files come from drop, pick, paste, the share target or file handling. Each file is streamed into OPFS (`files/<id>`) by the core worker, which also reads the page count and flags encrypted or damaged files. Metadata (`FileRef`) lives in IndexedDB, mirrored into a Zustand store.
- **Tools never pass file bytes through the main thread.** A tool calls a worker op with file ids. The worker reads from OPFS, writes the output to OPFS and returns `{id, size, pageCount}`. Downloads read the OPFS file and use the File System Access save dialog when it exists, otherwise an `<a download>`.
- **Thumbnails** render in the shared core worker, only for pages on screen (IntersectionObserver, newest first, two in flight), and are cached as WebP in OPFS. Long grids use `content-visibility: auto` instead of JS virtualization.
- **Settings and workflows** are stored in IndexedDB: remembered tool options, saved signatures and workflows.

## workers

`engines/registry.ts` exposes each engine through Comlink:
- **shared lane** (`engines.get`): one long-lived worker per engine, for UI work such as thumbnails and page sizes. A tool page warms the core worker while the user picks files.
- **job lane** (`ctx.engines.get` inside `run`): a worker per job, pooled up to `hardwareConcurrency − 1` (max 4). Cancel terminates the worker, which is the only reliable way to stop WASM mid-call.
- A worker idle for 60 s is terminated. An engine with a download pack installs (and verifies) the pack before its first job, with a progress toast.

## offline and caching (plan §4.6)

| rule | how |
|---|---|
| 1. content-addressed engine files | `tools/chunk-assets.ts` writes `engines/<pack>/<name>.<sha8>.<ext>` and splits files over 20 MB into parts |
| 2. manifest is the source of truth | `engines/manifest.json` (no-cache) lists every file with its size and SHA-256; it is also inlined into the SW |
| 3. at most one update check a day | the app fetches the manifest once a day; the browser checks `sw.js` on navigation |
| 4. cache-first | the SW serves the shell from `panna-shell-<hash>` and engines from `panna-engines`, cache-first; navigations fall back to the cached `index.html` |
| 5. verify | every engine file is SHA-256 checked before it enters the cache (`engines/cache.ts`); a mismatch is discarded and retried |
| 6. compiled WASM | **deviation:** Chromium cannot store `WebAssembly.Module` in IndexedDB, so engines call `WebAssembly.compileStreaming` on the cached Response (fast, no network) |
| 7. installed = everything | "make everything offline" (and `appinstalled`) downloads every pack, then shows "offline ready". `verify-offline-manifest.ts` fails the build if any emitted file is in neither the precache nor the engine manifest |
| 8. updates | a new SW installs alongside the old one, pre-caches only changed files (unchanged entries are copied from the old cache by revision), then waits. The app shows "update ready" and reloads on request; activate deletes old shells and unreferenced engine files |

`navigator.storage.persist()` is requested on full install and from Settings.

## security

- The CSP allows only `'self'`: `connect-src 'self'` (no user data can leave), `script-src 'self' 'wasm-unsafe-eval'` (WASM, no eval), `object-src 'none'`, `frame-ancestors 'none'`. `style-src` allows `'unsafe-inline'` only for React style attributes.
- COOP/COEP make the page cross-origin isolated (SharedArrayBuffer for multi-threaded WASM later).
- pdf.js runs with `isEvalSupported: false` and scripting disabled. PDF JavaScript is never executed; the scrub tool removes it.
- There is no analytics, telemetry or error reporting, and every font and asset is self-hosted. Errors are shown on screen only.

## UI

- NeoPOP throughout: zero radius, plunk edges, black first, one accent per screen (the tool category's colour: organize purple, optimize green, convert orange, edit yellow, security pink, smart lime).
- Mobile first (360 px). Keyboard: Ctrl+K palette, Ctrl+O open, Ctrl+Enter process, and in organize Del/R/Ctrl+D/Alt+arrows/Ctrl+Z. Shortcut hints are hidden on touch-only devices.
- Native `<dialog>` for modals and sheets (focus trap, Esc, light dismiss). `aria-live` announces progress, results and reorders. Focus moves to the page heading on navigation. Reduced motion is respected.

## smart tools

- **ocr**: the core worker renders each page (300 dpi, long side capped at 4200 px) and hands the pixels to an OCR worker without copying. Several OCR workers read pages in parallel; each loads the WASM and languages once. Tesseract's PDF renderer makes a text-only page for each scan. Core lays it invisibly over the original page as a form XObject, the same "sandwich" OCRmyPDF makes. Deskew turns the page content by Tesseract's measured skew, with the text layer drawn upright on top.
- **compare**: pdf.js text items become words with boxes. A Myers diff (`tool-sdk/diff.ts`, capped at 3000 edits) gives the changes. Pixel diffs render both pages at one width in the worker and come back as a pink overlay PNG.
- **scan**: page detection runs on the main thread on a 192 px copy of each video frame, about 8 times a second, in a few ms. Capture, perspective warp and filters run in the core worker. Magic colour divides out a paper-only local mean, so the sheet turns evenly white without halos around the text.
- **pdf → word / excel** (`engine-core/src/office.ts`): pdf.js text items on one baseline form a line; a gap wider than about one character height starts a new cell. Word output joins lines into paragraphs unless the previous line stopped short or the next is indented, bigger or further down; rows with several cells keep them on tab stops. Excel output finds columns by merging the sideways spans of cells in multi-cell rows.
- **text in Indian scripts**: text is split into runs by script. Latin runs use the standard PDF fonts. Gujarati and Devanagari runs embed a Noto subset shaped by fontkit's Indic shaper, loaded only when such text appears.

## workflows

A workflow is `{name, steps: {toolId, options}[], naming}` in IndexedDB. The runner (`apps/web/src/workflows/run.ts`) makes one job per file, or one job for all files when merge is the first step, and runs `POOL_MAX` jobs at a time. Each job calls the same `tool.run` a tool page does, step by step, and deletes the files made between steps from OPFS. Only final outputs reach the workspace, renamed by the template.

Passwords are typed in for each run and never stored. Picks that fit one file only (selected pages, form values) are dropped when a workflow is saved; tools that need them work them out per file, as remove blank pages does by measuring ink itself.

## the AGPL pack

`packages/engine-agpl` is the only AGPL code. It is a separate worker (`engines/workers/agpl.ts`, its own 43 KB chunk) that the registry spawns only for tools declaring `engines: ['agpl']`. Before it starts, the registry makes sure the `agpl` pack is cached and verified, with a progress toast. MuPDF's WASM is instantiated from the cached response through Emscripten's `instantiateWasm` hook, and a small Vite plugin stops the bundle from also emitting the 10 MB file. The About page carries the AGPL notice and source pointers.

## deviations from the plan
- **No qpdf pack.** pdf-lib (@cantoo) handles AES-256 encryption and decryption, and its object-by-object parser repairs broken xref tables. Unreachable objects are dropped on re-save, which also keeps a stale xref stream from carrying `/Encrypt` into an unlocked file.
- **One dynamic route** `/$toolId` instead of a file per tool: tools are still code-split through `registry.ts`'s lazy `load()`.
- **Global `pn-` classes** in `app.css` instead of CSS Modules: the NeoPOP foundation is global anyway, and the whole file is 40 KB raw.
- **Custom service worker** instead of Workbox runtime routes: the engine verify/install protocol needed full control. vite-plugin-pwa still injects the precache list.
- **Fonts** for the UI are woff2-only `@font-face` rules pointing into `@fontsource` packages. The only `.woff` files precached are the two Noto subsets the edit tool embeds, because fontkit renders blank glyphs when it subsets WOFF2.
- **Rule 6** as above.
