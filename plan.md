# Panna — Offline PDF Toolkit

> *Panna* (पन्ना) — Hindi for "page".
> Every PDF tool you need. Your files never leave your device.

This document is the build plan for Claude Code. Read it fully before writing code. Build phase by phase; do not start a phase until the previous phase's acceptance criteria pass.

---

## 0. Ground rules for the agent

1. **Zero server processing.** No Cloudflare Functions, no Workers, no API routes, no third-party APIs. Every byte of a user's file is processed in the browser. If a feature cannot be done client-side, mark it out of scope; do not add a backend.
2. **No network calls with user data.** The CSP (`connect-src 'self'`) must stay strict. Never add analytics, telemetry, error-reporting SaaS, or CDN-loaded scripts. All assets self-hosted.
3. **Heavy work never runs on the main thread.** All PDF/WASM operations run in Web Workers.
4. **Installed = fully offline.** Once the PWA is installed, every feature must work with no network, forever, until the user chooses to update. See §4.6 Rule 7.
5. **Lazy-load every engine** in memory (not over the network once installed). The initial JS bundle must stay under ~250 KB gzipped. WASM engines load only when a tool that needs them opens.
6. **Minimal dependencies.** Prefer platform APIs over libraries. Every new dependency needs a one-line justification in `docs/DEPENDENCIES.md` with its license.
7. **License discipline.** MIT/Apache/BSD only in the core. AGPL engines (MuPDF.js, Ghostscript WASM) live only in `packages/engine-agpl/` as optional, separately loaded packs, so the core can be relicensed or sold later.
8. **Design language is NeoPOP.** Use the `neopop-design` skill for every UI component. Do not invent a different visual style.
9. **Commit per task**, conventional commits (`feat(merge): …`), and keep `docs/PROGRESS.md` updated with what's done, what's next, and known issues.

---

## 1. Product summary

A personal, installable PWA that replicates and improves on iLovePDF: merge, split, compress, convert, sign, protect, OCR and more, all running locally. Hosted as static files on Cloudflare Pages. Works fully offline after first load.

**Improvements over iLovePDF:**
- No file size limits, no task limits, no uploads, works offline
- One persistent workspace: drop files once, use any tool on them
- Workflows: chain tools into saved pipelines and batch-run them
- Unified page canvas (merge + organize + rotate + delete in one grid)
- OS integration: install as an app, "Open with Panna", Android share target
- Power tools: remove blank pages, N-up/booklet, Bates numbering, bookmark editor, metadata scrubber, PDF inspector
- Indian language OCR (Gujarati, Hindi) alongside English

---

## 2. Tech stack

| Concern | Choice |
|---|---|
| Package manager | pnpm (workspaces) |
| Build | Vite |
| UI | React 19 + TypeScript (strict) |
| Routing | TanStack Router (file-based, code-split per route) |
| State | Zustand (UI state) + IndexedDB via `idb` (persistent workspace state) |
| Styling | NeoPOP via the `neopop-design` skill; CSS variables for tokens; CSS Modules or vanilla-extract. No Tailwind. |
| Workers | Native Web Workers + Comlink |
| File storage | OPFS (Origin Private File System) for file bytes; IndexedDB for metadata |
| PWA | vite-plugin-pwa (Workbox) |
| Testing | Vitest (unit), Playwright (e2e + visual) |
| Lint/format | Biome |
| Hosting | Cloudflare Pages (static only) |

### PDF engines

| Engine | License | Package location | Used for |
|---|---|---|---|
| pdf-lib | MIT | `engine-core` | Structural edits, merge, split, rotate, watermark, sign, forms, metadata |
| pdf.js (`pdfjs-dist`) | Apache-2.0 | `engine-core` | Rendering, thumbnails, text extraction, PDF→image |
| qpdf (WASM build) | Apache-2.0 | `engine-qpdf` | Encrypt/decrypt, repair, linearize, lossless compression |
| Tesseract.js | Apache-2.0 | `engine-ocr` | OCR, searchable PDF output |
| jscanify + OpenCV.js | MIT / Apache-2.0 | `engine-scan` | Camera scan, edge detection, perspective fix |
| `docx`, SheetJS CE | MIT / Apache-2.0 | `engine-office` | PDF→Word/Excel (approximate) |
| MuPDF.js | **AGPL** | `engine-agpl` (optional) | True redaction, best-quality image recompression |
| Ghostscript WASM | **AGPL** | `engine-agpl` (optional) | Compression presets, PDF/A, grayscale |

