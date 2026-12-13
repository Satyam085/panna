// Build gate (plan §4.6 Rule 7): every emitted file must be reachable offline — either in the
// service worker precache or listed in engines/manifest.json. Exits non-zero otherwise.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/** Files that are never fetched by the app at runtime (or are the manifest/SW themselves). */
const ALLOW = new Set(['sw.js', '_headers', '_redirects', 'engines/manifest.json']);

/** URLs of the injected precache list (`{"revision":…,"url":…}` entries; the embedded engine manifest has no revisions). */
export const precacheUrls = (sw: string) =>
  new Set([...sw.matchAll(/\{"revision":(?:"[^"]*"|null),"url":"([^"]+)"\}/g)].map((m) => (m[1] as string).replace(/^\//, '')));

export function engineUrls(manifestJson: string) {
  const m = JSON.parse(manifestJson) as { packs: Record<string, { files: { url: string; parts?: { url: string }[] }[] }> };
  const out = new Set<string>();
  for (const p of Object.values(m.packs))
    for (const f of p.files) for (const u of f.parts ? f.parts.map((x) => x.url) : [f.url]) out.add(u.replace(/^\//, ''));
  return out;
}

function walk(dir: string, root = dir): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name), root) : [relative(root, join(dir, e.name)).split(sep).join('/')],
  );
}

export function verify(dist: string) {
  const files = walk(dist);
  const pre = precacheUrls(readFileSync(join(dist, 'sw.js'), 'utf8'));
  const eng = engineUrls(readFileSync(join(dist, 'engines', 'manifest.json'), 'utf8'));
  const present = new Set(files);
  const problems = [
    ...files.filter((f) => !ALLOW.has(f) && !pre.has(f) && !eng.has(f)).map((f) => `not available offline: ${f}`),
    ...[...pre].filter((u) => !present.has(u)).map((u) => `precached but missing from dist: ${u}`),
    ...[...eng].filter((u) => !present.has(u)).map((u) => `in engine manifest but missing from dist: ${u}`),
  ];
  return { problems, precached: pre.size, engineFiles: eng.size, total: files.length };
}

if (import.meta.main) {
  const dist = process.argv[2] ?? 'dist';
  const r = verify(dist);
  if (r.problems.length) {
    console.error(r.problems.join('\n'));
    console.error(`offline manifest check failed: ${r.problems.length} problem(s)`);
    process.exit(1);
  }
  console.log(`offline manifest ok: ${r.precached} precached + ${r.engineFiles} engine files cover all ${r.total} files`);
}
