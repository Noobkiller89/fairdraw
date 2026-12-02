const axios = require('axios');
const crypto = require('crypto');
const { z } = require('zod');
const { admin, db } = require('../config/init');

const {
  getTrustedClientIp,
  timingSafeCompare,
  maskId,
  writeAuditLog,
  verifyUser,
  verifyAdminStatus,
  sendError,
  runSecureHandler,
  isRateLimited,
  releaseSessionLease,
  encrypt
} = require('../utils/security');
const {
  calculateExtraCoins,
  hasActiveSubscription,
  getPlanCommentLimit,
  consolidateBatches,
  addCoinsToWallet,
  deductCoinsFromWallet
} = require('../utils/billing');

// ─── Esquemas de Validación de Entrada ───
const spendCoinSchema = z.object({
  runId: z.string().min(1),
  winnerUsername: z.string().min(1).max(128).optional()
});

const refundFailedRunSchema = z.object({
  runId: z.string().min(1)
});

// ─── HANDLERS ───



const confirmDraw = (req, res) => {
  runSecureHandler(req, res, { requireJson: true }, async () => {
    if (req.method !== 'POST') return sendError(res, 405, 'Method Not Allowed');

    let uid;
    try {
      const decoded = await verifyUser(req);
      uid = decoded.uid;
    } catch {
      return sendError(res, 401, 'Unauthorized');
    }

    const { drawId } = req.body;
    if (!drawId) return sendError(res, 400, 'drawId requerido');

    try {
      const drawRef = db.collection('sorteos').doc(drawId);
      
      await db.runTransaction(async (tx) => {
        const drawDoc = await tx.get(drawRef);
        if (!drawDoc.exists || drawDoc.data().uid !== uid) {
          throw new Error('NOT_FOUND_OR_UNAUTHORIZED');
        }
        
        const drawData = drawDoc.data();
        if (drawData.status !== 'pending_confirmation') {
          throw new Error(`INVALID_STATUS: ${drawData.status}`);
        }
        
        tx.update(drawRef, {
          status: 'running',
          confirmedAt: admin.firestore.FieldValue.serverTimestamp()
        });
      });

      console.log(`[confirmDraw] Sorteo ${maskId(drawId)} confirmado por usuario.`);
      return res.status(200).json({ ok: true });
    } catch (err) {
      if (err.message === 'NOT_FOUND_OR_UNAUTHORIZED') {
        return sendError(res, 403, 'Sorteo no pertenece al usuario o no existe');
      }
      if (err.message.startsWith('INVALID_STATUS')) {
        return sendError(res, 400, `El sorteo no está en estado de confirmación. ${err.message}`);
      }
      return sendError(res, 500, 'Error interno del servidor.');
    }
  });
};

const cancelDraw = (req, res) => {
  runSecureHandler(req, res, { requireJson: true }, async () => {
    if (req.method !== 'POST') return sendError(res, 405, 'Method Not Allowed');

    let uid;
    let decoded;
    try {
      decoded = await verifyUser(req);
      uid = decoded.uid;
    } catch {
      return sendError(res, 401, 'Unauthorized');
    }

    const { drawId } = req.body;
    if (!drawId) return sendError(res, 400, 'drawId requerido');

    try {
      const drawRef = db.collection('sorteos').doc(drawId);
      const isAdminUser = decoded.admin === true && (await verifyAdminStatus(uid));

      await db.runTransaction(async (tx) => {
        const freshSnap = await tx.get(drawRef);
        if (!freshSnap.exists || freshSnap.data().uid !== uid) {
          throw new Error('NOT_FOUND_OR_UNAUTHORIZED');
        }

        const freshData = freshSnap.data();
        if (freshData.status !== 'pending_confirmation' && freshData.status !== 'running') {
          throw new Error(`INVALID_STATUS: ${freshData.status}`);
        }

        tx.update(drawRef, {
          status: 'failed',
          failReason: 'canceled_by_user',
          canceledAt: admin.firestore.FieldValue.serverTimestamp()
        });

        if (!isAdminUser) {
          tx.set(db.collection('users').doc(uid), {
            totalSorteos: admin.firestore.FieldValue.increment(-1)
          }, { merge: true });
        }
      });

      await db.collection('locks').doc(uid).delete().catch(e => console.error('[cancelDraw] Error deleting lock:', e.message));
      await releaseSessionLease(drawId);

      console.log(`[cancelDraw] Sorteo ${maskId(drawId)} cancelado por el usuario. Reembolsado.`);
      return res.status(200).json({ ok: true });
    } catch (err) {
      if (err.message === 'NOT_FOUND_OR_UNAUTHORIZED') {
        return sendError(res, 403, 'Sorteo no pertenece al usuario o no existe');
      }
      if (err.message.startsWith('INVALID_STATUS')) {
        return sendError(res, 400, 'El sorteo no se puede cancelar en este estado.');
      }
      return sendError(res, 500, 'Error interno del servidor.');
    }
  });
};

