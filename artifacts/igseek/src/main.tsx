import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { Toaster } from './components/ui/sonner';
import { applyAccent, syncSystemChromeForTheme } from './lib/theme';
import { applyAppRuntime } from './lib/app-runtime';
import { MotionConfig } from 'motion/react';
import './index.css';
import './igseek-presentation.css';
import './premium-layout.css';
import './styles/tokens-polish.css';
import './styles/pages.css';
import './styles/workspace.css';
// The semantic palette is shared by the root and Radix portals.
import './styles/linear-system.css';
import './styles/linear-chat.css';
import './styles/linear-studio.css';
import './styles/linear-settings.css';
import './styles/overlays.css';
import './styles/linear-landing.css';
import './styles/motion-system.css';
import './styles/motion-welcome.css';
import './styles/motion-navigation.css';
import './styles/motion-assistant.css';
import './styles/motion-chat.css';
import './styles/motion-tools.css';
import './styles/motion-settings.css';
import './styles/legacy-chat-dialogue.css';
import './styles/navigation-clarity.css';
import './styles/menus.css';
import './styles/tool-windows.css';
import './styles/liquid-glass-controls.css';
import './styles/figma-font.css';
import './styles/new-chat.css';
import './styles/workspace-sidebar.css';
import './styles/workspace-plugins.css';
import './styles/signature-tools.css';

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
  <MotionConfig reducedMotion="user">
    <div className="igseek-visual-shell">
      <div className="igseek-app-layer">
        <App />
      </div>
    </div>
    <Toaster />
  </MotionConfig>,
);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {
      // Foreground features still work. Retry registration when enabling push.
    });
  });
}
