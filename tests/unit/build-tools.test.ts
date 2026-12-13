import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { hashedName, splitParts } from '../../tools/chunk-assets.ts';
import { headersFor, parseHeaders } from '../../tools/serve-dist.ts';
import { engineUrls, precacheUrls, verify } from '../../tools/verify-offline-manifest.ts';

const WEB = join(import.meta.dirname, '../../apps/web');

test('_headers: strict CSP everywhere, immutable engines, no-cache manifest and sw', () => {
  const rules = parseHeaders(readFileSync(join(WEB, 'public/_headers'), 'utf8'));
  const page = headersFor(rules, '/merge');
  expect(page['content-security-policy']).toContain("connect-src 'self'");
  expect(page['content-security-policy']).not.toMatch(/https?:/);
  expect(page['cross-origin-embedder-policy']).toBe('require-corp');
  expect(headersFor(rules, '/engines/core/x.12345678.wasm')['cache-control']).toContain('immutable');
  expect(headersFor(rules, '/engines/manifest.json')['cache-control']).toMatch(/no-cache/);
  expect(headersFor(rules, '/sw.js')['cache-control']).toMatch(/no-cache/);
});

test('parseHeaders: later rules override, "!" detaches', () => {
  const rules = parseHeaders('/*\n  X-A: 1\n  X-B: 2\n/special/*\n  ! X-B\n  X-A: 3\n');
  expect(headersFor(rules, '/x')).toEqual({ 'x-a': '1', 'x-b': '2' });
  expect(headersFor(rules, '/special/y')).toEqual({ 'x-a': '3' });
});

test('content-addressed names and chunking', () => {
  expect(hashedName('tesseract-core.wasm', 'abcdef0123456789')).toBe('tesseract-core.abcdef01.wasm');
  // never served as .gz: servers would add Content-Encoding and the browser would unpack it
  expect(hashedName('eng.traineddata.gz', 'abcdef0123456789')).toBe('eng.traineddata.abcdef01.bin');
  const parts = splitParts(Buffer.alloc(45), 20);
  expect(parts.map((p) => p.length)).toEqual([20, 20, 5]);
  expect(splitParts(Buffer.alloc(0), 20)).toHaveLength(1);
});

test('offline manifest parsing', () => {
  const sw =
    'self.__WB_MANIFEST=[{"revision":"abc","url":"index.html"},{"revision":null,"url":"assets/a-1.js"}];const m={"url":"engines/x"}';
  expect([...precacheUrls(sw)]).toEqual(['index.html', 'assets/a-1.js']);
  const manifest = JSON.stringify({
    build: 'b',
    packs: {
      core: { files: [{ url: '/engines/core/a.1.bin' }, { url: '/engines/core/b.1.bin', parts: [{ url: '/engines/core/b.1.part0' }] }] },
    },
  });
  expect([...engineUrls(manifest)].sort()).toEqual(['engines/core/a.1.bin', 'engines/core/b.1.part0']);
});

test.skipIf(!existsSync(join(WEB, 'dist/sw.js')))('the built app is fully covered by the offline manifests', () => {
  expect(verify(join(WEB, 'dist')).problems).toEqual([]);
});
