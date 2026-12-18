import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {MotionConfig} from 'motion/react';
import App from './App.tsx';
import './fonts/murecho.css';
import './index.css';
import { IS_DEMO } from './mode';
import { DemoStrip } from './demo/DemoStrip';
import { setupPwa } from './pwa';
import { startCloudSync } from './cloud/sync';

document.documentElement.dataset.mode = IS_DEMO ? 'demo' : 'app';
setupPwa();

// A signed-in account's cloud copy is brought onto the device before the app reads it.
startCloudSync().finally(() => createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      {IS_DEMO && <DemoStrip />}
      <App />
    </MotionConfig>
  </StrictMode>,
));