Verify the current version and license of each package before installing. If a qpdf WASM build isn't available as a maintained package, compile it with Emscripten in `tools/build-qpdf/` and document the build.

---

## 3. Repository structure

```
panna/
├─ apps/
│  └─ web/                     # the PWA
│     ├─ public/
│     │  ├─ _headers           # CSP, COOP/COEP, caching
│     │  ├─ _redirects         # SPA fallback
│     │  ├─ manifest.webmanifest
│     │  └─ engines/           # self-hosted wasm + traineddata (chunked ≤ 20 MiB)
│     └─ src/
│        ├─ routes/            # one route per tool, lazy
│        ├─ components/        # NeoPOP components
│        ├─ design/            # tokens.css, theme
│        ├─ workspace/         # file intake, OPFS store, page canvas
│        ├─ workflows/         # pipeline builder + runner
│        ├─ engines/           # engine client proxies (Comlink)
│        └─ lib/
├─ packages/
│  ├─ engine-core/             # pdf-lib + pdf.js worker
│  ├─ engine-qpdf/
│  ├─ engine-ocr/
│  ├─ engine-scan/
│  ├─ engine-office/
│  ├─ engine-agpl/             # optional, separately licensed
│  └─ tool-sdk/                # shared Tool interface + types
├─ tests/
│  ├─ corpus/                  # nasty PDFs (see §9)
│  └─ e2e/
├─ tools/                      # build scripts (qpdf, wasm chunking)
└─ docs/
   ├─ PROGRESS.md
   ├─ DEPENDENCIES.md
   └─ ARCHITECTURE.md
```

---

## 4. Core architecture

### 4.1 Tool contract (`packages/tool-sdk`)

Every tool implements one interface so tools are uniform and chainable in workflows:

```ts
export interface Tool<Opts> {
  id: string;                       // "merge", "compress", ...
  name: string;
  category: ToolCategory;           // organize | optimize | convert | edit | security | smart
  engines: EngineId[];              // engines to preload
  accepts: string[];                // mime types
  multiInput: boolean;
  defaultOptions: Opts;
  OptionsPanel: React.FC<{ value: Opts; onChange(v: Opts): void }>;
  run(input: FileRef[], opts: Opts, ctx: RunContext): Promise<FileRef[]>;
}

export interface RunContext {
  engines: EngineRegistry;          // lazy getters
  progress(p: number, label?: string): void;
  signal: AbortSignal;              // every tool must be cancellable
}
```

`FileRef` points to a file in OPFS (id, name, size, pageCount, thumbnail key). It does not hold raw bytes in React state.

### 4.2 Engine registry

- `engines.get('qpdf')` returns a Comlink proxy to a dedicated worker, creating it on first call.
- It shows a NeoPOP progress toast while engine assets download for the first time.
- Workers are pooled (max = `navigator.hardwareConcurrency - 1`, capped at 4) for batch jobs.
- Engines are terminated after 60 s idle to free memory.

### 4.3 Memory strategy

- Stream from OPFS into workers using transferable `ArrayBuffer`s, never copies.
- Process page-by-page wherever the engine allows it (rendering, OCR, image export).
- Write outputs straight to OPFS; offer download via `showSaveFilePicker` where supported, else a Blob URL.
- Warn when a file is over 200 MB on mobile (`navigator.deviceMemory <= 4`).

### 4.4 Workspace

- Drag-drop, file picker, paste, File Handling API ("Open with"), Web Share Target (Android).
- The workspace persists across reloads (OPFS + IndexedDB). It has a clear-all button and shows storage used via `navigator.storage.estimate()`; it calls `navigator.storage.persist()`.
- Thumbnails are rendered lazily with pdf.js at low DPI and cached in OPFS.

### 4.5 Cloudflare Pages config

`public/_headers`:
```
/*
  Content-Security-Policy: default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'
  Cross-Origin-Opener-Policy: same-origin
  Cross-Origin-Embedder-Policy: require-corp
  Referrer-Policy: no-referrer
  Permissions-Policy: camera=(self), geolocation=(), microphone=()

/assets/*
  Cache-Control: public, max-age=31536000, immutable
/engines/*
  Cache-Control: public, max-age=31536000, immutable
/engines/manifest.json
  ! Cache-Control
  Cache-Control: no-cache
/sw.js
  ! Cache-Control
  Cache-Control: no-cache
```

