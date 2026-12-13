// Copies every engine asset (wasm, OCR data, fonts, OpenCV …) into apps/web/public/engines/
// under content-addressed names, splits anything over 20 MiB into parts (Cloudflare Pages
// caps files at 25 MiB), and writes /engines/manifest.json: pack → files → sha256 → size.
// Run: node tools/chunk-assets.ts   (the web app's dev/build scripts call it)
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, relative } from 'node:path';
import type { EngineFile, EngineManifest, EnginePack } from '../packages/tool-sdk/src/engine-files.ts';

export const CHUNK = 20 * 1024 * 1024;
const ROOT = join(import.meta.dirname, '..');
const OUT = join(ROOT, 'apps/web/public/engines');

interface Entry {
  /** path inside the dependency */
  src: string;
  /** keep the directory's file names (engine fetches them by name); hash goes on the dir */
  dir?: boolean;
  filter?: (name: string) => boolean;
  /** logical name in the manifest (default: basename of src) */
  as?: string;
}

interface PackSpec {
  id: string;
  label: string;
  /** workspace package that depends on `dep` */
  from: string;
  dep: string;
  license?: string;
  entries: Entry[];
  /** extra deps of the same pack: [package, entries] */
  more?: [dep: string, entries: Entry[]][];
}

export const PACKS: PackSpec[] = [
  {
    id: 'core',
    label: 'pdf rendering data',
    from: 'packages/engine-core',
    dep: 'pdfjs-dist',
    entries: [
      { src: 'standard_fonts', dir: true },
      { src: 'cmaps', dir: true },
      { src: 'iccs', dir: true },
      { src: 'wasm', dir: true, filter: (n) => /^(jbig2|openjpeg|qcms_bg)\.wasm$|^LICENSE_(?!.*QUICKJS)/.test(n) },
    ],
  },
  {
    id: 'ocr',
    label: 'text recognition (english, gujarati, hindi)',
    from: 'packages/engine-ocr',
    dep: 'tesseract.js-core',
    entries: [{ src: 'tesseract-core-simd-lstm.wasm' }],
    more: [
      ['@tesseract.js-data/eng', [{ src: '4.0.0_best_int/eng.traineddata.gz' }]],
      ['@tesseract.js-data/guj', [{ src: '4.0.0_best_int/guj.traineddata.gz' }]],
      ['@tesseract.js-data/hin', [{ src: '4.0.0_best_int/hin.traineddata.gz' }]],
    ],
  },
  {
    // optional AGPL pack (plan rule 7): only packages/engine-agpl loads it
    id: 'agpl',
    label: 'redaction (mupdf, agpl)',
    from: 'packages/engine-agpl',
    dep: 'mupdf',
    entries: [{ src: 'dist/mupdf-wasm.wasm' }],
  },
];

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
export const hashedName = (name: string, hash: string) => {
  const ext = extname(name);
  // A URL ending in .gz/.br gets `Content-Encoding` from some servers (vite dev, Apache's AddEncoding):
  // the browser then unpacks it, the sha256 check fails and the install stops. Ship those bytes as
  // opaque .bin; the engine finds them by their logical name and unpacks them itself.
  const out = ext === '.gz' || ext === '.br' ? '.bin' : ext;
  return `${basename(name, ext)}.${hash.slice(0, 8)}${out}`;
};

/** Split a buffer into ≤ size parts. */
export const splitParts = (buf: Buffer, size = CHUNK) =>
  Array.from({ length: Math.max(1, Math.ceil(buf.length / size)) }, (_, i) => buf.subarray(i * size, (i + 1) * size));

function depDir(from: string, dep: string) {
  const p = join(ROOT, from, 'node_modules', dep);
  if (!existsSync(p)) throw new Error(`${dep} is not installed in ${from} (run pnpm install)`);
  return realpathSync(p);
}

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]));

/** Write one file (chunked if needed) and return its manifest entry. */
export function emit(buf: Buffer, name: string, urlDir: string, outDir: string, fixedName?: string): EngineFile {
  const hash = sha(buf);
  const file = fixedName ?? hashedName(basename(name), hash);
  mkdirSync(outDir, { recursive: true });
  if (buf.length <= CHUNK) {
    writeFileSync(join(outDir, file), buf);
    return { name, url: `${urlDir}/${file}`, sha256: hash, size: buf.length };
  }
  const parts = splitParts(buf).map((p, i) => {
    const partName = `${file}.part${i + 1}`;
    writeFileSync(join(outDir, partName), p);
    return { url: `${urlDir}/${partName}`, sha256: sha(p), size: p.length };
  });
  return { name, url: `${urlDir}/${file}`, sha256: hash, size: buf.length, parts };
}

function buildPack(spec: PackSpec): EnginePack {
  const files: EngineFile[] = [];
  const dirs: Record<string, string> = {};
  let version = '';
  let license = spec.license ?? '';
  for (const [dep, entries] of [[spec.dep, spec.entries], ...(spec.more ?? [])] as [string, Entry[]][]) {
    const base = depDir(spec.from, dep);
    const pkg = JSON.parse(readFileSync(join(base, 'package.json'), 'utf8'));
    version ||= `${dep}@${pkg.version}`;
    license ||= pkg.license;
    for (const e of entries) {
      const src = join(base, e.src);
      const logical = e.as ?? basename(e.src);
      if (!e.dir) {
        files.push(emit(readFileSync(src), logical, `/engines/${spec.id}`, join(OUT, spec.id)));
        continue;
      }
      const list = walk(src)
        .filter((f) => !e.filter || e.filter(relative(src, f)))
        .sort();
      const dirHash = sha(Buffer.from(list.map((f) => `${relative(src, f)}:${sha(readFileSync(f))}`).join('\n')));
      const dirName = `${logical}.${dirHash.slice(0, 8)}`;
      dirs[logical] = `/engines/${spec.id}/${dirName}/`;
      for (const f of list) {
        const rel = relative(src, f);
        const urlDir = `/engines/${spec.id}/${dirName}${dirname(rel) === '.' ? '' : `/${dirname(rel)}`}`;
        const outDir = join(OUT, spec.id, dirName, dirname(rel));
        files.push(emit(readFileSync(f), `${logical}/${rel}`, urlDir, outDir, basename(rel)));
      }
    }
  }
  return { id: spec.id, label: spec.label, version, license, dirs, files };
}

export function run(packs = PACKS): EngineManifest {
  rmSync(OUT, { recursive: true, force: true });
  const built = Object.fromEntries(packs.map((p) => [p.id, buildPack(p)]));
  const all = Object.values(built).flatMap((p) => p.files.map((f) => f.sha256));
  const manifest: EngineManifest = { build: sha(Buffer.from(all.join())).slice(0, 12), packs: built };
  const text = `${JSON.stringify(manifest, null, 1)}\n`;
  writeFileSync(join(OUT, 'manifest.json'), text); // served: the app checks it for updates
  writeFileSync(join(ROOT, 'apps/web/src/engines/manifest.json'), text); // bundled: vite won't import from public/
  return manifest;
}

if (import.meta.main) {
  const m = run();
  for (const p of Object.values(m.packs)) {
    const mb = (p.files.reduce((n, f) => n + f.size, 0) / 1048576).toFixed(1);
    console.log(`engines: ${p.id.padEnd(7)} ${String(p.files.length).padStart(4)} files ${mb.padStart(6)} MB  ${p.version}`);
  }
}
