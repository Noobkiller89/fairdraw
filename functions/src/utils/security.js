const crypto = require('crypto');
const net = require('net');
const { admin, db, safeLogMsg } = require('../config/init');
const { cors } = require('../config/cors');
const {
  getEncryptionKey,
  secretsPromise
} = require('../config/secrets');

// Helper para comparación en tiempo constante (inmune a timing attacks)
function timingSafeCompare(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const aBuf = Buffer.from(a);
  const bBuf = Buffer.from(b);
  if (aBuf.length !== bBuf.length) {
    crypto.timingSafeEqual(aBuf, aBuf);
    return false;
  }
  return crypto.timingSafeEqual(aBuf, bBuf);
}

// [V-002 FIX] Extraer IP de cliente de forma confiable en GCP Cloud Run.
function getTrustedClientIp(req) {
  const ipv4Regex = /^(\d{1,3}\.){3}\d{1,3}$/;
  const ipv6Regex = /^([\da-f]{0,4}:){2,7}[\da-f]{0,4}$/i;

  const forwarded = req.headers?.['x-forwarded-for'];
  if (forwarded) {
    const ips = forwarded.split(',').map(s => s.trim()).filter(Boolean);
    if (ips.length > 0) {
      const clientIp = ips.at(-1);
      if (ipv4Regex.test(clientIp) || ipv6Regex.test(clientIp)) {
        return clientIp;
      }
    }
  }
  
  const cfConnectingIp = req.headers?.['cf-connecting-ip'];
  if (cfConnectingIp) {
    const clientIp = cfConnectingIp.split(',')[0].trim();
    if (ipv4Regex.test(clientIp) || ipv6Regex.test(clientIp)) {
      return clientIp;
    }
  }
  
  const socketIp = req.connection?.remoteAddress || req.socket?.remoteAddress;
  if (socketIp) {
    const cleanIp = socketIp.split(':').pop()?.trim();
    if (cleanIp && (ipv4Regex.test(cleanIp) || ipv6Regex.test(cleanIp))) {
      return cleanIp;
    }
  }
  
  console.warn('[getTrustedClientIp] NO TRUSTED IP HEADER FOUND OR MALFORMED IP');
  return null;
}

function maskId(id) {
  if (!id || typeof id !== 'string') return 'N/A';
  return id.length > 8 ? `${id.slice(0, 4)}...${id.slice(-4)}` : '***';
}

function maskEmail(email) {
  if (!email || typeof email !== 'string') return 'N/A';
  let key = '';
  try {
    key = getEncryptionKey();
  } catch (e) {}
  if (!key) {
    const envSalt = process.env.GCLOUD_PROJECT || process.env.FUNCTION_NAME || 'fairdraw-local';
    const hash = crypto.createHmac('sha256', envSalt).update(email.trim().toLowerCase()).digest('hex');
    return `${hash.slice(0, 16)}@hashed.fairdraw`;
  }
  const hmac = crypto.createHmac('sha256', key);
  hmac.update(email.trim().toLowerCase());
  return `${hmac.digest('hex').slice(0, 16)}@hashed.fairdraw`;
}

async function writeAuditLog(action, uid, details = {}) {
  try {
    const logData = {
      action,
      uid: uid || 'anonymous',
      details,
      timestamp: admin.firestore.FieldValue.serverTimestamp()
    };
    await db.collection('admin_logs').add(logData);
  } catch (err) {
    console.error(`[writeAuditLog] Error escribiendo log de auditoría para action=${action}:`, err.message);
  }
}

