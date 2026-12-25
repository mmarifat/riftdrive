import '@fontsource-variable/mona-sans/wdth.css';
import { Capacitor } from '@capacitor/core';
import { createRoot } from 'react-dom/client';
import { launcher } from './launcher';
import { Model } from './model';
import { App } from './ui/App';
import { ModelContext } from './ui/context';
import { Fallback } from './ui/Fallback';
import './ui/styles.css';

// Head units are slow and share their processor with the Bluetooth music, so nothing on the screen moves all the time.
if (Capacitor.getPlatform() === 'android') document.documentElement.dataset.calm = '';

const model = new Model();
launcher.onClosing = () => void model.handOver();
launcher.onLeave = () => model.close();
launcher.onResumed = () => model.wake();
// After React's own handlers, so a tap on Connect or Stop looking keeps its meaning.
window.addEventListener('click', () => model.wake());
void model.start();
void launcher.start();

createRoot(document.getElementById('root')!).render(
  <ModelContext.Provider value={model}>
    <Fallback>
      <App />
    </Fallback>
  </ModelContext.Provider>,
);
