import './design/neopop.css';
import './design/tokens.css';
import './design/app.css';
import { createRouter, RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ErrorView } from './components/ErrorView.tsx';
import { routeTree } from './routeTree.gen.ts';

// theme before first paint (dark is the default)
const theme = localStorage.getItem('panna:theme');
if (theme === 'light') {
  document.documentElement.dataset.npTheme = 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#ffffff');
}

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
