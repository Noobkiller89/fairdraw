if (typeof globalThis !== 'undefined') {
  globalThis.__i18next_supportNoticeShown = true;
}
import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import './index.css'
import { I18nProvider } from './i18n.jsx'
import { Capacitor } from '@capacitor/core';

// Inicializar RevenueCat para Pagos In-App si corre nativamente (Android/iOS)
if (Capacitor.isNativePlatform()) {
  import('@revenuecat/purchases-capacitor').then(({ Purchases, LOG_LEVEL }) => {
    Purchases.setLogLevel(LOG_LEVEL.VERBOSE);
    
    // Seleccionar API Key dinámica según la plataforma nativa
    const rcKey = Capacitor.getPlatform() === 'ios'
      ? import.meta.env.VITE_REVENUECAT_IOS_KEY
      : import.meta.env.VITE_REVENUECAT_ANDROID_KEY;

    if (rcKey) {
      Purchases.configure({ apiKey: rcKey });
      console.log(`[RevenueCat] Inicializado exitosamente en ${Capacitor.getPlatform()}`);
    } else {
      console.warn(`[RevenueCat] Clave de RevenueCat para ${Capacitor.getPlatform()} no configurada`);
    }
  }).catch(e => console.error('[RevenueCat] Setup Error:', e));
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <I18nProvider>
      <App />
    </I18nProvider>
  </React.StrictMode>,
);

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(e => console.warn('ServiceWorker registration failed:', e));
  });
}
