/// <reference lib="webworker" />
// Panna's service worker (plan §4.6).
// - panna-shell-<hash>: the app shell, precached at install; unchanged files are copied from the
//   previous shell cache instead of re-downloaded, so an update costs only what changed.
// - panna-engines: engine files, cache-first, SHA-256 verified before storing, never evicted by
//   version: an entry is deleted only once the manifest no longer lists its URL.
// - before a new version can activate it first fetches every changed file of the packs this
//   device already has, so the installed app is never half-updated.
import { type EngineManifest, packUrls, urlHashes } from '@panna/tool-sdk';
import embedded from '../public/engines/manifest.json';
import { cacheEngineUrl, ENGINE_CACHE } from './engines/cache.ts';

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: { url: string; revision: string | null }[] };

const manifest = embedded as EngineManifest;
const PRECACHE = self.__WB_MANIFEST;
const SHARE_CACHE = 'panna-share';

const keyOf = (e: { url: string; revision: string | null }) => new URL(e.url, self.location.href).pathname;
const revOf = new Map(PRECACHE.map((e) => [keyOf(e), e.revision ?? '']));

async function hashOf(s: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d).slice(0, 6)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const SHELL = hashOf(JSON.stringify(PRECACHE) + manifest.build).then((h) => `panna-shell-${h}`);
const REV = 'x-panna-rev';

/** Fill the new shell cache, reusing identical entries from older shell caches. */
async function precache() {
  const name = await SHELL;
  const cache = await caches.open(name);
  const olds = await Promise.all(
    (await caches.keys()).filter((k) => k.startsWith('panna-shell-') && k !== name).map((k) => caches.open(k)),
  );
  await Promise.all(
    [...revOf].map(async ([path, rev]) => {
      if (await cache.match(path)) return;
      for (const old of olds) {
        const hit = await old.match(path);
        if (hit && hit.headers.get(REV) === rev) return cache.put(path, hit);
      }
      const res = await fetch(path, { cache: 'no-cache' });
      if (!res.ok) throw new Error(`precache ${path}: ${res.status}`);
      // remember the revision so the next version can tell whether to reuse this entry
      const headers = new Headers(res.headers);
      headers.set(REV, rev);
      await cache.put(path, new Response(await res.blob(), { status: res.status, headers }));
    }),
  );
}

/** Packs this device already holds (any file of any version cached) get their changed files now. */
async function refreshInstalledPacks() {
  const engines = await caches.open(ENGINE_CACHE);
  const have = new Set((await engines.keys()).map((r) => new URL(r.url).pathname));
  if (!have.size) return;
  const hashes = urlHashes(manifest);
  for (const pack of Object.values(manifest.packs)) {
    const urls = packUrls(pack);
    const prefix = `/engines/${pack.id}/`;
    const installed = [...have].some((u) => u.startsWith(prefix));
    if (!installed) continue;
    for (const u of urls) if (!have.has(u)) await cacheEngineUrl(u, hashes.get(u) as string);
  }
}

self.addEventListener('install', (e) => {
  e.waitUntil(Promise.all([precache(), refreshInstalledPacks()]));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      const name = await SHELL;
      for (const k of await caches.keys()) if (k.startsWith('panna-shell-') && k !== name) await caches.delete(k);
      // engine GC: drop files the current manifest no longer references
      const live = urlHashes(manifest);
      const engines = await caches.open(ENGINE_CACHE);
      for (const req of await engines.keys()) if (!live.has(new URL(req.url).pathname)) await engines.delete(req);
      await self.clients.claim();
    })(),
  );
});

async function fromShell(req: Request | string) {
  const cache = await caches.open(await SHELL);
  return cache.match(req, { ignoreSearch: true });
}

async function engineFile(req: Request) {
  const path = new URL(req.url).pathname;
  const engines = await caches.open(ENGINE_CACHE);
  const hit = await engines.match(path);
  if (hit) return hit;
  const sha = urlHashes(manifest).get(path);
  if (!sha) return fetch(req);
  await cacheEngineUrl(path, sha);
  return (await engines.match(path)) ?? fetch(req);
}

async function shareTarget(req: Request) {
  const form = await req.formData();
  const cache = await caches.open(SHARE_CACHE);
  for (const v of form.getAll('files'))
    if (v instanceof File)
      await cache.put(
        `/shared/${crypto.randomUUID()}`,
        new Response(v, { headers: { 'content-type': v.type || 'application/octet-stream', 'x-name': encodeURIComponent(v.name) } }),
      );
  return Response.redirect('/workspace?shared=1', 303);
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.method === 'POST' && url.pathname === '/share-target') return e.respondWith(shareTarget(req));
  if (req.method !== 'GET') return;
  if (url.pathname === '/engines/manifest.json')
    return e.respondWith(
      fetch(req, { cache: 'no-cache' }).catch(
        () => new Response(JSON.stringify(manifest), { headers: { 'content-type': 'application/json' } }),
      ),
    );
  if (url.pathname.startsWith('/engines/')) return e.respondWith(engineFile(req));
  if (req.mode === 'navigate') return e.respondWith((async () => (await fromShell('/index.html')) ?? fetch(req))().catch(() => fetch(req)));
  if (revOf.has(url.pathname)) e.respondWith((async () => (await fromShell(url.pathname)) ?? fetch(req))());
});

/** Page-driven pack installs: the page asks, the worker downloads with byte progress. */
self.addEventListener('message', (e) => {
  const data = e.data as { type?: string; url?: string } | undefined;
  if (data?.type === 'skip-waiting') return void self.skipWaiting();
  if (data?.type !== 'cache-engine' || !data.url) return;
  const port = e.ports[0];
  if (!port) return;
  const sha = urlHashes(manifest).get(data.url);
  if (!sha) return port.postMessage({ error: `unknown engine file ${data.url}` });
  const ctl = new AbortController();
  port.onmessage = (m) => m.data === 'abort' && ctl.abort();
  e.waitUntil(
    cacheEngineUrl(data.url, sha, (bytes) => port.postMessage({ bytes }), ctl.signal).then(
      () => port.postMessage({ done: true }),
      (err: Error) => port.postMessage({ error: err.message }),
    ),
  );
});