**Pages has a ~25 MiB per-file limit.** `tools/chunk-assets.ts` must split any WASM or traineddata file over 20 MiB into parts with a manifest; the engine loader reassembles them and verifies a SHA-256.

### 4.6 Caching strategy — client-first, near-zero origin reads

**Goal:** each asset is downloaded from the network **once per version per device**, ever. After that, everything is served from the device. R2 should not be needed at all.

**Rule 1 — no R2 by default.** Serve every asset, including WASM and OCR traineddata, from Cloudflare Pages itself. Pages static asset requests are free and unmetered, while R2 reads are billed beyond the free tier. The chunk script (§4.5) exists so that nothing is too large for Pages. Use R2 only if a single pack can't be chunked. If R2 is ever used, put it behind a custom domain with a Cache Rule (edge TTL 1 year) so repeat fetches hit Cloudflare's edge cache, not R2.

**Rule 2 — content-addressed, immutable URLs.** Every engine file is named by its hash: `/engines/qpdf/qpdf.3f9a1c.wasm`, `/engines/ocr/guj.8b21e0.part1`. A file at a given URL never changes, so the browser and service worker never need to revalidate it. Send `Cache-Control: public, max-age=31536000, immutable` for these.

**Rule 3 — one tiny manifest is the only thing that is checked.** `/engines/manifest.json` (a few KB, `Cache-Control: no-cache`) lists every pack → files → SHA-256 → size → version. On app start (and at most once every 24 h), the app fetches only this manifest. It downloads a pack file only when its hash has changed. Unchanged packs cost zero requests.

**Rule 4 — service worker caches, cache-first.**
- `panna-shell-<buildhash>`: app shell, JS/CSS chunks, fonts, icons. Precached at install. Old shell caches are deleted on activate.
- `panna-engines`: engine files, cache-first, **never** auto-evicted by version. Remove an entry only when the manifest no longer references its hash (garbage collect after an update).
- Each fetched file is SHA-256-verified before it goes into the cache, so a corrupt download never gets stored.
- Chunked files are reassembled once and the full blob is stored in OPFS (`/engines/<pack>/<hash>.wasm`) so the next load skips reassembly. Use `WebAssembly.compileStreaming` on the OPFS-backed Response.

**Rule 5 — keep the browser from evicting the cache.** Call `navigator.storage.persist()` when the user first installs an offline pack or the PWA. Show the result in Settings ("Storage: persistent ✓"). If it's denied, show a one-line note that the browser may clear packs under storage pressure.

**Rule 6 — cache compiled WASM too.** Store compiled `WebAssembly.Module` objects in IndexedDB where the browser allows it (Chromium does). The app skips both download and compile on the next run; fall back silently where it's unsupported.

**Rule 7 — installing the PWA = installing everything.** Once the app is installed, **every** tool must work with no network, with no "download this pack first" step.
- **Trigger:** on the `appinstalled` event, and on any launch where `matchMedia('(display-mode: standalone)')` matches (this covers iOS, which has no install event) and the full set isn't installed yet. Start a background "Full offline install" of **all** packs in the manifest: core, qpdf, OCR (eng + guj + hin), Scan, Office, AGPL.
- **First-run screen (standalone mode only):** a NeoPOP progress card: "Making Panna fully offline — 142 MB". It shows a per-pack progress bar, can be paused or resumed, continues in the background while the user works, and resumes after reloads or network drops (track per-chunk completion in IndexedDB, re-fetch only missing chunks). Use Background Fetch API where supported, otherwise fetch in the service worker.
- **Offline-ready badge:** the header shows "● Offline ready" (green) only when every file in the manifest is cached and verified; otherwise "Installing… 63%". Settings lists every pack with size, version and status.
- **Nothing outside the cache at runtime.** All routes, lazy JS chunks, fonts (self-hosted), icons, signature fonts, OCR traineddata, OpenCV, and worker scripts are in the manifest. A build-time check (`tools/verify-offline-manifest.ts`) fails the build if any emitted asset isn't listed in the manifest or the service worker precache.
- **Updates keep it complete.** When a new manifest arrives, download all changed files in the background **before** activating the new version. The app switches to the new shell only once every changed pack is cached, so the installed app is never half-updated.
- **In a normal browser tab (not installed):** the app still works, and engines load on demand and are cached as in Rules 1–6. Show a small prompt suggesting "Install Panna to use it fully offline".
- **Storage:** request `navigator.storage.persist()` at install time. Before downloading, check `navigator.storage.estimate()`; if space is short, tell the user how much is needed. On iOS, note that Safari may clear storage for apps not opened for a long time; on the next launch, the app detects missing files and quietly re-downloads them.

