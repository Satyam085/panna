import { useState } from 'react';
import { Dialog } from '../components/Dialog.tsx';
import { toast } from '../components/Toast.tsx';
import { Input, PlunkButton } from '../components/ui.tsx';
import { storable } from '../workflows/run.ts';
import { db } from '../workspace/db.ts';
import { toolById } from './registry.ts';

/** Save the tool + options just used as a one-step workflow (extend it on the workflows page). Passwords and per-file picks stay behind. */
export function SaveWorkflow({ toolId, options, onClose }: { toolId: string; options: unknown; onClose(): void }) {
  const [name, setName] = useState(toolById(toolId)?.name ?? toolId);
  const save = async () => {
    await (await db).put('workflows', {
      id: crypto.randomUUID(),
      name: name.trim() || toolId,
      steps: [{ toolId, options: storable(options) }],
      naming: '{name}_{tool}',
      createdAt: Date.now(),
    });
    toast.ok('workflow saved', 'find it under workflows');
    onClose();
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title="save as workflow"
      actions={
        <>
          <PlunkButton kind="flat" onClick={onClose}>
            cancel
          </PlunkButton>
          <PlunkButton color="cat" onClick={save}>
            save
          </PlunkButton>
        </>
      }
    >
      <Input label="workflow name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
    </Dialog>
  );
}
