import { describe, expect, it } from 'vitest';
import { scriptRuns } from '../../packages/engine-core/src/ops/fonts.ts';

const flat = (t: string) => scriptRuns(t).map((r) => `${r.script}:${r.text}`);

describe('scriptRuns', () => {
  it('keeps latin in one run', () => expect(flat('Invoice 4471')).toEqual(['latin:Invoice 4471']));
  it('splits gujarati words from latin spaces and digits', () =>
    expect(flat('કુલ ₹12,480')).toEqual(['guj:કુલ', 'latin: ', 'deva:₹', 'latin:12,480']));
  it('keeps the danda and joiners with the indic run', () => expect(flat('नमस्ते।')).toEqual(['deva:नमस्ते।']));
  it('lets ₹ follow gujarati', () => expect(flat('રૂ₹')).toEqual(['guj:રૂ₹']));
});
