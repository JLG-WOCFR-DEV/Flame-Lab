import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { installConsoleDiagnostics } from './diagnostics/consoleDiagnostics';
import { installBuildIdentity } from './diagnostics/buildIdentity';
// CSS layers: vendor DialKit → app chrome → host overrides. See docs/DIALKIT_HOST.md.
import 'dialkit/styles.css';
import './styles.css';
import './styles/dialkit-host.css';

installBuildIdentity();
installConsoleDiagnostics();

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Le conteneur React '#root' est introuvable.");
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
