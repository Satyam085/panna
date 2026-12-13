import { describe, expect, it } from 'vitest';
import { PRESETS } from '../../apps/web/src/workflows/presets.ts';
import { checkSteps, jobsFor, nameOutputs, pool, storable } from '../../apps/web/src/workflows/run.ts';
import type { Workflow } from '../../apps/web/src/workspace/db.ts';
import type { FileRef } from '../../packages/tool-sdk/src/index.ts';

const ref = (name: string): FileRef => ({ id: name, name, type: 'application/pdf', size: 1, createdAt: 0 });
const chainable = (id: string) => !['merge', 'split', 'pdf-to-img'].includes(id);
const steps = (...ids: string[]) => ids.map((toolId) => ({ toolId, options: {} }));
const safely = PRESETS.find((p) => p.id === 'preset-send-safely') as Workflow;

describe('workflows', () => {
  it('accepts the presets', () => {
    for (const p of PRESETS) expect(checkSteps(p.steps, chainable)).toBeNull();
  });
  it('keeps merge first, split and protect last', () => {
    expect(checkSteps(steps('merge', 'compress', 'split'), chainable)).toBeNull();
    expect(checkSteps(steps('compress', 'merge'), chainable)).toMatch(/first/);
    expect(checkSteps(steps('split', 'compress'), chainable)).toMatch(/last/);
    expect(checkSteps(steps('protect', 'compress'), chainable)).toMatch(/last/);
    expect(checkSteps(steps('pdf-to-img'), chainable)).toMatch(/can’t/);
    expect(checkSteps([], chainable)).toBe('add a step');
    expect(checkSteps([{ toolId: 'ocr', options: { output: 'text' } }, ...steps('compress')], chainable)).toMatch(/text file/);
  });
  it('never stores passwords or one file’s picks', () => {
    expect(storable({ password: 'x', confirm: 'x', owner: 'y', selected: [1], print: true, level: 'strong' })).toEqual({
      print: true,
      level: 'strong',
    });
  });
  it('makes one job per file, or one for a merge', () => {
    const files = [ref('a.pdf'), ref('b.pdf')];
    expect(jobsFor({ ...safely, steps: steps('compress') }, files).map((j) => j.name)).toEqual(['a', 'b']);
    expect(jobsFor({ ...safely, steps: steps('merge', 'compress') }, files).map((j) => j.inputs.length)).toEqual([2]);
  });
  it('names outputs from the template', () => {
    const flow = { ...safely, naming: '{name}_{tool}' };
    expect(nameOutputs(flow, { name: 'bill' }, [ref('x_protected.pdf')]).map((f) => f.name)).toEqual(['bill_protect.pdf']);
    expect(nameOutputs(flow, { name: 'bill' }, [ref('1.pdf'), ref('2.pdf')]).map((f) => f.name)).toEqual([
      'bill_protect_1.pdf',
      'bill_protect_2.pdf',
    ]);
    expect(nameOutputs({ ...flow, naming: 'a/b:{name}' }, { name: 'c' }, [ref('t.txt')])[0]?.name).toBe('a_b_c.txt');
  });
  it('runs at most n at a time and finishes everything', async () => {
    let live = 0;
    let peak = 0;
    const done: number[] = [];
    await pool([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
      peak = Math.max(peak, ++live);
      await new Promise((r) => setTimeout(r, 5 * (n % 3)));
      live--;
      done.push(n);
    });
    expect(peak).toBe(3);
    expect(done.sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });
});
