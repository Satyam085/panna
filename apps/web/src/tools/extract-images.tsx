import { baseName, makeRef } from '@panna/tool-sdk';
import { toast } from '../components/Toast.tsx';
import { defineTool, PDF } from './kit.tsx';

export default defineTool<Record<string, never>>('extract-images', {
  engines: ['core'],
  accepts: PDF,
  multiInput: false,
  defaultOptions: {},
  OptionsPanel: () => (
    <p className="np-body">jpegs come out byte-for-byte as they were embedded. other images are saved as lossless png. you get one zip.</p>
  ),
  async run([f], _o, ctx) {
    if (!f) return [];
    const core = await ctx.engines.get('core');
    const out = await core.extractImages(f.id, baseName(f.name), ctx.progress);
    if (out.skipped)
      toast.show({
        kind: 'warning',
        title: `${out.skipped} image(s) skipped`,
        body: 'fax/jbig2 scans can’t be exported losslessly — use pdf to images for those',
      });
    return [makeRef(out, `${baseName(f.name)}-images.zip`, 'application/zip', f.id)];
  },
});
