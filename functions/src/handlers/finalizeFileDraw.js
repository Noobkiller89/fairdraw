const { z } = require('zod');
const { admin, db } = require('../config/init');
const {
  encrypt,
  decryptSafely,
  sendError,
  isRateLimited,
  getTrustedClientIp,
  verifyUser,
  maskId
} = require('../utils/security');
const { hasActiveSubscription } = require('../utils/billing');
const { generateCertificateSvg } = require('../utils/validation');
const crypto = require('crypto');

const finalizeFileDrawSchema = z.object({
  runId: z.string().min(1).refine(val => val.startsWith('file_'), {
    message: "Solo se permiten sorteos locales (debe iniciar con file_)"
  }),
  name: z.string().max(256).optional(),
  winners: z.array(z.object({
    user: z.string().max(256),
    avatar: z.string().max(2048).optional(),
    text: z.string().max(5000).optional(),
    reason: z.string().max(5000).optional()
  })).min(1).max(50),
  theme: z.string().max(50).optional(),
  totalComments: z.number().optional(),
  isPublic: z.boolean().optional(),
  geminiTokens: z.number().optional()
});

const handler = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  let decodedToken;
  try {
    decodedToken = await verifyUser(req);
  } catch (e) {
    return sendError(res, 401, 'No autorizado para finalizar sorteos');
  }

  // Rate Limiting (eximiendo admins)
  if (!decodedToken.admin) {
    const identifier = decodedToken.uid || getTrustedClientIp(req) || 'anonymous';
    const limited = await isRateLimited(identifier, 'finalize_file_draw_limit', 5, 60000); // 5 reqs/min
    if (limited) {
      return sendError(res, 429, 'Demasiadas solicitudes para finalizar sorteos locales. Límite excedido.');
    }
  }

  // Suscripción Activa
  let isSubscribed = false;
  try {
    const userSnap = await db.collection('users').doc(decodedToken.uid).get();
    if (userSnap.exists && hasActiveSubscription(userSnap.data())) {
      isSubscribed = true;
    }
  } catch (err) {
    console.error('[finalizeFileDraw] Error verificando suscripción:', err.message);
  }

  if (!decodedToken.admin && !isSubscribed) {
    return sendError(res, 403, 'Se requiere una suscripción activa para usar sorteos por archivo.');
  }

  const parsed = finalizeFileDrawSchema.safeParse(req.body);
  if (!parsed.success) {
    return sendError(res, 400, 'Datos de solicitud inválidos o texto demasiado largo.');
  }

  const { runId, name, winners, theme, totalComments, isPublic = true, geminiTokens = 0 } = parsed.data;

  // Bloqueo Anti-Concurrencia (Lock)
  const lockRef = db.collection('locks').doc(`filedraw_${decodedToken.uid}`);
  try {
    await db.runTransaction(async (t) => {
      const lockDoc = await t.get(lockRef);
      if (lockDoc.exists) {
        if (Date.now() - lockDoc.data().timestamp < 30000) {
          throw new Error('lock_active');
        }
      }
      t.set(lockRef, { timestamp: Date.now(), runId });
    });
  } catch (e) {
    if (e.message === 'lock_active') {
      return sendError(res, 409, 'Ya hay una finalización en progreso.');
    }
    console.error('[finalizeFileDraw] Error adquiriendo lock:', e.message);
  }

  try {
    const docRef = db.collection('sorteos').doc(runId);
    const docSnap = await docRef.get();
    
    // Si ya existe y está completado por el mismo usuario, devolvemos el certUrl (Idempotencia)
    if (docSnap.exists) {
      const existingData = docSnap.data();
      if (existingData.uid !== decodedToken.uid) {
        throw new Error('No autorizado para modificar este sorteo');
      }
      if (existingData.status === 'completed') {
        await lockRef.delete().catch(() => {});
        return res.status(200).json({ 
          ok: true, 
          certUrl: existingData.certUrl,
          finalWinners: existingData.winners?.map(w => ({ ...w, user: decryptSafely(w.user) })) || []
        });
      }
    }

    // Autogeneración de Certificado (igual que finalizeSorteo)
    let certUrl = null;
    const bucketName = admin.storage().bucket().name;
    const bucket = admin.storage().bucket();
    
    if (winners.length > 0) {
      try {
        const winnerUsername = winners[0].user || 'ganador';
        const svgContent = generateCertificateSvg({
          winnerUsername,
          raffleName: name || 'Sorteo por Archivo',
          runId,
          theme: theme || 'cyber'
        });
        
        const sharp = require('sharp');
        const certBuffer = await sharp(Buffer.from(svgContent)).png().toBuffer();

        const certFilename = `flyers/flyer_${runId}.png`;
        const certFile = bucket.file(certFilename);
        await certFile.save(certBuffer, { metadata: { contentType: 'image/png', cacheControl: 'public, max-age=86400' } });
        certUrl = `https://firebasestorage.googleapis.com/v0/b/${bucketName}/o/${encodeURIComponent(certFile.name)}?alt=media`;
        console.log(`[finalizeFileDraw] Certificado generado: ${certUrl}`);
      } catch (certErr) {
        console.error('[finalizeFileDraw] Error autogenerando certificado:', certErr.message);
      }
    }

    const encryptedWinners = winners.map(w => ({
      ...w,
      user: encrypt(w.user)
    }));
    
    const resolvedName = name || 'Sorteo por Archivo';

    // Crear o actualizar documento principal en sorteos
    await docRef.set({
      uid: decodedToken.uid,
      platform: 'file',
      status: 'completed',
      winners: encryptedWinners,
      certUrl: certUrl,
      creatorName: encrypt('Local CSV/Excel'),
      name: resolvedName,
      totalComments: totalComments || 0,
      url: encrypt('file://local'),
      apifyCostUsd: 0, // No apify cost
      costUsd: 0,
      geminiTokens: geminiTokens,
      isAI: geminiTokens > 0,
      isPublic,
      completedAt: admin.firestore.FieldValue.serverTimestamp(),
      createdAt: docSnap.exists ? docSnap.data().createdAt : admin.firestore.FieldValue.serverTimestamp(),
      startedAt: docSnap.exists ? (docSnap.data().startedAt || admin.firestore.FieldValue.serverTimestamp()) : admin.firestore.FieldValue.serverTimestamp(),
      _encrypted: true,
      _encryptionVersion: 'aes-256-gcm-v1'
    }, { merge: true });

    // Actualizar certificado público
    try {
      await db.collection('public_certs').doc(runId).set({
        winners: winners.map(w => ({ user: w.user, avatar: w.avatar || null })),
        raffleName: resolvedName,
        certUrl: certUrl,
        platform: 'file',
        completedAt: admin.firestore.FieldValue.serverTimestamp(),
        totalComments: totalComments || 0,
        isAI: geminiTokens > 0,
        theme: theme || 'cyber',
        isPublic,
        uid: decodedToken.uid
      }, { merge: true });
    } catch (pubErr) {
      console.error('[finalizeFileDraw] Error escribiendo public_certs:', pubErr.message);
    }

    await lockRef.delete().catch(() => {});

    console.log(`[finalizeFileDraw] Sorteo local ${maskId(runId)} finalizado por ${decodedToken.uid}`);
    return res.status(200).json({ 
      ok: true, 
      finalWinners: winners,
      certUrl
    });

  } catch (err) {
    await lockRef.delete().catch(() => {});
    console.error(`[finalizeFileDraw] Error: ${err.message}`);
    return sendError(res, 500, err.message || 'Error interno al finalizar el sorteo local');
  }
};

module.exports = handler;
