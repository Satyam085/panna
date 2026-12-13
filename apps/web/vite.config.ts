import { tanstackRouter } from '@tanstack/router-plugin/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// Same isolation headers as public/_headers, so dev/preview behave like Cloudflare Pages.
const isolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

// ponytail: mupdf's 10 MB wasm comes from the verified `agpl` engine pack (instantiateWasm);
// this stops Vite from also emitting it as a bundle asset through mupdf's fallback URL.
const noMupdfWasmAsset = (): Plugin => ({
  name: 'panna:no-mupdf-wasm-asset',
  enforce: 'pre',
  transform: (code, id) => (id.includes('mupdf-wasm.js') ? code.replace('new URL("mupdf-wasm.wasm",import.meta.url).href', '""') : null),
});

// ponytail: the Emscripten builds of mupdf and tesseract import node builtins on code paths that only
// run under node. In a worker those never run, so give them an empty module instead of Vite's
// browser-external stub, which warns about each one on every build.
const NODE_ONLY = /^(node:)?(fs|path|crypto|module)$/;
const noNodeBuiltins = (): Plugin => ({
  name: 'panna:no-node-builtins',
  enforce: 'pre',
  resolveId: (id) => (NODE_ONLY.test(id) ? '\0node-only' : null),
  load: (id) => (id === '\0node-only' ? 'export default {};' : null),
});

export default defineConfig({
  plugins: [
    noMupdfWasmAsset(),
    tanstackRouter({ target: 'react', autoCodeSplitting: true, quoteStyle: 'single' }),
    react(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      injectRegister: false,
      manifest: false, // public/manifest.webmanifest is the source of truth
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,woff,woff2,svg,png,ico,webmanifest}'],
        globIgnores: ['engines/**', 'sw.js'],
        maximumFileSizeToCacheInBytes: 16 * 1024 * 1024,
      },
      devOptions: { enabled: false },
    }),
  ],
  worker: { format: 'es', plugins: () => [noMupdfWasmAsset(), noNodeBuiltins()] },
  build: { target: 'es2023', sourcemap: false, assetsInlineLimit: 0, chunkSizeWarningLimit: 1500 },
  server: { headers: isolation },
  preview: { headers: isolation },
});
