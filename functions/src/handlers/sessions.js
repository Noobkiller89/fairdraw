const axios = require('axios');
const crypto = require('crypto');
const { z } = require('zod');
const dns = require('dns');
const http = require('http');
const https = require('https');
const { admin, db } = require('../config/init');
const { cors } = require('../config/cors');
const {
  getTrustedClientIp,
  isRateLimited,
  verifyUser,
  verifyAdminStatus,
  verifyUserOrInternalToken,
  decryptAndMigrateSession,
  releaseSessionLease,
  decryptSafely,
  sendError,
  runSecureHandler,
  encrypt,
  maskId
} = require('../utils/security');
const {
  isSafeAvatarUrl,
  getNormalizedUrl,
  isPrivateIP,
  isValidImageMagicNumber
} = require('../utils/validation');


// ─── Esquemas de Validación de Entrada ───
const getSessionSchema = z.object({
  platform: z.enum(['instagram', 'tiktok']).optional(),
  drawId: z.string().optional(),
  count: z.number().int().min(1).max(8).optional()
});

const reportSessionSchema = z.object({
  platform: z.enum(['instagram', 'tiktok']).optional(),
  sessionDoc: z.string().min(1),
  success: z.boolean(),
  statusCode: z.number().nullable().optional(),
  drawId: z.string().optional()
});

const testSessionSchema = z.object({
  platform: z.enum(['instagram', 'tiktok']).optional(),
  sessionDoc: z.string().min(1)
});

// ─── HANDLERS ───

const proxyImage = async (req, res) => {
  cors(req, res, async () => {
    // Authenticate: require Firebase ID token via Authorization or X-Authorization header
    const authHeader = req.headers.authorization || req.headers['x-authorization'] || '';
    let idToken = '';
    if (authHeader.startsWith('Bearer ')) {
      idToken = authHeader.substring(7);
    }

    if (!idToken) {
      return res.status(401).send('Unauthorized: Missing token');
    }

    try {
      const decoded = await admin.auth().verifyIdToken(idToken);
      const expectedAud = process.env.GCLOUD_PROJECT || 'fairdrawapp';
      if (decoded.aud !== expectedAud) {
        throw new Error('Invalid JWT audience');
      }
    } catch (err) {
      console.error('[proxyImage Auth Error]', err.message);
      return res.status(401).send('Unauthorized: Invalid token');
    }

    if (req.headers.cookie && req.headers.cookie.length > 8192) {
      return res.status(400).send('Headers Too Large');
    }

    if (req.rawBody && req.rawBody.length > 10 * 1024 * 1024) {
      return res.status(413).send('Payload Too Large');
    }

    const clientIp = getTrustedClientIp(req);
    const proxyLimited = await isRateLimited(clientIp || 'unknown_ip', 'proxy_image', 30, 60000);
    if (proxyLimited) {
      return res.status(429).json({ ok: false, error: 'Demasiadas solicitudes al proxy de imágenes.' });
    }

    const imageUrl = req.query.url;
    if (!imageUrl) return res.status(400).send('Missing url');

    if (imageUrl.length > 2048) {
      return res.status(400).send('URL too long');
    }
    
    let hostname = '';
    try {
      const parsedUrl = new URL(imageUrl);
      if (parsedUrl.protocol !== 'https:') {
        return res.status(403).send('Protocolo no permitido (solo HTTPS)');
      }

      hostname = parsedUrl.hostname.toLowerCase();
      if (!/^[a-zA-Z0-9.\-]+$/.test(hostname)) {
        return res.status(403).send('Formato de host no permitido');
      }

      const port = parsedUrl.port ? parseInt(parsedUrl.port, 10) : 443;
      if (port !== 443) {
        console.warn(`[proxyImage] Puerto bloqueado: ${port} en URL: ${imageUrl.substring(0, 80)}`);
        return res.status(403).send('Puerto no permitido (solo 443)');
      }

      const BLOCKED_METADATA_HOSTS = [
        '169.254.169.254',
        'metadata.google.internal',
        'metadata.goog',
        'instance-data',
        'metadata.ec2.internal'
      ];
      if (BLOCKED_METADATA_HOSTS.includes(hostname)) {
        console.error(`[proxyImage] Intento de acceso a metadata bloqueado: ${hostname}`);
        return res.status(403).send('Host no permitido');
      }

      if (imageUrl.includes('..') || parsedUrl.pathname.includes('..')) {
        return res.status(403).send('Ruta no permitida');
      }

      const allowedHosts = ['instagram.com', 'cdninstagram.com', 'tiktok.com', 'fbcdn.net', 'cdn.tiktok.com'];
      const isAllowed = allowedHosts.some(allowed => hostname === allowed || hostname.endsWith('.' + allowed));

      if (!isAllowed) {
        return res.status(403).send('Dominio no permitido');
      }
    } catch (e) {
      return res.status(400).send('URL inválida');
    }

    function makeSecureAgent(AgentClass) {
      return new AgentClass({
        lookup: (host, opts, callback) => {
          dns.lookup(host, opts, (err, address, family) => {
            if (err) return callback(err);
            if (isPrivateIP(address)) {
              return callback(new Error(`[SSRF-BLOCK] Resolved ${host} → ${address} (private IP blocked)`));
            }
            callback(null, address, family);
          });
        }
      });
    }
    
    try {
      const r = await axios.get(imageUrl, {
        responseType: 'arraybuffer',
        maxRedirects: 0,
        httpAgent:  makeSecureAgent(http.Agent),
        httpsAgent: makeSecureAgent(https.Agent),
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 Safari/537.36',
          'Referer': 'https://www.instagram.com/',
          'Accept': 'image/webp,image/apng,image/*,*/*;q=0.8'
        },
        timeout: 5000,
        maxContentLength: 1 * 1024 * 1024
      });

      const rawContentType = (r.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/svg+xml'];
      if (!ALLOWED_IMAGE_TYPES.includes(rawContentType)) {
        console.warn(`[proxyImage] Content-Type remoto rechazado: ${rawContentType}`);
        return res.status(400).send('Tipo de contenido no permitido');
      }

      const dataBuffer = Buffer.isBuffer(r.data) ? r.data : Buffer.from(r.data);
      if (!isValidImageMagicNumber(dataBuffer)) {
        console.warn('[proxyImage] Magic bytes inválidos — contenido rechazado');
        return res.status(400).send('Contenido no es una imagen válida');
      }

      res.set('Content-Type', rawContentType);
      res.set('Cache-Control', 'public, max-age=86400');
      res.send(r.data);
    } catch (e) {
      console.error('[proxyImage] Error:', e.message);
      res.status(500).send('Error');
    }
  });
};

