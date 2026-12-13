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

**Checks** (last run 2026-12-13, system Chromium)
- 32 unit tests: `pnpm test`
- e2e (`pnpm e2e`): 22 phase 1 and 11 phase 2 tool tests on desktop and at 360px, all passing. Offline install (now including the 9.9 MB AGPL pack) and warm start pass in the isolated project.
- Lighthouse 12 on home, merge, settings and workspace: accessibility 100, best practices 100. Performance is 98 on a 4G mid-range profile (LCP 1.3 s) and 76–78 on Lighthouse's default slow 4G (LCP 4.1 s, mostly the SPA render wait).
- perf budgets (`tests/e2e/perf.spec.ts`, run with 1 worker), all within budget:

  | metric | measured | budget |
  |---|---|---|
  | initial JS (gzip) | 121 KB | ≤ 250 KB |
  | LCP | ~0.4 s | ≤ 2 s |
  | first 20 thumbnails of a 520-page file | ~0.7 s | < 1 s |
  | merge 10 × 10 MB | ~2.1 s | < 3 s |
  | long tasks while scrolling the grid | none | none |

## next
1. Rest of the AGPL pack: PDF/A, grayscale, and a "maximum" compress through MuPDF. Text-search redaction would also fit here.
2. Before deploying: put the public source URL on the About page. The AGPL needs a source offer for `packages/engine-agpl` and MuPDF.
3. Phases 3 and 4 as in plan.md.
4. Deploy to Cloudflare Pages (`pnpm deploy`). This needs the owner's Cloudflare account.

## known issues / deviations
- Text stamping (watermark, page numbers, signature text) uses the standard-14 fonts, so it is Latin only. Gujarati and Hindi need fontkit + Noto (planned).
- HEIC input relies on the browser decoding it (Safari). There is no heic2any fallback yet.
- Rule 6: Chromium can't store a compiled `WebAssembly.Module` in IndexedDB. Engines use `compileStreaming` on the cached Response instead.
- A single dynamic `/$toolId` route replaces one route per tool, and global `pn-` classes replace CSS Modules.
- Lighthouse 12 has no PWA category any more; installability and offline use are covered by `tests/e2e/offline.spec.ts`.
- No qpdf pack: pdf-lib (the @cantoo fork) already reads and writes AES-256 and parses past broken xref tables, so protect, unlock, repair and lossless compress need no extra download. Linearization (fast web view) is not offered.
- Nothing is deployed yet.
