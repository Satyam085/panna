// IndexedDB: workspace metadata, saved signatures, workflows, small settings.
// File bytes never go here — they live in OPFS.
import type { FileRef } from '@panna/tool-sdk';
import { type DBSchema, openDB } from 'idb';

export interface Signature {
  id?: number;
  /** trimmed, transparent */
  png: Blob;
  w: number;
  h: number;
  createdAt: number;
}

export interface WorkflowStep {
  toolId: string;
  options: unknown;
}
export interface Workflow {
  id: string;
  name: string;
  steps: WorkflowStep[];
  naming: string;
  createdAt: number;
}

interface PannaDB extends DBSchema {
  files: { key: string; value: FileRef; indexes: { createdAt: number } };
  kv: { key: string; value: unknown };
  signatures: { key: number; value: Signature };
  workflows: { key: string; value: Workflow };
}

export const db = openDB<PannaDB>('panna', 1, {
  upgrade(d) {
    d.createObjectStore('files', { keyPath: 'id' }).createIndex('createdAt', 'createdAt');
    d.createObjectStore('kv');
    d.createObjectStore('signatures', { keyPath: 'id', autoIncrement: true });
    d.createObjectStore('workflows', { keyPath: 'id' });
  },
});

export const kv = {
  get: async <T>(k: string) => (await (await db).get('kv', k)) as T | undefined,
  set: async (k: string, v: unknown) => void (await (await db).put('kv', v, k)),
};
