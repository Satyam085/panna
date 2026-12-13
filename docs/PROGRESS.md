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

**Checks** (last run 2026-12-13, system Chromium)
- 44 unit tests: `pnpm test`. They cover the diff, scan geometry and script runs.
- e2e (`pnpm e2e`): 47 tool tests on desktop and at 360px, all passing. The isolated project also passes: offline install (every pack, 20 MB with OCR and AGPL), warm start, and perf.
- Lighthouse 12 on home, merge, settings and workspace: accessibility 100, best practices 100. Performance is 98 on a 4G mid-range profile (LCP 1.3 s) and 76–78 on Lighthouse's default slow 4G (LCP 4.1 s, mostly the SPA render wait).
- perf budgets (`tests/e2e/perf.spec.ts`, run with 1 worker), all within budget:

  | metric | measured | budget |
  |---|---|---|
  | initial JS (gzip) | 122 KB | ≤ 250 KB |
  | LCP | ~0.4 s | ≤ 2 s |
  | first 20 thumbnails of a 520-page file | 0.7–0.9 s | < 1 s |
  | merge 10 × 10 MB | ~2.0 s | < 3 s |
  | long tasks while scrolling the grid | none | none |

## next
1. Rest of the AGPL pack: PDF/A, grayscale, and a "maximum" compress through MuPDF. Text-search redaction would also fit here.
2. Before deploying: put the public source URL on the About page. The AGPL needs a source offer for `packages/engine-agpl` and MuPDF.
3. Phase 4: workflows and batch, File Handling and Share Target checks, palette polish, pdf→word/excel (beta), office→pdf spike notes.
4. Try scan on a real Android Chrome and iOS Safari device (plan's phase 3 check). Only emulation has run so far.
5. Deploy to Cloudflare Pages (`pnpm deploy`). This needs the owner's Cloudflare account.

## known issues / deviations
- Text from edit and sign can be Latin, Gujarati or Hindi. Watermark, page numbers and bates still use only the standard fonts (Latin).
- scan uses a small built-in page detector (Otsu threshold, largest bright region, x±y corners) and a perspective warp, not jscanify + OpenCV.js. That saves a 10 MB pack. It needs the paper to be lighter than what it lies on; otherwise you fix the corners by hand.
- OCR ships Tesseract's SIMD build only (Chrome 91+, Firefox 89+, Safari 16.4+).
- compare pairs pages by number, so an inserted page shifts the pixel view. The word diff is document-wide and isn't affected.
- HEIC input relies on the browser decoding it (Safari). There is no heic2any fallback yet.
- Rule 6: Chromium can't store a compiled `WebAssembly.Module` in IndexedDB. Engines use `compileStreaming` on the cached Response instead.
- A single dynamic `/$toolId` route replaces one route per tool, and global `pn-` classes replace CSS Modules.
- Lighthouse 12 has no PWA category any more; installability and offline use are covered by `tests/e2e/offline.spec.ts`.
- No qpdf pack: pdf-lib (the @cantoo fork) already reads and writes AES-256 and parses past broken xref tables, so protect, unlock, repair and lossless compress need no extra download. Linearization (fast web view) is not offered.
- Nothing is deployed yet.