const getSession = (req, res) => {
  runSecureHandler(req, res, { requireJson: true, requireAppCheck: false }, async () => {
    if (req.method !== 'POST') return sendError(res, 405, 'Method Not Allowed');
    
    const parsed = getSessionSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(res, 400, 'Datos de solicitud inválidos.');
    }

    let decoded;
    try {
      decoded = await verifyUserOrInternalToken(req);
    } catch (err) {
      console.error('[getSession ERROR]', err.message);
      return sendError(res, 401, 'Unauthorized');
    }

    if (!decoded.admin) {
      const clientIp = getTrustedClientIp(req);
      const ipLimited = await isRateLimited(clientIp || 'unknown_ip', 'get_session_ip_limit', 15, 60000);
      if (ipLimited) {
        return sendError(res, 429, 'Demasiadas solicitudes desde esta dirección IP.');
      }

      const identifier = decoded.uid || 'anonymous';
      const limited = await isRateLimited(identifier, 'session_endpoints', 15, 60000);
      if (limited) {
        return sendError(res, 429, 'Demasiadas solicitudes. Límite excedido.');
      }
    }

    const platform = req.body.platform || 'instagram';
    const count = parsed.data.count || 1;
    const poolRef  = db.collection(`sessions/${platform}/pool`);

    try {
      const snap = await poolRef
        .where('status', '==', 'active')
        .get();

      if (snap.empty) {
        console.error('[getSession] Pool agotado — no hay cuentas activas');
        return sendError(res, 503, 'No hay sesiones disponibles en este momento. Inténtalo de nuevo más tarde.');
      }

      const drawId = req.body.drawId || '';
      const todayStr = new Date().toISOString().split('T')[0];
      const nowMs = Date.now();
      const DAILY_USE_LIMIT = 30;
      
      const candidatePromises = snap.docs.map(async (d) => {
        const item = d.data();
        if (item.lastUsedDate === todayStr && (item.usesToday || 0) >= DAILY_USE_LIMIT) {
          return null;
        }
        if (item.leasedUntil && item.leasedUntil.toMillis() > nowMs && item.currentDrawId !== drawId) {
          if (!item.currentDrawId) {
            return d;
          }
          try {
            const drawSnap = await db.collection('sorteos').doc(item.currentDrawId).get();
            if (drawSnap.exists) {
              const drawData = drawSnap.data();
              if (drawData.status === 'running' || drawData.status === 'processing') {
                return null;
              }
            }
          } catch (drawErr) {
            console.error(`[getSession] Error verificando sorteo ${item.currentDrawId} para sesión ${d.id}:`, drawErr.message);
          }
        }
        return d;
      });

      const candidateResults = await Promise.all(candidatePromises);
      const candidates = candidateResults.filter(c => c !== null);

      if (candidates.length === 0) {
        console.error('[getSession] Pool agotado — todas las cuentas activas están en uso (leased) o superaron la cuota diaria');
        return sendError(res, 503, 'Todas las sesiones de extracción están ocupadas en este momento. Inténtalo de nuevo en unos minutos.');
      }

      const docs = candidates.sort((a, b) => {
        const tA = a.data().lastUsed?.toMillis?.() || 0;
        const tB = b.data().lastUsed?.toMillis?.() || 0;
        return tA - tB;
      });

      const selectedDocs = docs.slice(0, count);
      const decryptedSessions = [];
      const cookieRegex = /^[a-zA-Z0-9%_\-:.=,; ]+$/;

      for (const doc of selectedDocs) {
        try {
          const { decryptedSessionid, decryptedCsrfToken } = await decryptAndMigrateSession(doc);
          const data = doc.data();

          if (decryptedSessionid && (!cookieRegex.test(decryptedSessionid) || decryptedSessionid.length > 500)) {
            console.error(`Invalid activeSessionId format in doc: ${doc.id}`);
            continue;
          }
          if (decryptedCsrfToken && (!cookieRegex.test(decryptedCsrfToken) || decryptedCsrfToken.length > 500)) {
            console.error(`Invalid activeCsrfToken format in doc: ${doc.id}`);
            continue;
          }

          decryptedSessions.push({
            sessionDoc: doc.id,
            sessionid: decryptedSessionid,
            csrfToken: decryptedCsrfToken,
            countryHint: data.countryHint || 'US',
          });
        } catch (decErr) {
          console.error(`[getSession] Error descifrando sesión ${doc.id}:`, decErr.message);
        }
      }

      if (decryptedSessions.length === 0) {
        return sendError(res, 503, 'No hay sesiones válidas disponibles en este momento. Inténtalo más tarde.');
      }

      try {
        await db.runTransaction(async (tx) => {
          const freshDocs = [];
          for (const doc of selectedDocs) {
            const freshDoc = await tx.get(doc.ref);
            freshDocs.push(freshDoc);
          }

          for (const freshDoc of freshDocs) {
            const freshData = freshDoc.data() || {};
            const freshUsesToday = freshData.lastUsedDate === todayStr
              ? (freshData.usesToday || 0)
              : 0;

            if (freshUsesToday >= DAILY_USE_LIMIT) {
              const err = new Error('QUOTA_EXCEEDED');
              err.statusCode = 503;
              throw err;
            }
          }

          const drawId = parsed.data.drawId || req.body.drawId || null;
          for (const freshDoc of freshDocs) {
            const freshData = freshDoc.data() || {};
            const freshUsesToday = freshData.lastUsedDate === todayStr
              ? (freshData.usesToday || 0)
              : 0;

            tx.update(freshDoc.ref, {
              lastUsed:     admin.firestore.FieldValue.serverTimestamp(),
              totalUses:    admin.firestore.FieldValue.increment(1),
              usesToday:    freshUsesToday + 1,
              lastUsedDate: todayStr,
              leasedUntil:  admin.firestore.Timestamp.fromMillis(Date.now() + 30 * 60 * 1000),
              currentDrawId: drawId
            });
          }
        });
      } catch (txErr) {
        if (txErr.statusCode === 503 || txErr.message === 'QUOTA_EXCEEDED') {
          return sendError(res, 503, 'Límite de cuota diaria alcanzado en alguna sesión del pool. Intenta más tarde.');
        }
        throw txErr;
      }

      const firstSession = decryptedSessions[0];
      return res.status(200).json({
        ok:          true,
        sessionDoc:  firstSession.sessionDoc,
        sessionid:   firstSession.sessionid,
        csrfToken:   firstSession.csrfToken,
        countryHint: firstSession.countryHint,
        sessions:    decryptedSessions,
      });

    } catch (err) {
      return sendError(res, 500, 'Error interno del servidor.');
    }
  });
};

