// pdf.js ships no types for its worker entry; importing it only runs its side effects.
declare module 'pdfjs-dist/build/pdf.worker.mjs';

// Vite asset URLs (fonts the worker fetches when a document needs them).
declare module '*.woff?url' {
  const url: string;
  export default url;
}

// fontkit 3's modular entry points ship without types; panna uses this much of them.
declare module 'fontkit/core' {
  export function create(buf: Uint8Array): unknown;
  export function registerFormat(format: unknown): void;
}
declare module 'fontkit/formats/WOFFFont' {
  export const WOFFFont: unknown;
}
declare module 'fontkit/shapers/DefaultShaper' {
  export function registerShaper(shaper: unknown): void;
}
declare module 'fontkit/shapers/IndicShaper' {
  export const IndicShaper: unknown;
}