async function verifyUser(req) {
  try {
    const headers = req.headers || {};
    const header = headers['x-authorization'] || headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) throw new Error('No authorization token');
    
    const decoded = await admin.auth().verifyIdToken(token, true);
    
    // Validar audiencia explícitamente para ASVS L3
    const expectedAud = process.env.GCLOUD_PROJECT || 'fairdrawapp';
    if (decoded.aud !== expectedAud) {
      throw new Error('Invalid JWT audience');
    }
    
    // Verificar estado de suspensión en Firestore
    const userSnap = await db.collection('users').doc(decoded.uid).get();
    if (userSnap.exists && userSnap.data().isSuspended === true) {
      throw new Error('USER_SUSPENDED');
    }

    // --- ASVS L3: Sesiones, Fingerprinting e Inactividad ---
    const userAgent = headers['user-agent'] || '';
    const acceptLang = headers['accept-language'] || '';
    const currentFingerprint = crypto.createHash('sha256').update(userAgent + '|' + acceptLang).digest('hex');

    const sessionRef = db.collection('users').doc(decoded.uid).collection('sessions').doc('active');
    const sessionSnap = await sessionRef.get();
    const now = Date.now();
    const SESSION_TIMEOUT_MS = 60 * 60 * 1000; // 60 minutos

    if (sessionSnap.exists) {
      const sessionData = sessionSnap.data();
      const lastActivity = sessionData.lastActivity ? (sessionData.lastActivity.toMillis ? sessionData.lastActivity.toMillis() : new Date(sessionData.lastActivity).getTime()) : 0;

      if (sessionData.fingerprint !== currentFingerprint) {
        const authTimeMs = (decoded.auth_time || 0) * 1000;
        const isNewLogin = (now - authTimeMs) < 5 * 60 * 1000; // 5 minutos

        // Normalizar User-Agent para ser tolerantes a cambios de idioma o versionado menor
        const getMajorUA = (ua) => (ua || '').replace(/\b(Chrome|Version|Firefox|Safari|Edge|OPR|Brave)\/[\d.]+/gi, '$1').replace(/\bAppleWebKit\/[\d.]+/gi, 'AppleWebKit');
        const isSameUA = sessionData.userAgent && getMajorUA(sessionData.userAgent) === getMajorUA(userAgent);

        if (isNewLogin || isSameUA) {
          console.log(`[verifyUser] Actualizando fingerprint por login reciente o User-Agent similar para uid=${maskId(decoded.uid)}.`);
          await sessionRef.set({
            fingerprint: currentFingerprint,
            userAgent,
            acceptLanguage: acceptLang,
            lastActivity: admin.firestore.FieldValue.serverTimestamp(),
            createdAt: sessionData.createdAt || admin.firestore.FieldValue.serverTimestamp()
          }).catch(() => {});
        } else {
          throw new Error('SESSION_HIJACKED');
        }
      } else if (now - lastActivity > SESSION_TIMEOUT_MS) {
        await sessionRef.delete().catch(() => {});
        throw new Error('SESSION_TIMEOUT');
      } else if (now - lastActivity > 120000) {
        await sessionRef.update({
          lastActivity: admin.firestore.FieldValue.serverTimestamp()
        }).catch(() => {});
      }
    } else {
      await sessionRef.set({
        fingerprint: currentFingerprint,
        userAgent,
        acceptLanguage: acceptLang,
        lastActivity: admin.firestore.FieldValue.serverTimestamp(),
        createdAt: admin.firestore.FieldValue.serverTimestamp()
      }).catch(() => {});
    }
    
    return decoded;
  } catch (err) {
    if (err.message === 'SESSION_HIJACKED' || err.message === 'SESSION_TIMEOUT' || err.message === 'USER_SUSPENDED') {
      req.authError = err.message;
    } else {
      req.authError = 'Unauthorized';
    }
    throw err;
  }
}

async function verifyAdminStatus(uid) {
  if (!uid) return false;
  try {
    const adminDoc = await db.collection('admins').doc(uid).get();
    return adminDoc.exists && adminDoc.data()?.enabled === true;
  } catch (err) {
    console.error(`[verifyAdminStatus] Error checking admin status for ${uid}:`, err.message);
    return false;
  }
}

// Internal tokens removed as we now use direct Cloud Function processing instead of external workers

function sanitizeNullBytes(val) {
  if (val === null || val === undefined) return val;
  if (typeof val === 'string') {
    return val.replace(/\x00/g, '');
  }
  if (Array.isArray(val)) {
    return val.map(sanitizeNullBytes);
  }
  if (typeof val === 'object') {
    const proto = Object.getPrototypeOf(val);
    if (proto !== Object.prototype && proto !== null) {
      return val;
    }
    const clean = {};
    for (const key of Object.keys(val)) {
      clean[key] = sanitizeNullBytes(val[key]);
    }
    return clean;
  }
  return val;
}

