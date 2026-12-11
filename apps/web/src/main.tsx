// First: configures zod before any shared schema is used.
import './lib/zod-config';
import { AnimateUIProvider } from '@animate-ui/react/provider';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { initTheme } from './lib/theme';
import './index.css';

// Animate UI's springs and fades run a quarter quicker than its defaults (TR-036); the CSS
// durations in index.css match.
const ANIMATION_TEMPO = 0.75;

initTheme();
const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <AnimateUIProvider tempo={ANIMATION_TEMPO}>
        <App />
      </AnimateUIProvider>
    </StrictMode>,
  );
}
