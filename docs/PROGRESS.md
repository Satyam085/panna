# progress

## done

**Phase 0: foundation**
- pnpm monorepo (TS 7, Vite 8, React 19, TanStack Router, Zustand, Comlink, Biome, Vitest, Playwright)
- NeoPOP design system (`apps/web/src/design`, `components/ui.tsx`) with fonts self-hosted as woff2 only; showcase page at `/dev/components`
- workspace: files in OPFS, metadata in IndexedDB, tray, rename/download/remove, storage stats and `persist()`
- engines: Comlink workers with a shared lane (thumbnails) and a pooled job lane; cancelling a job terminates its worker
- custom service worker: shell precache, content-addressed engine packs with SHA-256 verification, update banner, share target
- "make everything offline" downloads every pack, then the header shows "offline ready"
- build gate `tools/verify-offline-manifest.ts` (Rule 7), generated licenses page (`/about`), test corpus generator (`pnpm corpus`)

**Phase 1: core tools.** merge, split, organize, rotate, crop, images→pdf, pdf→images, extract images, watermark, page numbers, sign, metadata, scrub, forms. "continue with another tool" and cancel work in all of them.

**Phase 2: engines.** compress (lossless, balanced, strong), repair, protect (AES-256 with permissions), unlock, remove blank pages, n-up & booklet, bookmarks, bates numbering, inspector, and redact (true removal) with the optional AGPL pack (MuPDF). The offline packs table in Settings lists the new pack.

If the AGPL engine can't run (no pack and no network), redact flattens the affected pages to pictures and says so.

**Phase 3: smart tools.** All acceptance checks pass:
- **ocr** (Tesseract 5 as an 8 MB `ocr` pack with English, Gujarati and Hindi): makes a searchable PDF or a text file, straightens skewed scans, shows progress page by page, runs several readers in parallel, and skips pages that already have text. A Gujarati scan comes out searchable: pdf.js and poppler both find the words.
- **compare**: word-level diff (Myers) with highlights side by side, a change list, an optional pixel-difference overlay, and both files saved with the changes marked. A one-word change gets highlighted.
- **scan**: live camera with page detection, auto-capture once the page holds still, corner fixing (drag or arrow keys), filters (magic colour, b&w, original), multi-page sessions, an optional OCR step, and a photo fallback. Tested with Chromium's fake camera at desktop and 360px. Not yet tried on a real Android or iOS device.
- **edit**: text, boxes, circles, lines, highlights (multiply blend), images and whiteout. Text in Gujarati or Hindi embeds a Noto subset (fontkit); Latin stays in the standard fonts.

**Phase 4: done.** Both acceptance checks pass:
- **workflows**: builder (steps from 13 tools, order checks: merge first, split/protect/ocr-to-text last), batch runner on the worker pool with per-file status, progress, retry, cancel, a screen wake lock and naming templates (`{name}`, `{tool}`, `{date}`, `{workflow}`, `{n}`). Passwords are asked for each run and never saved; per-file picks are dropped when a workflow is saved. Built-in presets: scan cleanup (ocr → compress), send safely (scrub → compress → protect), print booklet. A saved workflow runs on 20 files unattended.
- **share target / open with**: shared or opened files land in the workspace, newest first, with "open in…" next to each. Tested with a real multipart share POST through the service worker.
- **palette**: ranked, forgiving search over names and keywords ("cmprs" finds compress), recent tools first, workflows listed, page keys, the active row kept in view.
- **pdf to word / pdf to excel (beta)**: text positions from pdf.js become lines and cells. Word gets paragraphs, headings found by size and table rows on tab stops; Excel gets a sheet per page, columns from cells that overlap sideways, and plain numbers stored as numbers. The files are minimal OOXML zipped with fflate, so no `docx` or SheetJS. The e2e check opens both in LibreOffice.
- **office → pdf**: out of scope for now. Findings, numbers and what would change that are in `docs/office-to-pdf.md`.