function sendError(res, status, errorOrMsg) {
  const isErrorObj = errorOrMsg instanceof Error;
  let msg = isErrorObj ? errorOrMsg.message : errorOrMsg;
  
  if (res.req && res.req.authError && (msg === 'Unauthorized' || msg === 'Acceso denegado: usuario suspendido.' || status === 401)) {
    msg = res.req.authError;
  }
  
  const cleanMsg = safeLogMsg(msg);
  if (isErrorObj) {
    const cleanStack = safeLogMsg(errorOrMsg.stack || '');
    console.error(`[LuckyPick] Error ${status}: ${cleanMsg}\nStack trace: ${cleanStack}`);
  } else {
    console.error(`[LuckyPick] Error ${status}: ${cleanMsg}`);
  }
  
  let clientMessage = status >= 500 ? 'Error interno del servidor' : msg;
  
  const technicalErrorPatterns = [
    /FirebaseError/i, /Firestore/i, /database/i, /connection/i, /refused/i,
    /timeout/i, /fetch/i, /axios/i, /token/i, /auth/i, /admin/i, /gcp/i,
    /ReferenceError/i, /TypeError/i, /SyntaxError/i, /internal server/i,
    /status code/i, /request failed/i, /api\.apify\.com/i, /apify/i,
    /\//, /\\/
  ];

  if (typeof clientMessage === 'string') {
    const isTechnical = technicalErrorPatterns.some(regex => regex.test(clientMessage));
    if (isTechnical || status >= 500) {
      if (clientMessage !== 'SESSION_TIMEOUT' && clientMessage !== 'SESSION_HIJACKED' && clientMessage !== 'USER_SUSPENDED') {
        clientMessage = 'Ha ocurrido un error al procesar la solicitud.';
      }
    }
  }
  
  return res.status(status).json({ ok: false, error: clientMessage });
}

function runSecureHandler(req, res, options = {}, handler) {
  cors(req, res, async () => {
    await secretsPromise;

    if (req.body) req.body = sanitizeNullBytes(req.body);
    if (req.query) req.query = sanitizeNullBytes(req.query);
    if (req.params) req.params = sanitizeNullBytes(req.params);

    const isLocalEnv = process.env.FUNCTIONS_EMULATOR === 'true';
    if (!isLocalEnv) {
      const proto = req.headers['x-forwarded-proto'];
      if (proto && proto.toLowerCase() !== 'https') {
        const secureUrl = `https://${req.headers.host}${req.url}`;
        return res.redirect(301, secureUrl);
      }

      const socketProtocol = req.socket && typeof req.socket.getProtocol === 'function' ? req.socket.getProtocol() : null;
      if (socketProtocol) {
        if (socketProtocol.includes('TLSv1.0') || socketProtocol.includes('TLSv1.1') || socketProtocol.includes('SSLv3') || socketProtocol.includes('SSLv2')) {
          console.error(`[SecureHandler TLS Error] Rejected legacy protocol connection: ${socketProtocol}`);
          return res.status(400).send('TLS version 1.2 or higher is required.');
        }
      }
    }

    if (req.headers.cookie && req.headers.cookie.length > 8192) {
      return sendError(res, 400, 'Headers Too Large');
    }

    const requireAppCheck = options.requireAppCheck !== false;
    const isEmulator = process.env.FUNCTIONS_EMULATOR === 'true';
    const isAppCheckDisabled = process.env.DISABLE_APPCHECK === 'true';
    
    if (isAppCheckDisabled && !isEmulator) {
      console.error('[SECURITY ALERT] DISABLE_APPCHECK=true está activo fuera del emulador. App Check NO se está verificando. ESTO NO DEBE OCURRIR EN PRODUCCIÓN.');
    }
    
    if (requireAppCheck && !isEmulator && !isAppCheckDisabled) {
      const appCheckToken = req.headers['x-firebase-appcheck'];
      if (!appCheckToken) {
        return sendError(res, 401, 'Unauthorized: App Check token missing');
      }
      try {
        await admin.appCheck().verifyToken(appCheckToken);
      } catch (err) {
        console.error('[App Check Error]', err.message);
        return sendError(res, 401, 'Unauthorized: App Check token invalid');
      }
    }

    if (req.rawBody && req.rawBody.length > (options.maxPayloadSize || 10 * 1024 * 1024)) {
      return sendError(res, 413, 'Payload Too Large');
    }
    
    if (options.requireJson) {
      const contentType = req.headers['content-type'] || '';
      if (!contentType.includes('application/json')) {
        return sendError(res, 400, 'Content-Type must be application/json');
      }
    }
    
    res.removeHeader('X-Powered-By');
    res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none';");
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    
    try {
      await handler();
    } catch (err) {
      console.error(`[SecureHandler Error]`, err.message);
      return sendError(res, 500, 'Error interno del servidor.');
    }
  });
}

const MEMORY_RATE_LIMIT_MAX_KEYS = 10000;
const inMemoryRateLimits = new Map();

