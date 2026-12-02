import { initializeApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaV3Provider, getToken } from 'firebase/app-check';
import {
  getAuth,
  GoogleAuthProvider,
  OAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  onAuthStateChanged,
  signOut,
  indexedDBLocalPersistence,
  initializeAuth,
  signInWithCredential,
  setPersistence,
  browserSessionPersistence
} from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import { Capacitor } from '@capacitor/core';
import { GoogleAuth } from '@codetrix-studio/capacitor-google-auth';

const firebaseConfig = {
  apiKey:            import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain:        import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId:         import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket:     import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId:             import.meta.env.VITE_FIREBASE_APP_ID,
};

const app  = initializeApp(firebaseConfig);
// Initialize Auth with persistence
let auth;
if (Capacitor.isNativePlatform()) {
  auth = initializeAuth(app, {
    persistence: indexedDBLocalPersistence
  });
  if (!import.meta.env.VITE_GOOGLE_SERVER_CLIENT_ID) {
    throw new Error('Missing VITE_GOOGLE_SERVER_CLIENT_ID');
  }
  GoogleAuth.initialize({
    clientId: import.meta.env.VITE_GOOGLE_SERVER_CLIENT_ID,
    scopes: ['profile', 'email'],
  });
} else {
  auth = getAuth(app);
  setPersistence(auth, browserSessionPersistence).catch(console.error);
}

export { auth };
export const db   = getFirestore(app);
export const storage = getStorage(app);

// Configuración de AppCheck (Omitido en desarrollo local para evitar errores 403)
export let appCheck = null;
if (typeof window !== 'undefined') {
  const isLocalDev = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
  if (isLocalDev) {
    console.log('[AppCheck] Omitido en desarrollo local (localhost) para evitar bloqueos 403.');
  } else {
    try {
      const siteKey = import.meta.env.VITE_APPCHECK_SITE_KEY;
      if (siteKey && siteKey !== '6Ldb2qQqAAAAAFY-something') {
        appCheck = initializeAppCheck(app, {
          provider: new ReCaptchaV3Provider(siteKey),
          isTokenAutoRefreshEnabled: true
        });
        console.log('[AppCheck] Inicializado con éxito');
      }
    } catch (err) {
      console.warn('[AppCheck] Error al inicializar AppCheck:', err.message);
    }
  }
}

// Wrapper fetch seguro para inyección de cabeceras App Check y Auth [FD-01]
export async function secureFetch(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  
  if (!headers['Content-Type'] && !headers['content-type'] && !(options.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }

  // 1. Obtener e Inyectar App Check Token
  if (appCheck) {
    try {
      const appCheckTokenResponse = await getToken(appCheck, false);
      headers['X-Firebase-AppCheck'] = appCheckTokenResponse.token;
    } catch (err) {
      console.warn('[AppCheck] Error al obtener token:', err.message);
    }
  }

  // 2. Obtener e Inyectar Firebase ID Token de usuario autenticado
  if (!headers['X-Authorization'] && !headers['Authorization'] && auth?.currentUser) {
    try {
      const token = await auth.currentUser.getIdToken();
      headers['X-Authorization'] = `Bearer ${token}`;
    } catch (err) {
      console.warn('[Auth] Error al obtener ID Token:', err.message);
    }
  }

  return fetch(url, { ...options, headers });
}

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

// Try popup first; if blocked by browser → use redirect
export async function loginWithGoogle() {
  if (Capacitor.isNativePlatform()) {
    // 📱 LogIn Nativo Android/iOS
    try {
      // Abre el selector de cuentas de Google nativo del teléfono
      const userPayload = await GoogleAuth.signIn(); 
      if (userPayload?.authentication?.idToken) {
        // Enlaza el ID del SO a Firebase Authentication
        const credential = GoogleAuthProvider.credential(userPayload.authentication.idToken);
        return await signInWithCredential(auth, credential);
      }
      throw new Error("No se pudo obtener el Token de Google del dispositivo.");
    } catch (err) {
      console.error("Error en GoogleAuth Nativo:", err);
      throw err;
    }
  } else {
    // 💻 LogIn Web Tradicional (Intenta Popup primero)
    try {
      return await signInWithPopup(auth, googleProvider);
    } catch (err) {
      // Si el navegador bloqueó el popup por completo, usamos redirección como último recurso
      if (err.code === 'auth/popup-blocked') {
        await signInWithRedirect(auth, googleProvider);
        return null;
      }
      throw err;
    }
  }
}

const appleProvider = new OAuthProvider('apple.com');
appleProvider.addScope('email');
appleProvider.addScope('name');

export async function loginWithApple() {
  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'ios') {
    try {
      const { SignInWithApple } = await import('@capacitor-community/apple-sign-in');
      const result = await SignInWithApple.authorize({
        clientId: 'com.luckypick.app',
        redirectURI: 'https://fairdrawapp.firebaseapp.com/__/auth/handler',
        scopes: 'email name',
      });
      if (result.response?.identityToken) {
        const credential = appleProvider.credential({
          idToken: result.response.identityToken,
          rawNonce: result.response.rawNonce || undefined,
        });
        return await signInWithCredential(auth, credential);
      }
      throw new Error("No se pudo obtener el Token de Apple del dispositivo.");
    } catch (err) {
      console.error("Error en Apple Sign In Nativo:", err);
      throw err;
    }
  } else {
    // 💻 LogIn Web Tradicional (Intenta Popup primero)
    try {
      return await signInWithPopup(auth, appleProvider);
    } catch (err) {
      if (err.code === 'auth/popup-blocked') {
        await signInWithRedirect(auth, appleProvider);
        return null;
      }
      throw err;
    }
  }
}

export async function logoutUser() {
  const currentUser = auth.currentUser;
  if (currentUser) {
    try {
      const CF_BASE = import.meta.env.VITE_CF_BASE || 'https://us-central1-fairdrawapp.cloudfunctions.net';
      await secureFetch(`${CF_BASE}/revokeTokens`, {
        method: 'POST',
        credentials: 'include'
      });
    } catch (err) {
      console.warn('Error revoking tokens on backend:', err);
    }
  }
  if (Capacitor.isNativePlatform()) {
    try { await GoogleAuth.signOut(); } catch (e) { console.warn('GoogleAuth.signOut:', e); }
  }
  return await signOut(auth);
}

export { getRedirectResult, onAuthStateChanged, signOut };
