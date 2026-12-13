// Save outputs: the File System Access save dialog where it exists, else a Blob URL link.
import { type FileRef, safeFileName } from '@panna/tool-sdk';
import { getFile } from './store.ts';

type SavePicker = (o: {
  suggestedName: string;
  types?: { description: string; accept: Record<string, string[]> }[];
}) => Promise<FileSystemFileHandle>;

async function save(blob: Blob, name: string) {
  const picker = (window as { showSaveFilePicker?: SavePicker }).showSaveFilePicker;
  if (picker) {
    try {
      const ext = name.match(/\.[^.]+$/)?.[0] ?? '';
      const handle = await picker({
        suggestedName: name,
        ...(ext
          ? { types: [{ description: ext.slice(1).toUpperCase(), accept: { [blob.type || 'application/octet-stream']: [ext] } }] }
          : {}),
      });
      const w = await handle.createWritable();
      await blob.stream().pipeTo(w);
      return;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return; // user closed the dialog
    }
  }
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function downloadRef(ref: FileRef) {
  const file = await getFile(ref.id);
  await save(new Blob([file], { type: ref.type }), safeFileName(ref.name));
}