function checkMemoryRateLimit(identifier, actionName, maxRequests, windowMs) {
  const key = `${actionName}_${identifier}`;
  const now = Date.now();
  let timestamps = inMemoryRateLimits.get(key) || [];
  timestamps = timestamps.filter(t => now - t < windowMs);
  if (timestamps.length >= maxRequests) {
    inMemoryRateLimits.set(key, timestamps);
    return true;
  }
  timestamps.push(now);
  if (inMemoryRateLimits.size >= MEMORY_RATE_LIMIT_MAX_KEYS) {
    inMemoryRateLimits.delete(inMemoryRateLimits.keys().next().value);
  }
  inMemoryRateLimits.set(key, timestamps);
  return false;
}

async function isRateLimited(identifier, actionName, maxRequests, windowMs) {
  const limitRef = db.collection('rate_limits').doc(`${actionName}_${identifier}`);
  const MAX_TIMESTAMPS = Math.min(maxRequests * 4, 500);
  try {
    let limited = false;
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(limitRef);
      const now = Date.now();
      let timestamps = [];
      if (snap.exists) {
        timestamps = snap.data().timestamps || [];
      }
      timestamps = timestamps.filter(t => now - t < windowMs);
      if (timestamps.length >= maxRequests) {
        limited = true;
        return;
      }
      timestamps.push(now);
      if (timestamps.length > MAX_TIMESTAMPS) {
        timestamps = timestamps.slice(timestamps.length - MAX_TIMESTAMPS);
      }
      tx.set(limitRef, { timestamps }, { merge: true });
    });
    return limited;
  } catch (err) {
    console.error(`[RateLimit] Error checking limit for ${actionName}/${identifier}:`, err.message);
    const wasExceeded = checkMemoryRateLimit(identifier, actionName, maxRequests, windowMs);
    return wasExceeded;
  }
}

const IV_LENGTH_GCM = 12;

function getDerivedKeys() {
  const rawKey = getEncryptionKey();
  let ikm;
  try {
    const buf = Buffer.from(rawKey, 'base64');
    if (buf.length === 32) {
      ikm = buf;
    } else {
      ikm = Buffer.from(rawKey, 'utf8');
    }
  } catch (e) {
    ikm = Buffer.from(rawKey, 'utf8');
  }

  const dynamicSalt = crypto.createHash('sha256').update(ikm).digest();
  const encKey = crypto.hkdfSync('sha256', ikm, dynamicSalt, 'fairdraw-aes-encryption-key', 32);
  const macKey = crypto.hkdfSync('sha256', ikm, dynamicSalt, 'fairdraw-hmac-authentication-key', 32);
  return { encKey, macKey };
}

function getGCMKey() {
  const rawKey = getEncryptionKey();
  try {
    const buf = Buffer.from(rawKey, 'base64');
    if (buf.length === 32) return buf;
  } catch (e) {}
  return crypto.hkdfSync('sha256', Buffer.from(rawKey, 'utf8'), 'fairdraw-gcm-salt-v1', 'fairdraw-aes-key', 32);
}

