import type { ErrorComponentProps } from '@tanstack/react-router';
import { EmptyState, PlunkButton } from './ui.tsx';

/** Route-level crash screen. Errors stay on the device: nothing is reported anywhere. */
export function ErrorView({ error, reset }: ErrorComponentProps) {
  return (
    <EmptyState
      eyebrow="something broke"
      title="that didn’t work"
      body={
        <>
          {(error as Error)?.message || String(error)}
          <br />
          your files are safe in the workspace.
        </>
      }
      action={
        <div className="pn-row">
          <PlunkButton onClick={reset}>try again</PlunkButton>
          <PlunkButton kind="flat" onClick={() => location.reload()}>
            reload panna
          </PlunkButton>
        </div>
      }
    />
  );
}
