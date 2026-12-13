import './design/neopop.css';
import './design/tokens.css';
import './design/app.css';
import { createRouter, RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ErrorView } from './components/ErrorView.tsx';
import { routeTree } from './routeTree.gen.ts';

// iOS Safari zooms the page into any focused field under 16px and stays zoomed: maximum-scale=1
// stops that, and iOS still allows pinch-zoom (it ignores the cap for gestures). Android never
// auto-zooms but would obey the cap and block pinch-zoom, so iOS only: -webkit-touch-callout
// exists only in iOS WebKit, which every iOS browser runs on.
const viewport = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
if (viewport && CSS.supports('-webkit-touch-callout', 'none')) viewport.content += ', maximum-scale=1';

const router = createRouter({ routeTree, defaultPreload: 'intent', scrollRestoration: true, defaultErrorComponent: ErrorView });
declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}

createRoot(document.getElementById('app') as HTMLElement).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
