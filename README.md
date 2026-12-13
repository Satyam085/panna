# panna

every pdf tool. none of the uploading.

panna is an installable, offline PWA for PDF work: merge, split, organize, sign, fill forms, convert and more. Everything runs in your browser. There is no server-side processing, nothing is uploaded, and there is no analytics. Once installed it works in airplane mode.

## develop

Requires Node ≥ 24 and pnpm 12.

```sh
pnpm install
pnpm dev            # builds engine packs + licenses, then the Vite dev server (service worker off in dev)
pnpm corpus         # generate the test PDFs into tests/corpus/out (needs Chromium for the scanned pages)
```

| command | what it does |
|---|---|
| `pnpm build` | engine packs → Vite build → `verify-offline-manifest` gate (fails if any file wouldn't be available offline) |
| `pnpm serve` | serves `apps/web/dist` the way Cloudflare Pages will (`_headers`, `_redirects`, SPA fallback) |
| `pnpm test` | unit tests (Vitest) |
| `pnpm e2e` | Playwright: every tool on desktop + 360px, then the offline/perf specs alone (`--workers=1`). Set `CHROMIUM=/path/to/chrome` if Chromium isn't at `/usr/sbin/chromium-browser` |
| `pnpm lint` / `pnpm typecheck` | Biome / TypeScript |

## deploy

The build output is a static folder, served from Cloudflare Pages with no Functions or Workers.

```sh
pnpm build
pnpm deploy         # wrangler pages deploy apps/web/dist --project-name panna
```

`apps/web/public/_headers` sets the CSP (`connect-src 'self'`), COOP/COEP and the cache rules. Engine files are content-addressed and immutable; `engines/manifest.json` and `sw.js` are `no-cache`.

## add a tool

1. Register it in `apps/web/src/tools/registry.ts`: id, name, blurb, category, the engines it needs, and `load: () => import('./my-tool.tsx')`.
2. Write `apps/web/src/tools/my-tool.tsx`:

   ```tsx
   import { makeRef } from '@panna/tool-sdk';
   import { defineTool, outName, PDF } from './kit.tsx';

   export default defineTool('my-tool', {
     engines: ['core'],
     accepts: PDF,
     multiInput: false,
     defaultOptions: { level: 1 },
     OptionsPanel: ({ value, onChange }) => null, // NeoPOP controls from components/ui.tsx
     validate: (files) => (files.length ? null : 'add a pdf first'),
     async run([file], opts, ctx) {
       const core = await ctx.engines.get('core');           // a cancellable job worker
       const out = await core.someOp(file.id, opts);         // reads/writes OPFS inside the worker
       return [makeRef(out, outName(file, 'done', 'pdf'))];
     },
   });
   ```

   The tool page shell supplies file picking, progress, cancel, the result screen and "continue with another tool".
3. If it needs new PDF logic, add an op in `packages/engine-core/src/ops/` and export it from `ops/index.ts`. Heavy work belongs in a worker, never on the main thread.
4. Add an e2e test in `tests/e2e/tools.spec.ts` that checks the output file.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/DEPENDENCIES.md](docs/DEPENDENCIES.md) and [docs/PROGRESS.md](docs/PROGRESS.md).