const reportSession = (req, res) => {
  runSecureHandler(req, res, { requireJson: true, requireAppCheck: false }, async () => {
    if (req.method !== 'POST') return sendError(res, 405, 'Method Not Allowed');

    const parsed = reportSessionSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(res, 400, 'Datos de solicitud inválidos.');
    }

    let decoded;
    try {
      decoded = await verifyUserOrInternalToken(req);
    } catch {
      return sendError(res, 401, 'Unauthorized');
    }

    if (!decoded.admin) {
      const identifier = decoded.uid || getTrustedClientIp(req) || 'anonymous';
      const limited = await isRateLimited(identifier, 'session_endpoints', 15, 60000);
      if (limited) {
        return sendError(res, 429, 'Demasiadas solicitudes. Límite excedido.');
      }
    }

    const { platform = 'instagram', sessionDoc, success, statusCode } = req.body;
    if (!sessionDoc) return sendError(res, 400, 'sessionDoc requerido');

    const docRef = db.collection(`sessions/${platform}/pool`).doc(sessionDoc);

    try {
      const snap = await docRef.get();
      if (!snap.exists) return sendError(res, 404, 'Sesión no encontrada');

      const data      = snap.data();
      const total     = (data.totalUses || 1);
      const prevRate  = data.successRate || 1.0;
      const newRate   = success
        ? (prevRate * total + 1) / (total + 1)
        : (prevRate * total)     / (total + 1);

      const updates = { successRate: newRate };

      if (!success) {
        if (statusCode === 401 || statusCode === 403) {
          updates.status     = 'banned';
          updates.bannedAt   = admin.firestore.FieldValue.serverTimestamp();
          updates.bannedCode = statusCode;
          console.warn(`[reportSession] Cuenta ${maskId(sessionDoc)} BANEADA (${statusCode})`);
        } else if (statusCode === 429) {
          updates.status             = 'rate_limited';
          updates.rateLimitedAt      = admin.firestore.FieldValue.serverTimestamp();
          updates.rateLimitCooldown  = 30; // minutos
          console.warn(`[reportSession] Cuenta ${maskId(sessionDoc)} RATE LIMITED`);
        }
      }

      await docRef.update(updates);
      return res.status(200).json({ ok: true });

    } catch (err) {
      return sendError(res, 500, 'Error interno del servidor.');
    }
  });
};

