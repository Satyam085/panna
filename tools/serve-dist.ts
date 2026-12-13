// Static server that mimics Cloudflare Pages: applies `_headers` and the `_redirects`
// SPA fallback, so local/e2e runs see the production CSP and COOP/COEP.
// Usage: node tools/serve-dist.ts <dir> [--port 4173] [--log]
// With --log, every request that reaches this "origin" is recorded; GET /__log returns
// them and POST /__log/reset clears them (used by the cold/warm cache e2e test).
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';

const args = process.argv.slice(2);
const root = resolve(args.find((a) => !a.startsWith('--') && !/^\d+$/.test(a)) ?? 'apps/web/dist');
const port = Number(args[args.indexOf('--port') + 1] || process.env.PORT || 4173);
const logOn = args.includes('--log');
const log: string[] = [];

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
};

type Rule = { re: RegExp; set: [string, string][]; detach: string[] };

/** Cloudflare `_headers`: unindented line = URL pattern, indented `Name: value` = header, `! Name` = detach. */
export function parseHeaders(text: string): Rule[] {
  const rules: Rule[] = [];
  for (const raw of text.split('\n')) {
    if (!raw.trim() || raw.trim().startsWith('#')) continue;
    if (!/^\s/.test(raw)) {
      const re = new RegExp(
        `^${raw
          .trim()
          .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
          .replace(/\*/g, '.*')}$`,
      );
      rules.push({ re, set: [], detach: [] });
      continue;
    }
    const rule = rules.at(-1);
    if (!rule) continue;
    const line = raw.trim();
    if (line.startsWith('!')) rule.detach.push(line.slice(1).trim().toLowerCase());
    else {
      const i = line.indexOf(':');
      rule.set.push([line.slice(0, i).trim().toLowerCase(), line.slice(i + 1).trim()]);
    }
  }
  return rules;
}

export function headersFor(rules: Rule[], path: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of rules) {
    if (!r.re.test(path)) continue;
    for (const d of r.detach) delete out[d];
    for (const [k, v] of r.set) out[k] = v;
  }
  return out;
}

if (import.meta.main) start();

function start() {
  const read = (f: string) => (existsSync(join(root, f)) ? readFileSync(join(root, f), 'utf8') : '');
  const rules = parseHeaders(read('_headers'));
  const spa = /^\/\*\s+\/index\.html\s+200/m.test(read('_redirects'));

  createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (logOn && url.pathname === '/__log') {
      if (req.method === 'POST') log.length = 0;
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(log));
      return;
    }
    if (logOn) log.push(url.pathname);
    let path = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
    let file = join(root, path);
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
    if (!existsSync(file)) {
      if (!spa || extname(path)) {
        res.writeHead(404, headersFor(rules, path)).end('not found');
        return;
      }
      path = '/index.html';
      file = join(root, path);
    }
    res.writeHead(200, {
      'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
      'content-length': statSync(file).size,
      ...headersFor(rules, url.pathname),
    });
    if (req.method === 'HEAD') res.end();
    else createReadStream(file).pipe(res);
  }).listen(port, () => console.log(`serving ${root} on http://localhost:${port}`));
}
