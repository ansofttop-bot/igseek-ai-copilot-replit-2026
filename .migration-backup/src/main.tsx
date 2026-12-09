import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { MotionConfig } from 'motion/react';
import './index.css';
import './liquid-enhancements.css';
import './igseek-presentation.css';

createRoot(document.getElementById('root')!).render(
  <div className="igseek-visual-shell">
    <div className="igseek-app-layer">
      <MotionConfig reducedMotion="user">
        <App />
      </MotionConfig>
    </div>
  </div>,
);