const testSession = (req, res) => {
  runSecureHandler(req, res, { requireJson: true, requireAppCheck: false }, async () => {
    if (req.method !== 'POST') return sendError(res, 405, 'Method Not Allowed');

    const parsed = testSessionSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(res, 400, 'Datos de solicitud inválidos.');
    }

    let decoded;
    try {
      decoded = await verifyUser(req);
      const isDbAdmin = await verifyAdminStatus(decoded.uid);
      if (!decoded.admin || !isDbAdmin) {
        return sendError(res, 403, 'Acceso denegado: solo administradores.');
      }
    } catch (err) {
      return sendError(res, 401, 'Unauthorized');
    }

    const { platform = 'instagram', sessionDoc } = parsed.data;
    const docRef = db.collection(`sessions/${platform}/pool`).doc(sessionDoc);

    try {
      const snap = await docRef.get();
      if (!snap.exists) return sendError(res, 404, 'Sesión no encontrada');

      const data = snap.data();

      let decryptedSessionid, decryptedCsrfToken;
      try {
        const dec = await decryptAndMigrateSession(snap);
        decryptedSessionid = dec.decryptedSessionid;
        decryptedCsrfToken = dec.decryptedCsrfToken;
      } catch (decErr) {
        console.error(`[testSession] Decryption failed for session ${sessionDoc}:`, decErr.message);
        return res.status(400).json({ ok: false, error: 'Error de descifrado: la sesión está corrupta o la ENCRYPTION_KEY es incorrecta. Por favor, vuelve a agregar la cuenta.' });
      }

      if (!decryptedSessionid) {
        return sendError(res, 400, 'La sesión no tiene un sessionid válido o está vacía.');
      }

      if (platform === 'instagram') {
        try {
          console.log(`[testSession] Iniciando test para cuenta ${maskId(sessionDoc)}...`);

          const sessionidStr = String(decryptedSessionid || '').trim();
          const MIN_SESSION_LEN = 20;

          if (!sessionidStr || sessionidStr.length < MIN_SESSION_LEN) {
            console.warn(`[testSession] sessionid demasiado corto (${sessionidStr.length} chars) en ${maskId(sessionDoc)}`);
            await docRef.update({
              status: 'banned',
              lastTestResult: 'invalid_format',
              lastTestAt: admin.firestore.FieldValue.serverTimestamp()
            });
            return res.status(400).json({ ok: false, error: 'El sessionid parece incómpleto. Asegúrate de copiar el valor completo de la cookie "sessionid" de Instagram.' });
          }

          const VALID_COOKIE_RE = /^[a-zA-Z0-9%_\-:.=,]+$/;
          if (!VALID_COOKIE_RE.test(sessionidStr)) {
            console.warn(`[testSession] sessionid con caracteres inválidos en ${maskId(sessionDoc)}`);
            await docRef.update({
              status: 'banned',
              lastTestResult: 'invalid_format',
              lastTestAt: admin.firestore.FieldValue.serverTimestamp()
            });
            return res.status(400).json({ ok: false, error: 'El sessionid contiene caracteres inválidos. Copia únicamente el valor de la cookie, sin espacios ni comillas.' });
          }

          const username = data.username || data.ownerUsername || null;
          console.log(`[testSession] Cuenta ${maskId(sessionDoc)} — formato válido, marcando activa${username ? ` (@${username})` : ''}`);
          await docRef.update({
            status: 'active',
            lastTestResult: 'format_valid',
            lastTestAt: admin.firestore.FieldValue.serverTimestamp()
          });
          return res.status(200).json({
            ok: true,
            msg: username
              ? `Sesión guardada correctamente (@${username}). Se verificará al procesar el próximo sorteo.`
              : 'Sesión guardada correctamente. Se verificará al procesar el próximo sorteo.'
          });

        } catch (igErr) {
          console.warn(`[testSession] Error inesperado para ${maskId(sessionDoc)}: ${igErr.message}`);
          return res.status(400).json({ ok: false, error: `Error al validar sesión: ${igErr.message}` });
        }
      } else {
        return res.status(200).json({ ok: true, msg: 'Plataforma no soportada para pruebas automatizadas' });
      }
    } catch (err) {
      return sendError(res, 500, 'Error interno del servidor.');
    }
  });
};

