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

**Checks** (last run 2026-12-13, system Chromium)
- 30 unit tests: `pnpm test`
- e2e (`pnpm e2e`): 21 tool tests on desktop plus a 360px subset, an offline-install test and a warm-start test. 26/26 passed before the final run was stopped.
- perf budgets (`tests/e2e/perf.spec.ts`, run with 1 worker), all within budget:

  | metric | measured | budget |
  |---|---|---|
  | initial JS (gzip) | 120 KB | ≤ 250 KB |
  | LCP | ~0.4 s | ≤ 2 s |
  | first 20 thumbnails of a 520-page file | ~0.7 s | < 1 s |
  | merge 10 × 10 MB | ~2.1 s | < 3 s |
  | long tasks while scrolling the grid | none | none |

## next
1. Run `pnpm e2e` once more end to end. It was stopped midway after the perf and offline specs moved to the `isolated` project.
2. Write `docs/ARCHITECTURE.md`, `docs/DEPENDENCIES.md` and the README (dev, build, deploy, adding a tool).
3. Lighthouse a11y audit. Lighthouse 12 removed the PWA category, so PWA installability is checked by `offline.spec.ts` instead.
4. Phase 2: qpdf pack (protect, unlock, repair, lossless compress), compress, remove-blank, bookmarks, bates (`core.bates` op already exists), n-up/booklet, inspector, AGPL pack, offline packs UI.
5. Phases 3 and 4 as in plan.md.
6. Deploy to Cloudflare Pages (`pnpm deploy`). This needs the owner's Cloudflare account.

## known issues / deviations
- Text stamping (watermark, page numbers, signature text) uses the standard-14 fonts, so it is Latin only. Gujarati and Hindi need fontkit + Noto (planned).
- HEIC input relies on the browser decoding it (Safari). There is no heic2any fallback yet.
- Rule 6: Chromium can't store a compiled `WebAssembly.Module` in IndexedDB. Engines use `compileStreaming` on the cached Response instead.
- A single dynamic `/$toolId` route replaces one route per tool, and global `pn-` classes replace CSS Modules.
- `downloadZip` in `apps/web/src/workspace/download.ts` is unused. Remove it, and drop `fflate` from the web app if nothing else imports it.
- Nothing is deployed yet.
