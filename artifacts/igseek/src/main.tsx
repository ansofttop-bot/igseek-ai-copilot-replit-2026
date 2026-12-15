import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { applyAccent, syncSystemChromeForTheme } from './lib/theme';
import { applyAppRuntime } from './lib/app-runtime';
import { MotionConfig } from 'motion/react';
import './index.css';
import './liquid-enhancements.css';
import './igseek-presentation.css';
import './premium-layout.css';
import './fx.css';
import './redesign-2026.css';
import './styles/tokens-polish.css';
import './styles/pages.css';
import './styles/workspace.css';

// Use the same host and safe areas on the landing, sign-in and workspace routes.
applyAppRuntime();
applyAccent();
const syncChrome = () => syncSystemChromeForTheme(document.documentElement.classList.contains("dark") ? "dark" : "light");
window.addEventListener("pageshow", syncChrome);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") syncChrome();
});

createRoot(document.getElementById('root')!).render(
  <div className="igseek-visual-shell">
    <div className="igseek-app-layer">
      <MotionConfig reducedMotion="user">
        <App />
      </MotionConfig>
    </div>
  </div>,
);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`);
  });
}