const getResults = (req, res) => {
  runSecureHandler(req, res, { requireJson: true }, async () => {
    if (req.method !== 'POST') return sendError(res, 405, 'Method Not Allowed');

    let uid;
    try {
      const decoded = await verifyUser(req);
      uid = decoded.uid;
    } catch {
      return sendError(res, 401, 'Unauthorized');
    }

    const isLimited = await isRateLimited(uid, 'get_results_uid_limit', 30, 60000);
    if (isLimited) {
      return sendError(res, 429, 'Demasiadas solicitudes para obtener resultados. Límite excedido.');
    }

    const { runId } = req.body;
    if (!runId) return sendError(res, 400, 'runId (drawId) requerido');

    try {
      const docSnap = await db.collection('sorteos').doc(runId).get();
      if (!docSnap.exists || docSnap.data().uid !== uid) {
        return sendError(res, 403, 'Sorteo no pertenece al usuario o no existe');
      }

      const access_log_expiry = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000);
      await db.collection('access_logs').add({
        uid,
        action: 'get_results',
        drawId: runId,
        accessedAt: admin.firestore.FieldValue.serverTimestamp(),
        ip:          encrypt(getTrustedClientIp(req) || 'unknown'),
        expiresAt:   admin.firestore.Timestamp.fromDate(access_log_expiry),
      }).catch(e => console.error('[getResults] Error writing access log:', e.message));

      const creatorName = decryptSafely(docSnap.data().creatorName);
      const decryptedUrl = decryptSafely(docSnap.data().url);

      const commentsSnap = await db.collection('sorteos').doc(runId).collection('comments').get();
      const comments = [];
      commentsSnap.forEach(doc => {
        const c = doc.data();
        comments.push({
          id: c.id,
          user: c.ownerUsername || 'usuario',
          text: c.text || '',
          avatar: c.ownerProfilePicUrl || `https://api.dicebear.com/7.x/avataaars/svg?seed=${c.ownerUsername || 'user'}`,
          likes: c.likes || 0,
          timestamp: c.timestamp,
          postOwner: null
        });
      });

      if (!comments.length) return sendError(res, 404, 'No se encontraron comentarios en este sorteo.');

      console.log(`[getResults] Sorteo ${maskId(runId)} retornando ${comments.length} comentarios de RapidAPI/Firestore`);
      return res.status(200).json({ ok: true, comments, creatorName, url: decryptedUrl });

    } catch (err) {
      const status = err.response?.status || 500;
      return sendError(res, status, `Error obteniendo resultados: ${err.message}`);
    }
  });
};