**Rule 8 — app updates.** A new deploy changes only the shell hash and the manifest. The service worker downloads the new shell in the background and shows a NeoPOP banner ("New version ready — Reload"). Engine files whose hash didn't change are reused from cache, so an app update usually costs a few hundred KB.

**Acceptance (added to Phase 0/2):**
- Second visit with DevTools → Network: zero engine requests, one manifest request (or none within 24 h).
- Install the PWA, wait for "Offline ready", turn on airplane mode, force-close and reopen the app: **every tool in §6 completes its e2e task** (Playwright with `context.setOffline(true)` after install, run per tool).
- Kill the network midway through the full offline install, reconnect: the download resumes from the missing chunks only.
- The build fails if any emitted asset is missing from the offline manifest.
- Deploying a UI-only change triggers no engine re-downloads.
- A Playwright test asserts request counts on cold vs warm load.

---

## 5. Design system — NeoPOP

Use the **`neopop-design` skill** for every component. It is the source of truth for exact colour hex values, plunk/shadow geometry, and typography. The notes below are intent only.

### Principles
- **Black-first.** A near-black background is the default theme. A light theme is optional and comes later.
- **Plunk buttons.** Primary actions are 3D extruded buttons that depress on press. The large "Process" CTA on each tool page is the hero element.
- **Bold, high-contrast type.** Big uppercase section labels, tight tracking, one geometric sans for UI, plus a monospace for file sizes, page counts and numbers.
- **Flat colour blocks, hard edges.** No gradients, no soft drop shadows, no glassmorphism. Depth comes only from NeoPOP's extruded edges.
- **Colour encodes category.** Each tool category gets one NeoPOP accent, used on its tool card edge, its CTA, and its progress bar:

| Category | Tools | Accent |
|---|---|---|
| Organize | merge, split, organize, rotate, crop | accent 1 |
| Optimize | compress, repair, PDF/A, grayscale | accent 2 |
| Convert | to/from images, Office, HTML | accent 3 |
| Edit | edit, sign, watermark, page numbers, forms | accent 4 |
| Security | protect, unlock, redact, scrub metadata | accent 5 |
| Smart | OCR, scan, compare, inspector | accent 6 |

Pick the six accents from the NeoPOP palette in the skill; keep them in `design/tokens.css` as `--cat-organize` and so on.

### Core components to build (Phase 0)
`PlunkButton`, `ElevatedCard` (tool tile), `Dropzone`, `PageThumb` (selectable, draggable), `Toggle`, `Slider`, `SegmentedControl`, `Input`, `Toast`, `ProgressBar`, `Sheet` (mobile bottom sheet), `Dialog`, `CommandPalette`, `EmptyState`.

### Key screens
1. **Home:** a grid of tool cards grouped by category, a search bar, and a "Recent workflows" row. The workspace tray is pinned at the bottom.
2. **Tool page:** files and page canvas on the left (top on mobile), options panel on the right (a bottom sheet on mobile), and the giant plunk "PROCESS" button.
3. **Result:** before/after size, a download button, "Continue with another tool" (passes output straight through), and "Save as workflow".
4. **Workspace:** every file with its thumbnails, sizes and storage used.
5. **Workflows:** a vertical stack of tool steps built in a builder, a batch runner, and a progress view per file.
6. **Settings:** offline packs, theme, defaults, storage, about/licenses.

### UX rules
- Mobile-first; every tool must work one-handed on a 360 px wide screen.
- Keyboard: `Ctrl+K` palette, `Ctrl+O` open, `Ctrl+Enter` process, `Del` delete selected pages, `R` rotate selected.
- Respect `prefers-reduced-motion`; plunk animations become instant.
- WCAG AA contrast; full keyboard navigation; visible focus ring in the NeoPOP style.
- Every long operation shows progress and a cancel button.
- Copy: short, plain, a bit cheeky. Example: "Done. 12.4 MB → 1.8 MB."

---

## 6. Tool specifications

For each tool: **ID · engine · options · acceptance criteria**.