const spendCoin = (req, res) => {
  runSecureHandler(req, res, { requireJson: true }, async () => {
    if (req.method !== 'POST') return sendError(res, 405, 'Method Not Allowed');

    const parsed = spendCoinSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(res, 400, 'Datos de solicitud inválidos.');
    }

    let uid;
    try {
      const decoded = await verifyUser(req);
      uid = decoded.uid;
    } catch {
      return sendError(res, 401, 'Unauthorized');
    }

    const { runId, winnerUsername } = req.body;
    if (!runId) return sendError(res, 400, 'runId (drawId) requerido');

    try {
      const docRef = db.collection('sorteos').doc(runId);
      const userRef = db.collection('users').doc(uid);

      await db.runTransaction(async (tx) => {
        const drawSnap = await tx.get(docRef);
        if (!drawSnap.exists || drawSnap.data().uid !== uid) {
          throw new Error('NOT_FOUND_OR_UNAUTHORIZED');
        }

        const drawData = drawSnap.data();
        const totalComments = drawData.totalComments || 0;

        if (totalComments <= 300) {
          console.log(`[spendCoin] Sorteo ${maskId(runId)} es gratis permanente (<=300 comentarios) para uid=${maskId(uid)}`);
        } else if (drawData.isFreeDraw === true) {
          const now = new Date();
          const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
          const userSnap = await tx.get(userRef);
          const uData = userSnap.exists ? userSnap.data() : {};
          const isCurrentMonth = uData.freeDrawsMonth === currentMonth;
          tx.set(userRef, {
            freeDrawsMonth: currentMonth,
            freeDrawsCount: isCurrentMonth ? (uData.freeDrawsCount || 0) + 1 : 1
          }, { merge: true });
          console.log(`[spendCoin] Consumed monthly free draw for uid=${maskId(uid)} (${isCurrentMonth ? (uData.freeDrawsCount || 0) + 1 : 1}/30)`);
        }

        tx.update(docRef, {
          status:          'completed',
          completedAt:     admin.firestore.FieldValue.serverTimestamp(),
          winners:         winnerUsername ? [{ user: encrypt(winnerUsername), reason: 'Selección aleatoria' }] : [],
          _encrypted:      true,
          _encryptionVersion: 'aes-256-gcm-v1'
        });
      });

      console.log(`[spendCoin/logWinner] Sorteo ${maskId(runId)} registrado como completado para uid=${maskId(uid)}`);
      return res.status(200).json({ ok: true });

    } catch (err) {
      if (err.message === 'NOT_FOUND_OR_UNAUTHORIZED') {
        return sendError(res, 403, 'Sorteo no pertenece al usuario o no existe');
      }
      console.error('[spendCoin] Error:', err.message);
      return sendError(res, 500, 'Error interno del servidor.');
    }
  });
};

