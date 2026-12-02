const axios = require('axios');
const crypto = require('crypto');
const { z } = require('zod');
const { admin, db } = require('../config/init');
const { cors } = require('../config/cors');

const {
  encrypt,
  decryptSafely,
  sendError,
  runSecureHandler,
  isRateLimited,
  getTrustedClientIp,
  verifyUser,
  verifyAdminStatus,
  maskId,
  maskEmail,
  decryptAndMigrateSession,
  releaseSessionLease
} = require('../utils/security');
const {
  getPlanCommentLimit,
  hasActiveSubscription,
  addCoinsToWallet,
  deductCoinsFromWallet,
  calculateStandardCoins
} = require('../utils/billing');
const { getNormalizedUrl } = require('../utils/validation');
const { fetchCreatorFromOembed } = require('../utils/oembed');

const APIFY_ACTOR_ID = 'vyf28rkdQshX9gipd';

const extractCommentsSchema = z.object({
  url: z.string().url().transform((val, ctx) => {
    try {
      return getNormalizedUrl(val);
    } catch (err) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: err.message || "URL inválida o dominio no permitido"
      });
      return z.NEVER;
    }
  }),
  language: z.string().max(10).optional(),
  force: z.boolean().optional()
}).strict();

const handler = async (req, res) => {
  if (req.method !== 'POST') return sendError(res, 405, 'Method Not Allowed');

  const parsed = extractCommentsSchema.safeParse(req.body);
  if (!parsed.success) {
    return sendError(res, 400, 'Datos de solicitud inválidos.');
  }

  let uid;
  let userEmail = 'Anónimo';
  let decoded;
  try {
    decoded = await verifyUser(req);
    uid = decoded.uid;
    userEmail = decoded.email || 'Anónimo';
  } catch {
    return sendError(res, 401, 'Unauthorized');
  }

  const isAdminUser = await verifyAdminStatus(uid);

  // 1. Obtener datos del usuario para verificar suscripción activa
  const userRef = db.collection('users').doc(uid);
  let userData = {};
  let isSubscribed = false;
  let userPlan = 'none';
  try {
    const userDoc = await userRef.get();
    userData = userDoc.exists ? userDoc.data() : {};
    if (hasActiveSubscription(userData)) {
      isSubscribed = true;
      userPlan = userData.plan;
    }
  } catch (err) {
    console.error('[extractComments] Error reading user doc:', err.message);
  }

  const clientIp = getTrustedClientIp(req);
  const ipIdentifier = clientIp ? clientIp.replace(/[^a-zA-Z0-9]/g, '_') : 'unknown_ip';

  // Si el usuario no tiene suscripción, verificamos si puede pagar con diamantes
  let userCoins = userData.coins || 0;
  let drawCost = 0; // se calculará más adelante (después de confirmar el tamaño del post)
  const hasDiamonds = userCoins >= 1; // tiene al menos 1 diamante

  if (!isAdminUser && !isSubscribed) {
    // Eliminamos el bloqueo estricto para permitir sorteos pagados con diamantes
    // El costo real se cobra al finalizar la extracción (con reembolso automático si falla)
    if (clientIp) {
      try {
        const ipDoc = await db.collection('used_ips').doc(ipIdentifier).get();
        if (ipDoc.exists && ipDoc.data().uid !== uid) {
          console.log(`[extractComments] IP repetida ${ipIdentifier} para uid=${maskId(uid)}`);
        }
      } catch (err) {
        console.error('[extractComments] Error al verificar IP:', err.message);
      }
    }
  }

  const { url, language = 'es', force = false } = parsed.data;
  if (!url) return sendError(res, 400, 'url requerido');

  // Concurrency Limit: Only 1 active extraction allowed per user
  try {
    const recentRunsSnap = await db.collection('sorteos')
      .where('uid', '==', uid)
      .orderBy('startedAt', 'desc')
      .limit(5)
      .get();

    const activeDoc = recentRunsSnap.docs.find(doc => doc.data().status === 'running');
    const pausedDoc = recentRunsSnap.docs.find(doc => doc.data().status === 'partially_scraped');
    
    if (activeDoc && !isAdminUser) {
      const normalizeUrl = (u) => (u || '').toLowerCase().trim().replace(/^https?:\/\/(www\.|m\.)?/i, 'https://').replace(/\/$/, '').split('?')[0];
      const decryptedActiveUrl = decryptSafely(activeDoc.data().url);
      const isSameUrl = normalizeUrl(decryptedActiveUrl) === normalizeUrl(url);

      if (isSameUrl) {
        console.log(`[extractComments] Re-acoplando usuario ${maskId(uid)} a extracción activa: ${maskId(activeDoc.id)}`);
        return res.status(200).json({ runId: activeDoc.id, status: 'running' });
      } else if (force) {
        console.log(`[extractComments] Cancelando extracción previa ${maskId(activeDoc.id)} a petición del usuario (sin reembolso).`);

        await db.collection('sorteos').doc(activeDoc.id).set({
          status: 'failed',
          failReason: 'canceled_by_user',
          canceledAt: admin.firestore.FieldValue.serverTimestamp()
        }, { merge: true });

        await db.collection('locks').doc(uid).delete().catch(e => console.error('[extractComments] Error deleting lock during force cancel:', e.message));
      } else {
        return res.status(409).json({
          error: 'Ya tienes una extracción en curso para otra publicación. Espera a que termine para iniciar una nueva.',
          activeRunId: activeDoc.id
        });
      }
    } else if (pausedDoc && !isAdminUser) {
      const normalizeUrl = (u) => (u || '').toLowerCase().trim().replace(/^https?:\/\/(www\.|m\.)?/i, 'https://').replace(/\/$/, '').split('?')[0];
      const decryptedPausedUrl = decryptSafely(pausedDoc.data().url);
      const isSameUrl = normalizeUrl(decryptedPausedUrl) === normalizeUrl(url);

      if (isSameUrl) {
        const pData = pausedDoc.data();
        if (!isAdminUser && !isSubscribed && pData.extractedCount >= 300 && !hasDiamonds) {
          console.log(`[extractComments] Ignorando reanudación de sorteo corrupto/limitado ${maskId(pausedDoc.id)} para forzar inicio en limpio.`);
          // Hacemos que caiga al flujo normal para que cree un NUEVO documento
        } else {
          console.log(`[extractComments] Reanudando sorteo pausado ${maskId(pausedDoc.id)} para el usuario ${maskId(uid)}`);
          
          let updateData = {
            status: 'running',
            error: null, // clear previous error
          };

          if (!isAdminUser && !isSubscribed) {
             if (hasDiamonds && pData.paidWithDiamonds !== true) {
                try {
                  await deductCoinsFromWallet(uid, 1, false);
                  updateData.costInCoins = 1;
                  updateData.paidWithDiamonds = true;
                  updateData.enforce300Limit = false;
                } catch (deductErr) {
                   return sendError(res, 402, 'INSUFFICIENT_COINS');
                }
             } else {
                updateData.enforce300Limit = pData.paidWithDiamonds !== true;
             }
          } else {
             updateData.enforce300Limit = false;
          }
          
          await db.collection('sorteos').doc(pausedDoc.id).set(updateData, { merge: true });

          return res.status(200).json({ runId: pausedDoc.id, status: 'running' });
        }
      }
    }
  } catch (err) {
    console.error('[extractComments] Error checking active concurrency limit:', err.message);
  }

  // Enforce Extraction Rate Limits (max 10 per minute per IP, max 3 per minute per UID, max 10 per day)
  if (!isAdminUser && !force) {
    const clientIp = getTrustedClientIp(req);
    const ipIdentifier = clientIp ? clientIp.replace(/[^a-zA-Z0-9]/g, '_') : 'unknown_ip';
    const isIpLimited = await isRateLimited(ipIdentifier, 'extraction_ip_limit', 10, 60000);
    if (isIpLimited) {
      return sendError(res, 429, 'Demasiadas solicitudes de extracción desde esta dirección IP. Límite de 10 por minuto.');
    }

    const isUidLimited = await isRateLimited(uid, 'extraction_uid_limit', 3, 60000);
    if (isUidLimited) {
      return sendError(res, 429, 'Demasiadas solicitudes de extracción. Límite de 3 por minuto.');
    }

    const todayStr = new Date().toISOString().split('T')[0];
    const dailyLimit = isSubscribed ? 10 : 2;
    const isDailyLimited = await isRateLimited(`${uid}_${todayStr}`, 'daily_extraction_limit', dailyLimit, 86400000);
    if (isDailyLimited) {
      return sendError(res, 429, 'DAILY_LIMIT_REACHED');
    }
  }

  const parsedUrl = new URL(url);
  const hostname = parsedUrl.hostname.toLowerCase();
  const isInstagram = hostname === 'instagram.com' || hostname.endsWith('.instagram.com');
  const platform = isInstagram ? 'instagram' : 'tiktok';
  
  // Race Condition Protection: Acquire lock before proceeding to create a new run
  let lockAcquired = false;
  if (!isAdminUser) {
    const lockRef = db.collection('locks').doc(uid);
    try {
      await db.runTransaction(async (tx) => {
        const lockDoc = await tx.get(lockRef);
        const now = Date.now();
        const LOCK_TTL = 120000; // 2 minutes
        if (lockDoc.exists) {
          const lockData = lockDoc.data();
          if (lockData.expiresAt > now) {
            throw new Error('already_running');
          }
        }
        tx.set(lockRef, {
          status: 'processing',
          uid: uid,
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
          acquiredAt: now,
          expiresAt: now + LOCK_TTL,
        });
      });
      lockAcquired = true;
    } catch (e) {
      if (e.message === 'already_running') {
        return sendError(res, 409, 'Ya tienes una extracción en curso. Espera a que termine para iniciar una nueva.');
      }
      return sendError(res, 500, 'Error interno del servidor.');
    }
  }

  const drawId = crypto.randomUUID();

  try {
    let sessionid = null;
    let csrfToken = null;
    let sessionDocId = null;

    if (platform === 'instagram') {
      try {
        const snap = await db.collection('sessions/instagram/pool')
          .where('status', '==', 'active')
          .get();
          
        if (!snap.empty) {
          const todayStr = new Date().toISOString().split('T')[0];
          const nowMs = Date.now();
          
          const candidatePromises = snap.docs.map(async (d) => {
            const item = d.data();
            if (item.lastUsedDate === todayStr && (item.usesToday || 0) >= 200) {
              return null;
            }
            if (item.leasedUntil && item.leasedUntil.toMillis() > nowMs) {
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
                console.error(`[extractComments] Error verifying draw ${item.currentDrawId} for session ${d.id}:`, drawErr.message);
              }
            }
            return d;
          });

          const candidateResults = await Promise.all(candidatePromises);
          const candidates = candidateResults.filter(c => c !== null);

          if (candidates.length > 0) {
            const docs = candidates.sort((a, b) => {
              const tA = a.data().lastUsed?.toMillis?.() || 0;
              const tB = b.data().lastUsed?.toMillis?.() || 0;
              return tA - tB;
            });
            
            let doc = null;
            let rawData = null;
            const cookieRegex = /^[a-zA-Z0-9%_\-:.=,; ]+$/;
            
            for (const candidateDoc of docs) {
              try {
                const { decryptedSessionid, decryptedCsrfToken } = await decryptAndMigrateSession(candidateDoc);
                const data = candidateDoc.data();

                if (decryptedSessionid && (!cookieRegex.test(decryptedSessionid) || decryptedSessionid.length > 500)) {
                  throw new Error('Invalid activeSessionId format');
                }
                if (decryptedCsrfToken && (!cookieRegex.test(decryptedCsrfToken) || decryptedCsrfToken.length > 500)) {
                  throw new Error('Invalid activeCsrfToken format');
                }

                sessionid = decryptedSessionid;
                csrfToken = decryptedCsrfToken;
                doc = candidateDoc;
                rawData = data;
                break;
              } catch (decErr) {
                console.error(`[extractComments] Error descifrando sesión ${candidateDoc.id}:`, decErr.message);
                await candidateDoc.ref.update({
                  status: 'inactive',
                  lastTestResult: 'decryption_error',
                  lastTestAt: admin.firestore.FieldValue.serverTimestamp()
                }).catch(e => console.error('[extractComments] Error actualizando sesión corrupta:', e.message));
              }
            }

            if (!doc) {
              console.error('[extractComments] Pool agotado - ninguna sesión pudo descifrarse');
              if (lockAcquired) {
                await db.collection('locks').doc(uid).delete().catch(e => console.error('[extractComments] Error deleting lock:', e.message));
              }
              return sendError(res, 503, 'No hay líneas de extracción activas y válidas en este momento. Por favor, contacta a soporte.');
            }

            sessionDocId = doc.id;

            await db.runTransaction(async (tx) => {
              const freshDoc = await tx.get(doc.ref);
              if (!freshDoc.exists) throw new Error('Session doc not found');
              const freshData = freshDoc.data() || {};
              const freshUsesToday = freshData.lastUsedDate === todayStr
                ? (freshData.usesToday || 0)
                : 0;

              if (freshUsesToday >= 200) {
                throw new Error('QUOTA_EXCEEDED');
              }

              tx.update(doc.ref, {
                lastUsed: admin.firestore.FieldValue.serverTimestamp(),
                totalUses: admin.firestore.FieldValue.increment(1),
                usesToday: freshUsesToday + 1,
                lastUsedDate: todayStr,
                runsToday: admin.firestore.FieldValue.increment(1),
                leasedUntil: admin.firestore.Timestamp.fromMillis(Date.now() + 30 * 60 * 1000),
                currentDrawId: drawId
              });
            });
          } else {
            console.error('[extractComments] Pool agotado - todas las cuentas activas están ocupadas');
            if (lockAcquired) {
              await db.collection('locks').doc(uid).delete().catch(e => console.error('[extractComments] Error deleting lock:', e.message));
            }
            return sendError(res, 503, 'Todas las líneas de extracción están ocupadas en este momento. Por favor, inténtalo de nuevo en unos minutos.');
          }
        } else {
          console.error('[extractComments] Pool vacío - no hay cuentas activas');
          if (lockAcquired) {
            await db.collection('locks').doc(uid).delete().catch(e => console.error('[extractComments] Error deleting lock:', e.message));
          }
          return sendError(res, 503, 'No hay líneas de extracción activas disponibles en este momento. Por favor, contacta a soporte.');
        }
      } catch (err) {
        console.error('[extractComments] Error consultando pool:', err.message);
        if (lockAcquired) {
          await db.collection('locks').doc(uid).delete().catch(e => console.error('[extractComments] Error deleting lock:', e.message));
        }
        return sendError(res, 500, 'Error interno del servidor.');
      }
    }

    try {
      await db.runTransaction(async (tx) => {
        tx.set(userRef, { totalSorteos: admin.firestore.FieldValue.increment(1) }, { merge: true });
      });
    } catch (err) {
      if (lockAcquired) {
        await db.collection('locks').doc(uid).delete().catch(e => console.error('[extractComments] Error deleting lock:', e.message));
      }
      return sendError(res, 500, 'Error interno del servidor.');
    }

    let maxCommentsLimit = 150000;
    const clientIp2 = getTrustedClientIp(req);
    const countryCode = req.headers['cf-ipcountry'] || req.headers['x-appengine-country'] || 'US';

    // Para usuarios sin suscripción: calcular costo de este sorteo
    // El costo real dependerá del tamaño final del post, pero cobraremos de forma anticipada
    // una estimación mínima (1€) y ajustaremos (o reembolsaremos) al finalizar.
    // Por ahora guardamos costInCoins=0 y lo actualizamos cuando processDraw termina.
    let costInCoins = 0;
    let paidWithDiamonds = false;
    let enforce300Limit = false;

    if (!isAdminUser) {
      if (isSubscribed) {
        // Suscriptores: sorteo incluído, sin costo en diamantes
        costInCoins = 0;
        enforce300Limit = false;
      } else if (hasDiamonds) {
        // Usuario con diamantes sin suscripción: deducimos 1 diamante de entrada como reserva.
        // processDraw ajustará el costo real al conocer el número total de comentarios.
        // El backend de refundFailedRun devolverá el saldo si el sorteo falla.
        try {
          await deductCoinsFromWallet(uid, 1, false);
          costInCoins = 1; // mínimo reservado; se ajustará en processDraw
          paidWithDiamonds = true;
          enforce300Limit = false; // los diamantes levantan el límite de 300
        } catch (deductErr) {
          if (lockAcquired) {
            await db.collection('locks').doc(uid).delete().catch(e => console.error('[extractComments] Error deleting lock:', e.message));
          }
          return sendError(res, 402, 'INSUFFICIENT_COINS');
        }
      } else {
        // Sin suscripción y sin diamantes: modo gratuito con límite de 300 comentarios
        costInCoins = 0;
        enforce300Limit = true;
        paidWithDiamonds = false;
      }
    }

    await db.collection('sorteos').doc(drawId).set({
      uid,
      userEmail: maskEmail(userEmail),
      url: encrypt(url),
      language,
      costInCoins,
      paidWithDiamonds,
      enforce300Limit,
      planAtStart: userPlan,
      drawId,
      apifyRunId: null,
      extractor: 'rapidapi',
      platform,
      creatorName: null,
      sessionDoc: sessionDocId || null,
      startedAt:   admin.firestore.FieldValue.serverTimestamp(),
      status:      'running',
      ip:          encrypt(clientIp2 || 'unknown'),
      country:     countryCode,
      _encrypted:  true,
      _encryptionVersion: 'aes-256-gcm-v1'
    });

    const extractedCreator = await fetchCreatorFromOembed(url, platform);

    await db.collection('sorteos').doc(drawId).update({
      creatorName: extractedCreator ? encrypt(extractedCreator) : null,
    }).catch(e => console.error('[extractComments] Error al actualizar creador:', e.message));

    console.log(`[extractComments] Sorteo iniciado drawId=${maskId(drawId)} para uid=${maskId(uid)}`);
    return res.status(200).json({ ok: true, runId: drawId });
  } catch (generalErr) {
    console.error('[extractComments] General error:', generalErr);
    await releaseSessionLease(drawId).catch(e => console.error('[extractComments] Error al liberar lease:', e.message));
    if (lockAcquired) {
      await db.collection('locks').doc(uid).delete().catch(e => console.error('[extractComments] Error deleting lock:', e.message));
    }
    return sendError(res, 500, generalErr);
  }
};

module.exports = (req, res) => {
  runSecureHandler(req, res, { requireJson: true }, () => handler(req, res));
};
