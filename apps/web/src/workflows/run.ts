// Workflows: a saved chain of tools. Each file goes through every step on its own lane; a merge
// first step turns the whole batch into one job, a split last step can make several outputs.
import { applyTemplate, baseName, type EngineRegistry, type FileRef, safeFileName, type Tool } from '@panna/tool-sdk';
import type { Workflow, WorkflowStep } from '../workspace/db.ts';

/** Tools the step picker offers: their options make sense without a particular file. */
export const STEP_TOOLS = [
  'ocr',
  'compress',
  'scrub',
  'protect',
  'unlock',
  'repair',
  'rotate',
  'watermark',
  'page-numbers',
  'nup',
  'remove-blank',
  'merge',
  'split',
];

/** Typed in when the workflow runs, never stored. */
export const SECRET_KEYS = ['password', 'confirm', 'owner'];
/** Picks that only fit the file they were made on. */
const PER_FILE_KEYS = ['selected', 'pages', 'values', 'ranges', 'imageId', 'seen', 'past', 'future', 'active', 'page', 'preview'];

/** Options as a workflow keeps them. */
export function storable(options: unknown): unknown {
  if (!options || typeof options !== 'object') return options;
  const o = { ...(options as Record<string, unknown>) };
  for (const k of [...SECRET_KEYS, ...PER_FILE_KEYS]) delete o[k];
  return structuredClone(o);
}

export const askPassword = (toolId: string) => toolId === 'protect' || toolId === 'unlock';

/** Why these steps can't run in this order, or null. `chainable` answers for each step's tool. */
export function checkSteps(steps: WorkflowStep[], chainable: (toolId: string) => boolean): string | null {
  if (!steps.length) return 'add a step';
  for (const [i, s] of steps.entries()) {
    const o = (s.options ?? {}) as Record<string, unknown>;
    const last = i === steps.length - 1;
    if (s.toolId === 'merge') {
      if (i !== 0) return 'merge has to be the first step';
    } else if (s.toolId === 'split') {
      if (!last) return 'split has to be the last step';
      if (o.mode === 'extract') return 'split by picked pages needs one particular file: use ranges or every n pages';
    } else if (!chainable(s.toolId)) return `${s.toolId} can’t be a workflow step`;
    if (s.toolId === 'ocr' && o.output === 'text' && !last) return 'ocr makes a text file here, so it has to be the last step';
    if (s.toolId === 'protect' && !last) return 'protect has to be the last step: the steps after it couldn’t open the locked file';
  }
  return null;
}

export type Status =
  | { kind: 'queued' }
  | { kind: 'running'; step: number; p: number | null }
  | { kind: 'done'; outputs: FileRef[] }
  | { kind: 'failed'; step: number; error: string };

export interface Job {
  key: string;
  /** what {name} becomes */
  name: string;
  inputs: FileRef[];
  status: Status;
}

export function jobsFor(flow: Workflow, files: FileRef[]): Job[] {
  const queued = { kind: 'queued' } as const;
  if (flow.steps[0]?.toolId === 'merge') return [{ key: 'merged', name: 'merged', inputs: files, status: queued }];
  return files.map((f) => ({ key: f.id, name: baseName(f.name), inputs: [f], status: queued }));
}

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Final names from the workflow's template: {name}, {tool}, {workflow}, {date}, {n}. */
export function nameOutputs(flow: Workflow, job: Pick<Job, 'name'>, outputs: FileRef[]): FileRef[] {
  const template = flow.naming.trim() || '{name}_{tool}';
  const several = outputs.length > 1;
  return outputs.map((f, i) => {
    const ext = /\.[a-z0-9]+$/i.exec(f.name)?.[0] ?? '';
    const vars = { name: job.name, tool: flow.steps.at(-1)?.toolId ?? '', workflow: flow.name, date: today(), n: i + 1 };
    let stem = applyTemplate(template, vars);
    if (several && !template.includes('{n}')) stem += `_${i + 1}`;
    return { ...f, name: safeFileName(stem + ext) };
  });
}

export interface RunJob {
  flow: Workflow;
  /** loaded tools, one per step */
  tools: Tool<unknown>[];
  /** per step index: password fields typed for this run */
  secrets: Record<number, Record<string, string>>;
  engines: EngineRegistry;
  signal: AbortSignal;
  onStatus(s: Status): void;
  /** deletes a file made between steps */
  drop(id: string): Promise<unknown>;
}

/** Run one job through every step. Resolves with its final outputs (not yet renamed or saved). */
export async function runJob(job: Job, r: RunJob): Promise<FileRef[]> {
  const original = new Set(job.inputs.map((f) => f.id));
  let refs = job.inputs;
  const made: string[] = [];
  try {
    for (const [i, step] of r.flow.steps.entries()) {
      const tool = r.tools[i] as Tool<unknown>;
      const opts = { ...(tool.defaultOptions as object), ...(step.options as object), ...r.secrets[i] };
      const total = refs.length;
      const next: FileRef[] = [];
      const runOne = async (input: FileRef[], k: number) =>
        tool.run(input, opts, {
          engines: r.engines,
          signal: r.signal,
          progress: (p) => r.onStatus({ kind: 'running', step: i, p: (k + Math.max(0, Math.min(1, p))) / total }),
        });
      r.onStatus({ kind: 'running', step: i, p: null });
      if (tool.multiInput) next.push(...(await runOne(refs, 0)));
      else for (const [k, f] of refs.entries()) next.push(...(await runOne([f], k)));
      if (r.signal.aborted) throw new DOMException('cancelled', 'AbortError');
      const kept = new Set(next.map((f) => f.id));
      for (const f of refs) if (!original.has(f.id) && !kept.has(f.id)) await r.drop(f.id);
      refs = next;
      made.push(...next.map((f) => f.id));
    }
    return refs;
  } catch (e) {
    for (const id of made) if (!original.has(id)) await r.drop(id).catch(() => {});
    throw e;
  }
}

/** Run jobs `lanes` at a time; `one` never throws (it records failures itself). */
export async function pool<T>(items: T[], lanes: number, one: (item: T) => Promise<void>) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(lanes, items.length) }, async () => {
      while (next < items.length) await one(items[next++] as T);
    }),
  );
}
