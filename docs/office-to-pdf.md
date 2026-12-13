# office → pdf: feasibility spike

**Verdict: out of scope for now.** Converting Word, Excel or PowerPoint files to PDF on the device needs LibreOffice compiled to WebAssembly. Panna can already deliver an engine like that, but it can't yet find one that is small enough, self-hostable and proven to run on phones. Time-boxed spike, December 2026. Nothing was built.

## what it would take

The only client-side engine with real layout fidelity for .docx, .xlsx and .pptx is LibreOffice compiled to WebAssembly: "LOWA", packaged by allotropia as ZetaOffice and driven from JavaScript by zetajs (MIT).

Panna already has what such an engine needs to be delivered:
- **Threads:** `_headers` sends `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. The app is cross-origin isolated, so `SharedArrayBuffer` and WASM threads work.
- **Large files:** `tools/chunk-assets.ts` splits any file over 20 MiB into parts, under Cloudflare Pages' 25 MiB limit, and the service worker verifies each part by SHA-256.
- **Optional packs:** the AGPL pack already shows how to ship an engine with a different licence as a separate download, with a source link on the About page.

## what blocks it

1. **Size.**
   - The best published figure for ZetaOffice is 32 MB of binary plus 15 MB of data (allotropia, November 2024).
   - Third-party npm builds of LibreOffice for the browser list about 240 MB for the first download.
   - Panna's whole offline set is about 20 MB today. Rule 7 ("make everything offline" fetches every pack) would at least triple that for one tool.
2. **No self-hostable official build.** ZetaOffice's examples load the engine from zetaoffice.net's CDN. Rule 2 forbids loading code from a CDN. Self-hosting means one of two things:
   - building LibreOffice with Emscripten ourselves, a multi-hour build on a large machine that would have to be redone for each update;
   - adopting a third-party build such as `@bentopdf/libreoffice-wasm` (MPL-2.0), whose size, fidelity and upkeep would need vetting.
3. **Memory on phones.** LibreOffice's heap runs to hundreds of megabytes. iOS Safari and low-end Android kill tabs with that much WASM memory. This was not tested here.
4. **Licence.** LibreOffice is MPL-2.0, a file-level copyleft. It could ship as an optional pack with a source offer, like the AGPL pack, but it sits outside rule 7's MIT/Apache/BSD core.

## alternatives considered

- **.docx → HTML (mammoth, docx-preview) → PDF:** panna has no layout engine that paginates HTML into a PDF inside a worker, and these converters drop much of the layout.
- **The browser's own print to PDF:** it opens a dialog instead of producing a file the app can use, and it still needs the document rendered as HTML first.
- **Commercial WASM SDKs (Nutrient, Apryse):** proprietary and paid. Excluded by rule 7.

## what people can do today

- Every office app exports PDF itself: Word, Google Docs and LibreOffice under File → Export or Download, and phone apps through Share → Print → Save as PDF.
- Photos and screenshots go through **images → pdf**.

## revisit when

A LibreOffice WASM build:
- can be self-hosted under about 50 MB compressed, from a reproducible build;
- converts a 20-page .docx on a mid-range Android phone and on iOS Safari without the tab being killed.

Then it would go in `packages/engine-office` as an optional pack, downloaded only when someone opens the tool, like the AGPL pack.

## sources

- [Launching ZetaJS for ZetaOffice](https://blog.allotropia.de/2024/11/08/launching-zetaoffice/) (allotropia, November 2024)
- [LibreOffice JavaScript WebWidget, SFSCON 2024 slides](https://sfscon.it/wp-content/uploads/2024/11/17307577791742024-11-08-Moritz-Duge-Allotropia-LibreOffice-JavaScript-WebWidget-SFSCON-2024.pdf): the 32 MB + 15 MB figure
- [zetajs on npm](https://npmjs.com/package/zetajs): MIT; its examples load ZetaOffice from its CDN by default
- [@matbee/libreoffice-converter](https://www.pkgstats.com/pkg:@matbee/libreoffice-converter): about 240 MB first download
- [@bentopdf/libreoffice-wasm](https://www.jsdelivr.com/package/npm/@bentopdf/libreoffice-wasm): MPL-2.0
- [LibreOffice WASM at FrOSCon 2022](https://programm.froscon.de/2022/system/event_attachments/attachments/000/000/707/original/froscon_2022_wasm.pdf): earlier builds of 35 MB packed and 150 MB optimised
- [The Register, February 2025](https://www.theregister.com/2025/02/13/libreoffice_wasm_zetaoffice/): status of the WASM port