function encrypt(text) {
  if (!text) return '';
  const iv = crypto.randomBytes(IV_LENGTH_GCM);
  const { encKey, macKey } = getDerivedKeys();
  const cipher = crypto.createCipheriv('aes-256-gcm', encKey, iv);
  
  let encrypted = cipher.update(text, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  
  const authTag = cipher.getAuthTag().toString('hex');
  const payload = `gcm:${iv.toString('hex')}:${authTag}:${encrypted}`;
  
  const hmac = crypto.createHmac('sha256', macKey).update(payload).digest('hex');
  return `gcm-signed-v2:${payload}:${hmac}`;
}

function decrypt(text) {
  if (!text) return '';
  
  if (!text.startsWith('gcm:') && !text.startsWith('gcm-signed:') && !text.startsWith('gcm-signed-v2:')) {
    throw new Error('Decryption failed: invalid ciphertext format');
  }
  
  if (text.startsWith('gcm-signed-v2:')) {
    const parts = text.split(':');
    if (parts.length !== 6) {
      throw new Error('Corrupted GCM-signed v2 payload structure');
    }
    const { encKey, macKey } = getDerivedKeys();
    const innerPayload = `${parts[1]}:${parts[2]}:${parts[3]}:${parts[4]}`;
    const providedHmac = Buffer.from(parts[5], 'hex');
    const expectedHmac = crypto.createHmac('sha256', macKey).update(innerPayload).digest();
    
    if (providedHmac.length !== expectedHmac.length || !crypto.timingSafeEqual(providedHmac, expectedHmac)) {
      throw new Error('HMAC verification failed for v2 payload (Integrity violation)');
    }
    
    const iv = Buffer.from(parts[2], 'hex');
    const authTag = Buffer.from(parts[3], 'hex');
    const encryptedText = Buffer.from(parts[4], 'hex');
    
    const decipher = crypto.createDecipheriv('aes-256-gcm', encKey, iv);
    decipher.setAuthTag(authTag);
    
    let decrypted = decipher.update(encryptedText, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted;
  }
  
  const key = getGCMKey();
  let gcmPayload = text;
  
  if (text.startsWith('gcm-signed:')) {
    const parts = text.split(':');
    if (parts.length !== 6) {
      throw new Error('Corrupted GCM-signed payload structure');
    }
    const innerPayload = `${parts[1]}:${parts[2]}:${parts[3]}:${parts[4]}`;
    const providedHmac = Buffer.from(parts[5], 'hex');
    const expectedHmac = crypto.createHmac('sha256', key).update(innerPayload).digest();
    
    if (providedHmac.length !== expectedHmac.length || !crypto.timingSafeEqual(providedHmac, expectedHmac)) {
      throw new Error('HMAC verification failed (Integrity violation)');
    }
    gcmPayload = innerPayload;
  }
  
  const parts = gcmPayload.split(':');
  if (parts.length !== 4) {
    throw new Error('Corrupted GCM encryption payload');
  }
  const iv = Buffer.from(parts[1], 'hex');
  const authTag = Buffer.from(parts[2], 'hex');
  const encryptedText = Buffer.from(parts[3], 'hex');
  
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  
  let decrypted = decipher.update(encryptedText, 'hex', 'utf8');
  decrypted += decipher.final('utf8');
  return decrypted;
}

function decryptSafely(text) {
  if (!text) return '';
  if (typeof text !== 'string') return text;
  if (!text.startsWith('gcm-signed-v2:') && !text.startsWith('gcm-signed:') && !text.startsWith('gcm:')) {
    return text;
  }
  try {
    return decrypt(text);
  } catch (err) {
    console.error('[decryptSafely] Falló desencriptación:', err.message);
    return text;
  }
}

async function decryptAndMigrateSession(doc) {
  const data = doc.data() || {};
  let sessionid = data.sessionid || '';
  let csrfToken = data.csrfToken || '';
  let needsUpdate = false;

  if (sessionid && !sessionid.startsWith('gcm:') && !sessionid.startsWith('gcm-signed:')) {
    console.log(`[Migration] Session ${doc.id} sessionid is plaintext. Encrypting...`);
    sessionid = encrypt(sessionid);
    needsUpdate = true;
  }
  if (csrfToken && !csrfToken.startsWith('gcm:') && !csrfToken.startsWith('gcm-signed:')) {
    console.log(`[Migration] Session ${doc.id} csrfToken is plaintext. Encrypting...`);
    csrfToken = encrypt(csrfToken);
    needsUpdate = true;
  }

  if (needsUpdate) {
    await doc.ref.update({
      sessionid,
      csrfToken
    }).catch(e => console.error(`[Migration] Error updating encrypted session ${doc.id}:`, e.message));
  }

  const decryptedSessionid = sessionid ? decrypt(sessionid) : '';
  const decryptedCsrfToken = csrfToken ? decrypt(csrfToken) : '';

  return { decryptedSessionid, decryptedCsrfToken };
}

async function releaseSessionLease(drawId) {
  if (!drawId) return;
  try {
    const snap = await db.collection('sessions/instagram/pool')
      .where('currentDrawId', '==', drawId)
      .get();
    if (!snap.empty) {
      const batch = db.batch();
      snap.forEach(doc => {
        batch.update(doc.ref, {
          leasedUntil: null,
          currentDrawId: null
        });
      });
      await batch.commit();
      console.log(`[releaseSessionLease] Released sessions leased by draw ${maskId(drawId)}.`);
    }
  } catch (err) {
    console.error(`[releaseSessionLease] Error releasing lease for draw ${maskId(drawId)}:`, err.message);
  }
}

module.exports = {
  getTrustedClientIp,
  timingSafeCompare,
  maskId,
  maskEmail,
  writeAuditLog,
  verifyUser,
  verifyAdminStatus,
  sanitizeNullBytes,
  sendError,
  runSecureHandler,
  checkMemoryRateLimit,
  isRateLimited,
  encrypt,
  decrypt,
  decryptSafely,
  decryptAndMigrateSession,
  releaseSessionLease
};