const refundFailedRun = (req, res) => {
  runSecureHandler(req, res, { requireJson: true }, async () => {
    if (req.method !== 'POST') return sendError(res, 405, 'Method Not Allowed');

    const parsed = refundFailedRunSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(res, 400, 'Datos de solicitud inválidos.');
    }

    let uid;
    let decoded;
    try {
      decoded = await verifyUser(req);
      uid = decoded.uid;
    } catch {
      return sendError(res, 401, 'Unauthorized');
    }

    const { runId } = req.body;
    if (!runId) return sendError(res, 400, 'runId (drawId) requerido para reembolso');

    try {
      const docRef = db.collection('sorteos').doc(runId);
      const docSnap = await docRef.get();

      if (!docSnap.exists || docSnap.data().uid !== uid) {
        return sendError(res, 404, 'Sorteo no encontrado');
      }
      
      const sorteoRef = docRef;
      const sorteoData = docSnap.data();

      if (sorteoData.status === 'refunded' || sorteoData.status === 'completed') {
        return res.status(200).json({ ok: true, msg: 'Ya procesado anteriormente' });
      }

      let isFailed = false;

      if (sorteoData.status === 'failed') {
        isFailed = true;
      } else {
        return res.status(400).json({ ok: false, error: `Sorteo en estado ${sorteoData.status}, no elegible.` });
      }

      if (isFailed) {
        let alreadyRefunded = false;
        await db.runTransaction(async (tx) => {
          const freshSnap = await tx.get(sorteoRef);
          const freshData = freshSnap.data();
          if (freshData.status === 'refunded' || freshData.status === 'completed') {
            alreadyRefunded = true;
            return;
          }
          
          tx.update(sorteoRef, {
            status: 'refunded',
            refundedAt: admin.firestore.FieldValue.serverTimestamp(),
          });
          
          const isDbAdmin = decoded.admin === true && (await verifyAdminStatus(uid));
          if (!isDbAdmin) {
            const refundAmount = freshData.requiredCoins || 0;
            if (refundAmount > 0) {
              const userRef = db.collection('users').doc(uid);
              const userSnap = await tx.get(userRef);
              const userData = userSnap.exists ? userSnap.data() : {};
              
              let coinBatches = userData.coinBatches || [];
              const expiresAt = admin.firestore.Timestamp.fromDate(new Date(Date.now() + 365*24*60*60*1000));
              coinBatches.push({ amount: refundAmount, expiresAt });
              const consolidated = consolidateBatches(coinBatches);
              const validCoins = consolidated.reduce((acc, b) => acc + b.amount, 0);

              tx.set(userRef, {
                coins: validCoins,
                coinBatches: consolidated,
                totalSorteos: admin.firestore.FieldValue.increment(-1)
              }, { merge: true });
            } else {
              tx.set(db.collection('users').doc(uid), {
                totalSorteos: admin.firestore.FieldValue.increment(-1)
              }, { merge: true });
            }
          }
        });

        if (alreadyRefunded) {
          return res.status(200).json({ ok: true, msg: 'Ya procesado anteriormente o no elegible.' });
        }

        await db.collection('locks').doc(uid).delete().catch(e => console.error('[refundFailedRun] Error deleting lock:', e.message));
        await releaseSessionLease(runId);

        console.log(`[refundFailedRun] Reembolso ejecutado para uid=${maskId(uid)}, drawId=${maskId(runId)}`);
        return res.status(200).json({ ok: true, refunded: true });
      }

      return res.status(400).json({ ok: false, error: `Run en estado no elegible para reembolso.` });
    } catch (err) {
      return sendError(res, 500, 'Error interno del servidor.');
    }
  });
};