### Organize
- **merge** · core · order via drag, include page ranges per file, add bookmarks per file · output page count = sum; bookmarks are optional.
- **split** · core · by ranges ("1-3,5,8-"), every N pages, by bookmarks (top level), extract selected pages; output separate files or a ZIP (use `fflate`) · page counts correct; names follow a template.
- **organize** · core · the unified page canvas: reorder, rotate, delete, duplicate, insert blank page, insert pages from another file · undo/redo (≥ 50 steps).
- **rotate** · core · all / selected / odd / even, 90/180/270.
- **crop** · core · draw a box on a preview, apply to all/selected, sets the CropBox (non-destructive) with an option to also set the MediaBox.
- **remove-blank** · core + pdf.js · render at low DPI, flag pages whose ink coverage is under a threshold (adjustable), let the user review before removing.

### Optimize
- **compress** · qpdf (+ AGPL pack if installed) · presets Low / Recommended / Extreme, plus custom (image DPI target, JPEG quality, strip metadata). Without the AGPL pack: extract images with pdf-lib, downsample and re-encode to JPEG via `OffscreenCanvas` in a worker, replace them, then run qpdf with object streams · output is never larger than the input (if it would be, return the original and tell the user).
- **repair** · qpdf · runs automatically on load failure, with a prompt.
- **pdfa** · AGPL pack · PDF/A-2b.
- **grayscale** · AGPL pack (fallback: rasterize with a warning).

### Convert
- **img-to-pdf** · core · JPG/PNG/WebP/HEIC (HEIC via `heic2any` if needed), page size (A4/Letter/fit), margins, orientation auto.
- **pdf-to-img** · pdf.js · PNG/JPEG, DPI 72–600, all/selected pages, ZIP output.
- **extract-images** · core · export embedded images losslessly where possible.
- **html-to-pdf** · uploaded or pasted HTML rendered in a sandboxed iframe, then `print()` with a guide. URL fetching is out of scope (it needs a server because of CORS).
- **pdf-to-word / pdf-to-excel** · Phase 4 · pdf.js text items with positions → paragraphs/tables heuristics → `docx` / SheetJS. Label it "Beta — best for simple documents".
- **office-to-pdf** · Phase 4, optional "Office pack" · LibreOffice WASM (ZetaOffice) if feasible; otherwise mark out of scope.

### Edit
- **edit** · core · overlay layer: text boxes (embed a font subset), shapes, lines, highlights, images, whiteout. Editing original text is out of scope.
- **sign** · core · draw (pointer events, smoothed), type (3 script fonts, self-hosted), upload image; saved signatures in IndexedDB; place, resize and duplicate across pages; date stamp.
- **watermark** · core · text or image; opacity, rotation, position grid, tile mode, page range.
- **page-numbers** · core · position, format ("Page {n} of {total}"), start number, skip first page, font size.
- **bates** · core · prefix, digits, start, position.
- **forms** · core · fill fields, flatten, export/import field data as JSON.
- **bookmarks** · core · tree editor for the outline: add, rename, nest, link to a page.
- **nup-booklet** · core · 2/4/6/9-up, booklet imposition for saddle stitching.
- **metadata** · core · view/edit title, author, subject, keywords; "Scrub all" removes XMP, document info and JS.

### Security
- **protect** · qpdf · AES-256, user and owner password, permissions (print, copy, modify).
- **unlock** · qpdf · requires the password; there is no cracking feature.
- **redact** · AGPL pack (MuPDF) for true content removal; fallback rasterizes redacted pages, with a clear notice · after redaction, text extraction must not return the redacted strings (test this).

### Smart
- **ocr** · Tesseract.js · languages eng/guj/hin (traineddata self-hosted, chunked), output a searchable PDF (invisible text layer) or plain text, auto-deskew, page-by-page progress, multi-worker for multi-page files.
- **scan** · jscanify/OpenCV · camera via `getUserMedia`, live edge overlay, auto-capture when stable, manual corner adjust, filters (original / B&W / magic colour), multi-page session → PDF, optional OCR step.
- **compare** · pdf.js · side-by-side synced scroll, text diff (word level), visual diff overlay (pixel diff per page at matching DPI).
- **inspector** · core + pdf.js · page sizes, fonts (embedded/subset), images (dimensions, effective DPI, bytes), object count, encryption, PDF version, size breakdown by category, plus a recommendation ("Images are 92% of size — try Compress: Recommended").

