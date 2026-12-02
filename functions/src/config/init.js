const admin = require('firebase-admin');
const axios = require('axios');

// Initialize Firebase Admin SDK if default app is not initialized
if (!admin.apps.find(app => app.name === '[DEFAULT]')) {
  admin.initializeApp();
}

const db = admin.firestore();

// ─── Global console logger override to mask file paths and sensitive credentials ───
const originalConsoleError = console.error;
const originalConsoleLog = console.log;
const originalConsoleWarn = console.warn;

function safeLogMsg(text) {
  if (typeof text !== 'string') return text;
  return text
    .replace(/[a-zA-Z]:\\(?:[a-zA-Z0-9_.-]+\\)+[a-zA-Z0-9_.-]+/g, '[INTERNAL_PATH]')
    .replace(/\/(?:[a-zA-Z0-9_.-]+\/)+[a-zA-Z0-9_.-]+/g, '[INTERNAL_PATH]')
    .replace(/(?:sessionid|csrftoken|password|api[-_]?key|auth[-_]?token|authorization)\s*[:=]\s*["']?[a-zA-Z0-9_\.-]{8,}["']?/gi, (match) => {
       const parts = match.split(/[:=]/);
       return `${parts[0]}: [REDACTED_SECRET]`;
    })
    .replace(/gcm-signed:[a-zA-Z0-9%_\-:.=,;]+/gi, '[REDACTED_GCM_CIPHER]')
    .replace(/gcm:[a-zA-Z0-9%_\-:.=,;]+/gi, '[REDACTED_GCM_CIPHER]')
    .replace(/\d{8,}%3A[a-zA-Z0-9%_\-:.=,;]{20,}/gi, '[REDACTED_SESSION_ID]')
    .replace(/AIzaSy[a-zA-Z0-9_\-]{33}/g, '[REDACTED_API_KEY]')
    .replace(/eyJ[a-zA-Z0-9_-]{10,}\.eyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}/g, '[REDACTED_JWT_TOKEN]')
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/g, '[EMAIL_REDACTED]');
}

function sanitizeArgs(args) {
  return args.map(arg => {
    if (arg instanceof Error) {
      const msg = safeLogMsg(arg.message);
      const stack = safeLogMsg(arg.stack || '');
      return `${arg.name}: ${msg}\nStack: ${stack}`;
    }
    if (typeof arg === 'string') {
      return safeLogMsg(arg);
    }
    if (typeof arg === 'object' && arg !== null) {
      try {
        const str = JSON.stringify(arg);
        const cleanStr = safeLogMsg(str);
        return JSON.parse(cleanStr);
      } catch (_) {
        return arg;
      }
    }
    return arg;
  });
}

console.error = function(...args) {
  originalConsoleError.apply(console, sanitizeArgs(args));
};
console.log = function(...args) {
  originalConsoleLog.apply(console, sanitizeArgs(args));
};
console.warn = function(...args) {
  originalConsoleWarn.apply(console, sanitizeArgs(args));
};

// [CWE-532 REMEDIATION] Global Axios interceptor to redact credentials from error objects.
axios.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error && error.config) {
      if (error.config.headers) {
        const sensitiveHeaders = ['authorization', 'x-authorization', 'x-api-key', 'x-internal-token', 'cookie'];
        for (const key of Object.keys(error.config.headers)) {
          if (sensitiveHeaders.includes(key.toLowerCase())) {
            error.config.headers[key] = '[REDACTED]';
          }
        }
      }
      if (error.config.url) {
        try {
          const urlStr = error.config.url;
          if (urlStr.startsWith('http://') || urlStr.startsWith('https://')) {
            const urlObj = new URL(urlStr);
            let hasSensitiveParam = false;
            for (const param of ['token', 'key', 'secret', 'password']) {
              if (urlObj.searchParams.has(param)) {
                urlObj.searchParams.set(param, '[REDACTED]');
                hasSensitiveParam = true;
              }
            }
            if (hasSensitiveParam) {
              error.config.url = urlObj.toString();
            }
          }
        } catch (_) {}
      }
    }
    return Promise.reject(error);
  }
);

module.exports = {
  admin,
  db,
  safeLogMsg
};
