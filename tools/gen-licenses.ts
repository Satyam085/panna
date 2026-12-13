// Writes apps/web/src/generated/licenses.json: every package that ships to the browser
// (production dependency closure of @panna/web, workspace packages included), for the About page.
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

interface Pkg {
  name: string;
  version: string;
  license?: string | { type: string };
  homepage?: string;
  repository?: string | { url: string };
  author?: string | { name: string };
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
}
export interface LicenseEntry {
  name: string;
  version: string;
  license: string;
  url?: string;
  author?: string;
}

/** Node's lookup: <ancestor>/node_modules/<name>, skipping ancestors that are node_modules dirs. */
function locate(from: string, name: string): string | null {
  for (let d = from; ; d = dirname(d)) {
    if (basename(d) !== 'node_modules') {
      const c = join(d, 'node_modules', name);
      if (existsSync(join(c, 'package.json'))) return realpathSync(c);
    }
    if (dirname(d) === d) return null;
  }
}

export function collect(root: string, extra: LicenseEntry[] = []): LicenseEntry[] {
  const seen = new Map<string, LicenseEntry>();
  const walk = (dir: string, isRoot: boolean) => {
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as Pkg;
    const key = `${pkg.name}@${pkg.version}`;
    if (seen.has(key)) return;
    if (!isRoot && !pkg.name.startsWith('@panna/')) {
      const lic = typeof pkg.license === 'object' ? pkg.license.type : (pkg.license ?? 'see package');
      const repo = typeof pkg.repository === 'object' ? pkg.repository.url : pkg.repository;
      const url = (pkg.homepage ?? repo ?? `https://www.npmjs.com/package/${pkg.name}`).replace(/^git\+/, '').replace(/\.git$/, '');
      const author = typeof pkg.author === 'object' ? pkg.author.name : pkg.author;
      seen.set(key, { name: pkg.name, version: pkg.version, license: lic, url, ...(author ? { author } : {}) });
    } else seen.set(key, { name: pkg.name, version: pkg.version, license: '' });
    // optional deps are native/Node extras (e.g. canvas for pdf.js in Node): never shipped to the browser
    for (const dep of Object.keys(pkg.dependencies ?? {})) {
      if (dep.startsWith('@types/')) continue;
      const at = locate(dir, dep);
      if (at) walk(at, false);
    }
  };
  walk(realpathSync(root), true);
  return [...[...seen.values()].filter((e) => e.license), ...extra].sort((a, b) => a.name.localeCompare(b.name));
}

if (import.meta.main) {
  const web = join(import.meta.dirname, '..', 'apps', 'web');
  const list = collect(web, [
    {
      name: 'NeoPOP design language (adapted)',
      version: '1.0.0',
      license: 'Apache-2.0',
      url: 'https://github.com/CRED-CLUB/neopop-web',
      author: 'Dreamplug Technologies Private Limited (CRED)',
    },
  ]);
  mkdirSync(join(web, 'src', 'generated'), { recursive: true });
  writeFileSync(join(web, 'src', 'generated', 'licenses.json'), `${JSON.stringify(list, null, 1)}\n`);
  console.log(`licenses: ${list.length} packages`);
}