const cleanupStuckRuns = async (event) => {
  // 10 minutos: umbral para detectar sorteos sin actividad reciente
  const tenMinutesAgo = new Date(Date.now() - 10 * 60000);
  // 30 minutos: red de seguridad para sorteos muy viejos sin campo lastProgressAt (legado)
  const thirtyMinutesAgo = new Date(Date.now() - 30 * 60000);
  
  try {
    const pProcessing = db.collection('sorteos')
      .where('status', '==', 'processing')
      .where('startedAt', '<=', tenMinutesAgo)
      .get();
      
    const pRunning = db.collection('sorteos')
      .where('status', '==', 'running')
      .where('startedAt', '<=', tenMinutesAgo)
      .get();

    const [snapProcessing, snapRunning] = await Promise.all([pProcessing, pRunning]);
    const docs = [...snapProcessing.docs, ...snapRunning.docs];
      
    if (docs.length > 0) {
      console.log(`[cleanupStuckRuns] Revisando ${docs.length} sorteos activos con más de 10 minutos...`);
      for (const doc of docs) {
        const runId = doc.id;
        try {
          await db.runTransaction(async (tx) => {
            const runSnap = await tx.get(doc.ref);
            if (!runSnap.exists) return;
            const runData = runSnap.data();
            if (runData.status !== 'processing' && runData.status !== 'running') {
              return;
            }

            // PROTECCIÓN: Si el sorteo tiene un heartbeat reciente (lastProgressAt),
            // significa que está avanzando activamente. No lo matamos.
            if (runData.lastProgressAt) {
              const lastProgress = runData.lastProgressAt.toDate();
              if (Date.now() - lastProgress.getTime() < 10 * 60 * 1000) {
                console.log(`[cleanupStuckRuns] Sorteo ${runId} avanza activamente (heartbeat reciente). Omitiendo.`);
                return;
              }
            } else {
              // Sin lastProgressAt (sorteo legado): usar umbral de 30 min como antes
              const startedAt = runData.startedAt?.toDate?.() || new Date(0);
              if (startedAt > thirtyMinutesAgo) {
                console.log(`[cleanupStuckRuns] Sorteo legado ${runId} tiene menos de 30 min. Omitiendo.`);
                return;
              }
            }

            tx.update(doc.ref, {
              status: 'partially_scraped',
              error: 'Timeout de extracción superado. Sorteo pausado automáticamente para proteger el progreso.',
              updatedAt: admin.firestore.FieldValue.serverTimestamp()
            });
          });
          
          const uid = doc.data().uid;
          await db.collection('locks').doc(uid).delete().catch(e => console.error('[cleanupStuckRuns] Error deleting lock:', e.message));
          await releaseSessionLease(runId);

          console.log(`[cleanupStuckRuns] ✅ Sorteo ${runId} pausado por inactividad (sin heartbeat).`);
        } catch (txErr) {
          console.error(`[cleanupStuckRuns] Error procesando sorteo ${runId}:`, txErr.message);
        }
      }
    } else {
      console.log('[cleanupStuckRuns] No hay sorteos atascados.');
    }
  } catch (err) {
    console.error('[cleanupStuckRuns] Error procesando sorteos atascados:', err.message);
  }

  try {
    const now = Date.now();
    const expiredLocksSnap = await db.collection('locks')
      .where('expiresAt', '<=', now)
      .get();

    if (!expiredLocksSnap.empty) {
      console.log(`[cleanupStuckRuns] Se encontraron ${expiredLocksSnap.docs.length} locks expirados. Iniciando limpieza...`);
      for (const doc of expiredLocksSnap.docs) {
        await doc.ref.delete();
      }
    }
  } catch (lockCleanupErr) {
    console.error('[cleanupStuckRuns] Error al limpiar locks huérfanos:', lockCleanupErr.message);
  }

  try {
    const rateLimitedSnap = await db.collection('sessions/instagram/pool')
      .where('status', '==', 'rate_limited')
      .get();
      
    const now = Date.now();
    for (const doc of rateLimitedSnap.docs) {
      const data = doc.data();
      const rateLimitedAt = data.rateLimitedAt?.toDate?.() || new Date(0);
      const cooldownMinutes = data.rateLimitCooldown || 30;
      const expireTime = rateLimitedAt.getTime() + cooldownMinutes * 60 * 1000;
      if (now >= expireTime) {
        await doc.ref.update({
          status: 'active',
          rateLimitedAt: null,
          rateLimitCooldown: null,
          updatedAt: admin.firestore.FieldValue.serverTimestamp()
        });
        console.log(`[cleanupStuckRuns] Restablecida sesión de rate_limited a active: ${doc.id}`);
      }
    }
  } catch (poolErr) {
    console.error('[cleanupStuckRuns] Error al restablecer sesiones rate_limited:', poolErr.message);
  }
};

module.exports = {
  confirmDraw,
  cancelDraw,
  spendCoin,
  refundFailedRun,
  cleanupStuckRuns
};