### Workflows (Phase 4)
- A pipeline is an ordered list of `{ toolId, options }`. Only tools with single-in/single-out semantics, or merge/split boundaries, can be chained; validate this in the builder.
- Save to IndexedDB, export/import as JSON.
- The batch runner takes N files through the pipeline on the worker pool, with per-file status, retry, and output naming templates (`{name}_{tool}_{date}`).
- Built-in presets: "Scan cleanup" (OCR → compress), "Send safely" (scrub metadata → compress → protect), "Print booklet".

---

## 7. Phases and acceptance criteria

### Phase 0 — Foundation
- Monorepo, Vite app, TanStack Router, Biome, Vitest, Playwright set up
- NeoPOP tokens + core components (§5) with a `/dev/components` showcase route
- Workspace: intake (drop/pick/paste), OPFS store, thumbnails, persistence
- Engine registry + `engine-core` worker
- `_headers`, `_redirects`, manifest, PWA precache, chunk-assets script
- Cloudflare Pages deploy (`wrangler pages deploy` or Git integration)

**Done when:** the app installs as a PWA, auto-downloads all packs, shows "Offline ready", works in airplane mode, a 200-page PDF shows thumbnails without UI jank, and Lighthouse PWA + accessibility ≥ 95.

### Phase 1 — Core tools
merge, split, organize, rotate, crop, img-to-pdf, pdf-to-img, extract-images, watermark, page-numbers, sign, metadata, forms

**Done when:** every tool passes its e2e test against the corpus, "Continue with another tool" works, and all tools are cancellable.

### Phase 2 — Engines
qpdf (protect, unlock, repair, lossless compress), image-recompress compress, remove-blank, bookmarks, bates, nup-booklet, inspector, AGPL pack (redact, PDF/A, grayscale, best compress), offline packs UI

**Done when:** compress reduces the sample scanned file by ≥ 60% on Recommended, redaction leaves no extractable text, and encrypted output opens in Acrobat/Chrome with the right permissions.

### Phase 3 — Smart tools
ocr, scan, compare, edit overlay

**Done when:** a Gujarati scanned page becomes a searchable PDF where Ctrl+F finds Gujarati words, scan works on Android Chrome and iOS Safari, and compare highlights a one-word change.

### Phase 4 — Power + stretch
workflows + batch, File Handling + Share Target, command palette polish, pdf-to-word/excel (beta), office-to-pdf feasibility spike (time-boxed; write findings to `docs/` and stop if infeasible)

**Done when:** a saved workflow runs on 20 files unattended, and sharing a PDF from WhatsApp on Android opens it in Panna.

---

## 8. Performance budgets

| Metric | Budget |
|---|---|
| Initial JS (gzip) | ≤ 250 KB |
| LCP on mid-range Android, 4G | ≤ 2.0 s |
| Thumbnail grid, 200 pages | first 20 visible < 1 s, virtualized |
| Merge 10 × 10 MB | < 3 s on a laptop |
| Main-thread long tasks during processing | none > 50 ms |

---

## 9. Test corpus (`tests/corpus/`)

Generate or collect (no copyrighted or personal documents):
- simple text PDF; 500+ page PDF; scanned image-only PDF (English + Gujarati + Hindi)
- AcroForm with filled fields; XFA form (expect a graceful "not supported")
- AES-256 encrypted (with known password) and owner-password-only files
- deliberately corrupted xref; incremental-update PDF; PDF with JavaScript and attachments
- mixed page sizes and rotations; PDF 2.0 file; huge embedded images (300 MB file)

Every tool gets one Playwright e2e test plus unit tests for its pure logic (range parsing, naming templates, blank-page detection).

---

## 10. Non-goals

- No accounts, cloud sync, sharing links, or server storage
- No URL-to-PDF fetching
- No editing of original PDF text runs
- No password cracking
- No AI features that require remote APIs (a local-only translate/summarize can be a later idea)

---

## 11. Deliverables checklist

- [ ] Deployed Pages URL
- [ ] `docs/ARCHITECTURE.md` (engine registry, worker model, storage)
- [ ] `docs/DEPENDENCIES.md` (every package + license + reason)
- [ ] `docs/PROGRESS.md` kept current
- [ ] About page listing open-source licenses (generated)
- [ ] README with local dev, build, deploy, and how to add a new tool
