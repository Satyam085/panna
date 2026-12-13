# dependencies

Every dependency, with its licence and the reason it is here. Core stays MIT/Apache/BSD/ISC/OFL. AGPL engines may only live in `packages/engine-agpl/` as a separately loaded, optional pack; MuPDF is the one there now. qpdf was planned but isn't needed: pdf-lib covers its jobs. The in-app list at `/about` is generated from the installed packages by `tools/gen-licenses.ts` at build time.

## shipped to the browser

| package | licence | why |
|---|---|---|
| react, react-dom (+ scheduler) | MIT | UI |
| @tanstack/react-router (+ router-core, history, store, react-store, seroval, cookie-es, isbot, tiny helpers) | MIT / Unlicense | typed file-based routing with code splitting; search params carry file ids between tools |
| zustand (+ use-sync-external-store) | MIT | tiny global stores (workspace, install status, toasts) |
| idb | ISC | promise wrapper over IndexedDB (file metadata, signatures, options, workflows) |
| comlink | Apache-2.0 | typed RPC to engine workers |
| pdf-lib → `@cantoo/pdf-lib` | MIT | writing PDFs (merge, split, stamp, forms, metadata). The maintained fork adds AES-256 encryption, password loading and many fixes; aliased as `pdf-lib` |
| pdfjs-dist | Apache-2.0 | parsing and rendering (thumbnails, previews, pdf→image, page sizes, text). Its standard fonts, CMaps, ICC profiles and WASM decoders ship as the `core` engine pack |
| fflate | MIT | ZIP output for multi-file results (in the core worker; store-only for PDFs and images) |
| html-entities, node-html-better-parser, culori, tslib | MIT / 0BSD | transitive dependencies of `@cantoo/pdf-lib` (SVG drawing support) |
| @fontsource-variable/outfit | OFL-1.1 | UI typeface (stand-in for Gilroy) |
| @fontsource/playfair-display | OFL-1.1 | display serif for headlines (stand-in for Cirka) |
| @fontsource/jetbrains-mono | OFL-1.1 | numbers, sizes, shortcuts |
| @fontsource/great-vibes, dancing-script, caveat | OFL-1.1 | typed-signature styles (Latin) |
| tesseract.js-core | Apache-2.0 | OCR. Tesseract 5 compiled to WASM; only `tesseract-core-simd-lstm.wasm` ships, as the `ocr` engine pack (the tesseract.js wrapper is not used: it defaults to a CDN) |
| @tesseract.js-data/eng, guj, hin | MIT (data Apache-2.0) | `best_int` language models, gzipped, in the `ocr` pack; inflated in the worker with `DecompressionStream` |
| fontkit (+ restructure, dfa, unicode-trie, unicode-properties, brotli, fflate) | MIT | shapes and subsets Noto fonts so text in Gujarati and Hindi can be written into PDFs. Only its WOFF reader and Indic shaper load, lazily, in the core worker |
| @fontsource/noto-sans-gujarati, @fontsource/noto-sans-devanagari | OFL-1.1 | the fonts embedded (as subsets) for Gujarati and Hindi text; WOFF files, fetched by the worker when needed |
| mupdf (optional `agpl` pack) | AGPL-3.0-or-later | true redaction (text, images and vector art under a box are removed). Lives only in `packages/engine-agpl`, runs in its own worker, and its 9.9 MB WASM downloads as a separate verified engine pack |
| NeoPOP design language (adapted) | Apache-2.0 | colour values, type scale, component geometry and edge-colour rule from CRED's neopop-web/-android, rewritten as plain CSS. Unofficial; no CRED branding |

## build and test only

| package | licence | why |
|---|---|---|
| vite | MIT | bundler and dev server |
| @vitejs/plugin-react | MIT | React fast refresh, JSX |
| @tanstack/router-plugin | MIT | generates the route tree, splits route code |
| vite-plugin-pwa | MIT | builds the custom service worker and injects the precache list (no Workbox runtime shipped) |
| typescript | Apache-2.0 | types (`tsc --noEmit`) |
| @biomejs/biome | MIT OR Apache-2.0 | lint + format in one fast tool |
| vitest | MIT | unit tests |
| @playwright/test | Apache-2.0 | e2e, offline, perf tests; icon rendering; corpus scans |
| @types/node, @types/react, @types/react-dom | MIT | type definitions |
| pdf-lib, pdfjs-dist, fflate (root devDependencies) | as above | test corpus generation and output checks in Node |

## removed
- **workbox-precaching / workbox-window / workbox-build**: the custom SW does precache, verify and update itself.
- **@pdf-lib/fontkit**: not needed until Unicode text stamping lands (it will come back for Noto Gujarati/Devanagari).
- **fflate in the web app**: zipping happens in the worker only.

## planned but not used
- **qpdf**: pdf-lib covers protect, unlock, repair and lossless compress.
- **jscanify + OpenCV.js**: a 10 MB pack for page detection. A ~100-line detector in `tool-sdk/scan.ts` does the same corner pick on a brightness region instead.
- **docx, SheetJS CE**: pdf to word and excel write minimal OOXML by hand and zip it with fflate, which the core worker already has. (SheetJS also stopped publishing new versions to npm.)
- **LibreOffice WASM** for office → pdf: too big to self-host for one tool today; see `docs/office-to-pdf.md`.
- **tesseract.js** (the wrapper): it fetches its core and languages from a CDN by default. panna drives `tesseract.js-core` directly.