const checkScraperStatus = (req, res) => {
  runSecureHandler(req, res, { requireJson: true }, async () => {
    if (req.method !== 'POST') return sendError(res, 405, 'Method Not Allowed');
    
    let uid;
    try {
      const decoded = await verifyUser(req);
      uid = decoded.uid;
    } catch {
      return sendError(res, 401, 'Unauthorized');
    }

    const isLimited = await isRateLimited(uid, 'check_scraper_status_uid_limit', 30, 60000);
    if (isLimited) {
      return sendError(res, 429, 'Demasiadas solicitudes para consultar estado. Límite excedido.');
    }

    const { runId } = req.body;
    if (!runId) return sendError(res, 400, 'runId (drawId) requerido');

    try {
      const docSnap = await db.collection('sorteos').doc(runId).get();
      if (!docSnap.exists || docSnap.data().uid !== uid) {
        return sendError(res, 403, 'Sorteo no pertenece al usuario o no existe');
      }

      const data = docSnap.data();

      if (data.status === 'failed') {
        console.error(`[checkScraperStatus] El sorteo ${runId} está en estado failed. Error: ${data.error}`);
      }
      
      let mappedStatus = 'RUNNING';
      if (data.status === 'succeeded') mappedStatus = 'SUCCEEDED';
      else if (data.status === 'failed') mappedStatus = 'FAILED';
      else if (data.status === 'partially_scraped') mappedStatus = 'partially_scraped';
      else if (data.status === 'pending_confirmation') mappedStatus = 'PENDING_CONFIRMATION';

      return res.status(200).json({
        dbStatus: data.status || 'running',
        dbError: data.error || null,
        totalComments: data.totalComments || 0,
        estimatedComments: data.estimatedComments || 0,
        extractedCount: data.extractedCount || 0,
        requiredCoins: data.requiredCoins !== undefined ? data.requiredCoins : 1,
        extraCoins: data.extraCoins || 0,
        data: {
          status: mappedStatus
        }
      });
    } catch (err) {
      const status = err.response?.status || 500;
      return sendError(res, status, `Error checking status: ${err.message}`);
    }
  });
};

module.exports = {
  proxyImage,
  getSession,
  reportSession,
  testSession,
  getResults,
  checkScraperStatus
};
