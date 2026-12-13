import { useState } from 'react';
import { pickFiles } from '../workspace/intake.ts';
import { ACCEPT_ANY } from '../workspace/store.ts';
import { Icon, PlunkButton } from './ui.tsx';

/** Drop target + picker. Files go to `onFiles` (the caller adds them to the workspace). */
export function Dropzone({
  onFiles,
  accept = ACCEPT_ANY,
  title = 'drop pdfs here',
  hint = 'or paste them, or pick from your device. nothing is uploaded.',
}: {
  onFiles(files: File[]): void;
  accept?: string;
  title?: string;
  hint?: string;
}) {
  const [over, setOver] = useState(false);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: drop target only; the button inside is the keyboard/touch path
    <div
      className="pn-drop"
      data-over={over}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault(); // tells the window-level handler we took it
        setOver(false);
        onFiles([...e.dataTransfer.files]);
      }}
    >
      <p className="np-eyebrow">{title}</p>
      <p className="np-body" style={{ maxWidth: '40ch' }}>
        {hint}
      </p>
      <PlunkButton
        icon={<Icon name="upload" size={16} />}
        onClick={async () => {
          const files = await pickFiles(accept);
          if (files.length) onFiles(files);
        }}
      >
        pick files
      </PlunkButton>
    </div>
  );
}
