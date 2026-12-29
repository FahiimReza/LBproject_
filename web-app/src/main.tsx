import '@fontsource/noto-sans-bengali/400.css';
import '@fontsource/noto-sans-bengali/600.css';
import '@fontsource/noto-sans-bengali/700.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/600.css';
import './styles/base.css';
import './styles/mobile.css';
import './styles/owner.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import { api } from './api';
import { setRadiusOptions } from './lib/geo';

registerSW({ immediate: true });
// The radius choices come from the (mock) settings; wait a moment for them so the first screen already shows the right ones.
const settingsLoaded = api.catalog.radiusOptions().then(setRadiusOptions).catch(() => undefined);
const slow = new Promise((resolve) => setTimeout(resolve, 1500));
void Promise.race([settingsLoaded, slow]).then(() => createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>));
