// Service worker registration, the "new version ready" flow (Rule 8), the daily manifest
// check (Rule 3), the install prompt, and the auto full-offline install (Rule 7).

import { formatBytes } from '@panna/tool-sdk';
import { create } from 'zustand';
import { toast } from './components/Toast.tsx';
import { installAll, isStandalone, refreshStatus, totalBytes, useInstall } from './engines/install.ts';
import { manifest } from './engines/manifest.ts';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export const usePwa = create<{
  reg?: ServiceWorkerRegistration;
  updateReady: boolean;
  installPrompt?: BeforeInstallPromptEvent;
  standalone: boolean;
}>(() => ({ updateReady: false, standalone: false }));

let reloading = false;
const DAY = 24 * 3600 * 1000;

export async function registerSW() {
  usePwa.setState({ standalone: isStandalone() });
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    usePwa.setState({ installPrompt: e as BeforeInstallPromptEvent });
  });
  window.addEventListener('appinstalled', () => {
    usePwa.setState({ installPrompt: undefined });
    startFullInstall();
  });
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) {
    refreshStatus();
    return;
  }
  const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  usePwa.setState({ reg });
  const waiting = () => navigator.serviceWorker.controller && usePwa.setState({ updateReady: true });
  if (reg.waiting) waiting();
  reg.addEventListener('updatefound', () => {
    const w = reg.installing;
    w?.addEventListener('statechange', () => w.state === 'installed' && waiting());
  });
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading) location.reload();
    else refreshStatus();
  });
  await navigator.serviceWorker.ready;
  await refreshStatus();
  checkForUpdates(reg);
  setInterval(() => checkForUpdates(reg), DAY);
  if (isStandalone() && !useInstall.getState().ready) startFullInstall();
}

/** Rule 3: one small no-cache manifest request, at most once a day. */
async function checkForUpdates(reg: ServiceWorkerRegistration) {
  const last = Number(localStorage.getItem('panna:checked') || 0);
  if (Date.now() - last < DAY || !navigator.onLine) return;
  try {
    const live = await (await fetch('/engines/manifest.json', { cache: 'no-cache' })).json();
    localStorage.setItem('panna:checked', String(Date.now()));
    if (live.build !== manifest.build) toast.show({ kind: 'info', title: 'engine update found', body: 'downloading in the background' });
    await reg.update();
  } catch {
    // offline or blocked: try again next launch
  }
}

/** Activate the waiting service worker, then reload into the new version. */
export function applyUpdate() {
  const w = usePwa.getState().reg?.waiting;
  if (!w) return location.reload();
  reloading = true;
  w.postMessage({ type: 'skip-waiting' });
}

/** Rule 7: installed app = every pack on the device. Checks free space first. */
export async function startFullInstall() {
  const st = useInstall.getState();
  if (st.running) return;
  const est = await navigator.storage?.estimate?.();
  const need = Object.values(st.packs).reduce((n, p) => n + (p.total - p.done), 0);
  if (est?.quota && est.quota - (est.usage ?? 0) < need * 1.1) {
    toast.show({
      kind: 'warning',
      title: 'not enough space to go fully offline',
      body: `panna needs ${formatBytes(need)} free. free up some space and reopen it.`,
      sticky: true,
    });
    return;
  }
  navigator.storage?.persist?.();
  try {
    await installAll();
  } catch (e) {
    if ((e as Error).name === 'AbortError') return; // paused on purpose
    console.warn('offline install stopped:', e);
    if (!navigator.onLine)
      toast.show({ kind: 'warning', title: 'offline install paused', body: 'it picks up where it left off when you reconnect.' });
    else
      toast.show({
        kind: 'error',
        title: 'offline install stopped',
        body: `${(e as Error).message}. press it again to retry: what's done is kept.`,
      });
  }
}

export const offlineSize = () => formatBytes(totalBytes());

// Resume an interrupted install when the network comes back.
window.addEventListener('online', () => {
  const s = useInstall.getState();
  if (usePwa.getState().standalone && s.checked && !s.ready && !s.running && !s.paused) startFullInstall();
});
