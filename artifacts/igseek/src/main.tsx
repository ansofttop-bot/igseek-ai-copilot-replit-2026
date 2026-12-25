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
import './styles/liquid-glass-composer.css';
import './styles/liquid-glass-controls.css';
import './styles/chat-composer-geometry.css';

// Use the same host and safe areas on the landing, sign-in and workspace routes.
applyAppRuntime();
applyAccent();
const syncChrome = () => syncSystemChromeForTheme(document.documentElement.classList.contains("dark") ? "dark" : "light");
window.addEventListener("pageshow", syncChrome);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") syncChrome();
});

// Run once per document. Route transitions and starting a new chat never replay this.
const launch = document.getElementById('ig-launch');
if (launch) {
  const root = document.getElementById('root')!;
  const ready = new MutationObserver(() => {
    if (!root.querySelector('main, [role="alert"]')) return;
    ready.disconnect();
    const remaining = Math.max(0, 1500 - (performance.now() - started));
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced || !launch.animate) return remove();
    const fade = launch.animate([{ opacity: 1 }, { opacity: 0 }], {
      delay: remaining,
      easing: 'cubic-bezier(.45,0,.2,1)',
      duration: 300,
      fill: 'forwards',
    });
    fade.onfinish = remove;
  });
  const intro = launch.querySelector('i')?.getAnimations?.()[0];
  const started = performance.now() - Number(intro?.currentTime ?? 0);
  const fallback = window.setTimeout(remove, 4000);
  function remove() {
    ready.disconnect();
    window.clearTimeout(fallback);
    window.removeEventListener('pointerdown', remove);
    window.removeEventListener('keydown', remove);
    launch?.remove();
  }
  ready.observe(root, { childList: true, subtree: true });
  window.addEventListener('pointerdown', remove, { passive: true });
  window.addEventListener('keydown', remove);
}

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
    void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {
      // Foreground features still work. Retry registration when enabling push.
    });
  });
}
