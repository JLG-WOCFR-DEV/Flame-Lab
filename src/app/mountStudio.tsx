import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AppShell } from './AppShell.tsx';
import './styles.css';
import { installBuildIdentity } from '../diagnostics/buildIdentity.ts';

installBuildIdentity();

export function mountStudio() {
  const container = document.getElementById('root');
  if (!container) throw new Error('Point de montage du studio absent.');
  const root = createRoot(container);
  root.render(<StrictMode><AppShell /></StrictMode>);
  if (import.meta.hot) import.meta.hot.dispose(() => root.unmount());
}