**Checks** (last run 2026-12-13, system Chromium)
- 61 unit tests: `pnpm test`. They cover the diff, scan geometry, script runs, workflow rules, palette ranking and the word/excel writers.
- e2e (`pnpm e2e`): 55 tests on desktop and at 360px, all passing. The isolated project also passes: offline install (every pack, 20 MB with OCR and AGPL), warm start, and perf.
- Lighthouse 12 on home, merge, settings and workspace: accessibility 100, best practices 100. Performance is 98 on a 4G mid-range profile (LCP 1.3 s) and 76–78 on Lighthouse's default slow 4G (LCP 4.1 s, mostly the SPA render wait).
- perf budgets (`tests/e2e/perf.spec.ts`, run with 1 worker), all within budget:

  | metric | measured | budget |
  |---|---|---|
  | initial JS (gzip) | 123 KB | ≤ 250 KB |
  | LCP | ~0.4 s | ≤ 2 s |
  | first 20 thumbnails of a 520-page file | 0.7–0.9 s | < 1 s |
  | merge 10 × 10 MB | ~2.0 s | < 3 s |
  | long tasks while scrolling the grid | none | none |

**Reordering feels physical** (organize grid, merge and images→pdf lists). The dragged page follows the pointer. Hovering another page moves it into that slot, the others slide aside, and the page numbers update. On release it glides into the gap; Escape puts it back. Keyboard moves, undo, delete and duplicate slide too, and focus stays on the moved item. It uses the Web Animations API (FLIP in `components/flip.ts`, no GSAP) and is off under reduced motion. E2e: `tests/e2e/reorder.spec.ts`.

**Deployed** to Cloudflare Pages: https://panna-bxs.pages.dev (classic Pages project `panna`, production branch `master`). To redeploy, run `pnpm run deploy`. That's `run deploy`, because plain `pnpm deploy` is pnpm's own command. It builds and then uploads `apps/web/dist`; from any other branch the upload becomes a preview. Production was checked in a browser: cross-origin isolated, the service worker takes over, "make everything offline" finished every pack (about 20 MB, hash-verified) in 21 s, and `/merge` reloads offline with no console errors. Source: https://github.com/Satyam085/panna (public; the About page links to it).

The first deploy found an install that froze. If a download goes silent or the browser stops the service worker mid-file, the old code waited forever, with the badge stuck at its last percentage and no error (reproduced by stopping the worker mid-install). Now a download that sends nothing for 20 s is cut off, the page gives up on a worker that's been silent for 35 s, and each file gets 3 tries before the error toast (`engines/cache.ts`, `engines/install.ts`, `tests/unit/engine-cache.test.ts`).

## next
1. Rest of the AGPL pack: PDF/A, grayscale, and a "maximum" compress through MuPDF. Text-search redaction would also fit here.
2. Try scan on a real Android Chrome and iOS Safari device (plan's phase 3 check). Only emulation has run so far.

## known issues / deviations
- Some networks block certain Cloudflare IPs. On the one used for the deploy, `panna-bxs.pages.dev` (and some other `*.pages.dev` sites) reset the connection, while the same site loads through another Cloudflare IP. It works elsewhere. On a blocked network, a custom domain or Cloudflare WARP gets around it.
- Dark only. The plan left room for a light theme later. It was built, then removed by request (2026-12-13). NeoPOP's light bottom sheets still use the light tokens in `neopop.css`.
- Text from edit and sign can be Latin, Gujarati or Hindi. Watermark, page numbers and bates still use only the standard fonts (Latin).
- scan uses a small built-in page detector (Otsu threshold, largest bright region, x±y corners) and a perspective warp, not jscanify + OpenCV.js. That saves a 10 MB pack. It needs the paper to be lighter than what it lies on; otherwise you fix the corners by hand.
- OCR ships Tesseract's SIMD build only (Chrome 91+, Firefox 89+, Safari 16.4+).
- compare pairs pages by number, so an inserted page shifts the pixel view. The word diff is document-wide and isn't affected.
- pdf to word and excel are beta. Reading order is top to bottom on each page, so two-column layouts come out interleaved; pictures, colours and fonts aren't carried over.
- HEIC input relies on the browser decoding it (Safari). There is no heic2any fallback yet.
- Rule 6: Chromium can't store a compiled `WebAssembly.Module` in IndexedDB. Engines use `compileStreaming` on the cached Response instead.
- A single dynamic `/$toolId` route replaces one route per tool, and global `pn-` classes replace CSS Modules.
- Lighthouse 12 has no PWA category any more; installability and offline use are covered by `tests/e2e/offline.spec.ts`.
- No qpdf pack: pdf-lib (the @cantoo fork) already reads and writes AES-256 and parses past broken xref tables, so protect, unlock, repair and lossless compress need no extra download. Linearization (fast web view) is not offered.
- Nothing is deployed yet.
