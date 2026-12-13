// The persistent workspace: drop files once, use any tool on them.
// Bytes in OPFS (files/<id>), metadata in IndexedDB, list mirrored in a zustand store.
import { type FileRef, formatBytes, opfsDir } from '@panna/tool-sdk';
import { create } from 'zustand';
import { toast } from '../components/Toast.tsx';
import { engines } from '../engines/registry.ts';
import { db } from './db.ts';
import { dropThumbs } from './thumbs.ts';

interface WorkspaceState {
  files: FileRef[];
  loaded: boolean;
  usage: number;
  quota: number;
  persisted: boolean | null;
}

export const useWorkspace = create<WorkspaceState>(() => ({
  files: [],
  loaded: false,
  usage: 0,
  quota: 0,
  persisted: null,
}));

export const ACCEPT_ANY = 'application/pdf,.pdf,image/*,.heic,.heif,text/html,.html,.htm';
const usable = (f: File) => /pdf|image\/|text\/html/.test(f.type) || /\.(pdf|png|jpe?g|webp|gif|bmp|avif|heic|heif|html?)$/i.test(f.name);

const sortNewest = (a: FileRef, b: FileRef) => b.createdAt - a.createdAt;

export async function refreshUsage() {
  const est = await navigator.storage?.estimate?.();
  const persisted = (await navigator.storage?.persisted?.()) ?? null;
  useWorkspace.setState({ usage: est?.usage ?? 0, quota: est?.quota ?? 0, persisted });
}

/** Ask the browser not to evict our storage. Granted silently by Chromium for engaged/installed apps. */
export async function requestPersist() {
  const ok = (await navigator.storage?.persist?.()) ?? false;
  useWorkspace.setState({ persisted: ok });
  return ok;
}

export async function loadWorkspace() {
  const d = await db;
  const refs = await d.getAll('files');
  // Drop records whose bytes are gone (e.g. Safari evicted OPFS) and bytes nobody references
  // (outputs of a job that was cancelled mid-write).
  const dir = await opfsDir('files');
  const onDisk = new Set<string>();
  for await (const name of (dir as unknown as { keys(): AsyncIterable<string> }).keys()) onDisk.add(name);
  const live = refs.filter((r) => onDisk.has(r.id));
  for (const r of refs) if (!onDisk.has(r.id)) await d.delete('files', r.id);
  const known = new Set(refs.map((r) => r.id));
  for (const name of onDisk) if (!known.has(name)) await dir.removeEntry(name).catch(() => {});
  useWorkspace.setState({ files: live.sort(sortNewest), loaded: true });
  refreshUsage();
}

/** Intake: copy dropped/picked/pasted/shared files into OPFS and register them. */
export async function addFiles(list: File[]): Promise<FileRef[]> {
  const ok = list.filter(usable);
  if (ok.length < list.length) toast.show({ kind: 'warning', title: `skipped ${list.length - ok.length} file(s) panna can't use` });
  if (!ok.length) return [];
  if (useWorkspace.getState().persisted !== true) requestPersist();
  const core = await engines.get('core');
  const d = await db;
  const added: FileRef[] = [];
  for (const file of ok) {
    const id = crypto.randomUUID();
    try {
      const r = (await core.importFile(file, id)) as {
        size: number;
        pageCount?: number;
        encrypted?: boolean;
        damaged?: boolean;
      };
      const ref: FileRef = {
        id,
        name: file.name || `pasted-${new Date().toISOString().slice(0, 19)}.${file.type.split('/')[1] ?? 'bin'}`,
        size: r.size,
        type: file.type || (/\.pdf$/i.test(file.name) ? 'application/pdf' : 'application/octet-stream'),
        createdAt: Date.now(),
        ...(r.pageCount ? { pageCount: r.pageCount } : {}),
        ...(r.encrypted ? { encrypted: true } : {}),
        ...(r.damaged ? { damaged: true } : {}),
      };
      await d.put('files', ref);
      added.push(ref);
    } catch (e) {
      toast.error(`couldn't add ${file.name}`, String((e as Error).message ?? e));
    }
  }
  useWorkspace.setState((s) => ({ files: [...added, ...s.files].sort(sortNewest) }));
  refreshUsage();
  if (added.length) {
    const bytes = added.reduce((n, f) => n + f.size, 0);
    toast.ok(`added ${added.length} file${added.length > 1 ? 's' : ''}`, formatBytes(bytes));
  }
  return added;
}

/** Register tool outputs (already written to OPFS by an engine). */
export async function addOutputs(refs: FileRef[]) {
  const d = await db;
  for (const r of refs) await d.put('files', r);
  useWorkspace.setState((s) => ({ files: [...refs, ...s.files].sort(sortNewest) }));
  refreshUsage();
}

export async function removeFiles(ids: string[]) {
  const d = await db;
  const files = await opfsDir('files');
  const thumbs = await opfsDir('thumbs');
  const core = await engines.get('core');
  for (const id of ids) {
    await d.delete('files', id);
    await files.removeEntry(id).catch(() => {});
    await thumbs.removeEntry(id, { recursive: true }).catch(() => {});
    dropThumbs(id);
    core.forget(id);
  }
  useWorkspace.setState((s) => ({ files: s.files.filter((f) => !ids.includes(f.id)) }));
  refreshUsage();
}

export const clearWorkspace = () => removeFiles(useWorkspace.getState().files.map((f) => f.id));

export async function renameFile(id: string, name: string) {
  const d = await db;
  const ref = await d.get('files', id);
  if (!ref) return;
  const next = { ...ref, name };
  await d.put('files', next);
  useWorkspace.setState((s) => ({ files: s.files.map((f) => (f.id === id ? next : f)) }));
}

export const getFile = async (id: string) => (await (await opfsDir('files')).getFileHandle(id)).getFile();

export const fileById = (id: string) => useWorkspace.getState().files.find((f) => f.id === id);
