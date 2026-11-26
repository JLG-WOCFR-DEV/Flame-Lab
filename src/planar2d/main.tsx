import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Planar2DApp } from './Planar2DApp';
// C60: legacy CSS layers, scoped to this page: DialKit → chrome → host overrides.
import 'dialkit/styles.css';
import './styles.css';
import './styles/dialkit-host.css';

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error("Le conteneur React '#root' est introuvable.");

createRoot(rootElement).render(
  <StrictMode>
    <Planar2DApp />
  </StrictMode>,
);
