import type { FileRef } from '@panna/tool-sdk';
import { createRootRoute, Outlet, useRouterState } from '@tanstack/react-router';
import { useEffect } from 'react';
import { CommandPalette } from '../components/CommandPalette.tsx';
import { Header, InstallCard, Tray, UpdateBanner } from '../components/Shell.tsx';
import { Toasts } from '../components/Toast.tsx';
import { EmptyState, PlunkLink } from '../components/ui.tsx';
import { registerSW } from '../pwa.ts';
import { installIntake } from '../workspace/intake.ts';
import { fileById, loadWorkspace } from '../workspace/store.ts';

function Root() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  useEffect(() => {
    loadWorkspace();
    registerSW();
    return installIntake((ids) => {
      const refs = ids.map(fileById).filter((f): f is FileRef => !!f);
      window.dispatchEvent(new CustomEvent('panna:added', { detail: refs }));
    });
  }, []);
  // move focus to the new page's heading on navigation (screen readers announce it)
  useEffect(() => {
    document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true });
  }, [path]);
  const browsing = path === '/' || path === '/workspace' || path === '/workflows';
  return (
    <>
      <a className="pn-skip" href="#main">
        skip to content
      </a>
      <Header />
      <UpdateBanner />
      <main id="main" className="pn-main" data-tray={browsing || undefined}>
        <Outlet />
      </main>
      {browsing && <Tray />}
      <InstallCard />
      <CommandPalette />
      <Toasts />
      <div className="pn-dropveil" aria-hidden="true">
        <p className="np-display">drop to add</p>
      </div>
    </>
  );
}

export const Route = createRootRoute({
  component: Root,
  notFoundComponent: () => (
    <EmptyState
      eyebrow="404"
      title="nothing here"
      body="that page doesn’t exist. the tools are all on the home screen."
      action={
        <PlunkLink to="/" arrow>
          all tools
        </PlunkLink>
      }
    />
  ),
});
