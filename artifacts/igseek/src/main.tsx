import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { MotionConfig } from 'motion/react';
import './index.css';
import './liquid-enhancements.css';
import './igseek-presentation.css';
import './premium-layout.css';
import './fx.css';
import './redesign-2026.css';
import './styles/tokens-polish.css';
import { ImmersiveFx } from './components/fx/ImmersiveFx';
import { InterfaceShaderBackdrop } from './components/visuals/InterfaceShaderBackdrop';

createRoot(document.getElementById('root')!).render(
  <div className="igseek-visual-shell">
    <InterfaceShaderBackdrop />
    <div className="igseek-app-layer">
      <MotionConfig reducedMotion="user">
        <ImmersiveFx />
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
