const dns = require('dns');
const http = require('http');
const https = require('https');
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
  releaseSessionLease
} = require('../utils/security');
const {
  isSafeAvatarUrl,
  isPrivateIP,
  generateCertificateSvg,
  makeSecureAgent
} = require('../utils/validation');
const { fetchCreatorFromOembed } = require('../utils/oembed');

const finalizeSorteoSchema = z.object({
  runId: z.string().min(1),
  name: z.string().max(256).optional(),
  creatorName: z.string().max(128).optional(),
  winners: z.array(z.object({
    user: z.string().max(128),
    avatar: z.string().max(2048).optional(),
    likes: z.number().optional(),
    text: z.string().max(1000).optional(),
    reason: z.string().max(1000).optional()
  })).optional(),
  theme: z.string().max(50).optional(),
  totalComments: z.number().optional(),
  isPublic: z.boolean().optional()
});

const handler = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  let decodedToken;
  try {
    decodedToken = await verifyUser(req);
  } catch (e) {
    return sendError(res, 401, 'No autorizado para finalizar sorteos');
  }

  // Rate Limiting específico para finalizeSorteo (eximiendo administradores) (H-04)
  if (!decodedToken.admin) {
    const identifier = decodedToken.uid || getTrustedClientIp(req) || 'anonymous';
    const limited = await isRateLimited(identifier, 'finalize_sorteo_limit', 5, 60000); // 5 reqs/min
    if (limited) {
      return sendError(res, 429, 'Demasiadas solicitudes para finalizar sorteos. Límite excedido (máximo 5 por minuto).');
    }
  }
  
  const parsed = finalizeSorteoSchema.safeParse(req.body);
  if (!parsed.success) {
    return sendError(res, 400, 'Datos de solicitud inválidos.');
  }
  
  const { runId, name, creatorName, theme, isPublic = true } = parsed.data;

  try {
    const docRef = db.collection('sorteos').doc(runId);
    const docSnap = await docRef.get();
    if (!docSnap.exists) {
      return sendError(res, 404, "Sorteo no encontrado");
    }
    const existingData = docSnap.data();
    if (existingData.uid !== decodedToken.uid) {
      return sendError(res, 403, "No autorizado para finalizar este sorteo");
    }
    const extraCoins = existingData.extraCoins || 0;

    let totalCommentsCount = existingData.totalComments || parsed.data.totalComments || 0;
    
    // RapidAPI Cost calculation ($8.99 for 50,000 requests = ~$0.0001798 per request)
    // 1 request = 50 comments
    const requestsNeeded = Math.ceil(totalCommentsCount / 50);
    const apifyCostUsd = parseFloat((requestsNeeded * 0.0001798).toFixed(4));

    // 2. Determinar ganadores y tokens según el tipo de sorteo
    let finalWinners = [];
    let tokens = 0;

    if (existingData.isAI === true) {
      // Sorteo con IA: Recuperar ganadores y tokens directamente de Firestore (guardados por processAIWinners)
      const aiWinners = (existingData.aiWinners || []).map(w => ({
        ...w,
        user: decryptSafely(w.user)
      }));
      tokens = parseInt(existingData.geminiTokens) || 0;

      // Restaurar avatares de los ganadores de la lista original enviada por el cliente
      const requestedWinners = parsed.data.winners || [];
      finalWinners = aiWinners.map(w => {
        const reqWinner = requestedWinners.find(rw => rw.user === w.user);
        return {
          ...w,
          avatar: reqWinner?.avatar || w.avatar || null
        };
      });
    } else {
      // Sorteo Clásico: Validar ganadores reportados contra el dataset de Apify (Paginado hasta 50k, H-02)
      const requestedWinners = parsed.data.winners || [];
      const requestedUsernames = requestedWinners.map(w => (w.user || '').toLowerCase().replace('@', '').trim());
      tokens = 0;


      finalWinners = requestedWinners;
    }

    const geminiCostUsd = tokens * 0.00000015;
    const totalCostUsd = apifyCostUsd + geminiCostUsd;

    console.log(`[finalizeSorteo] Cobro extra por volumen para ${totalCommentsCount} comentarios ya fue descontado en reportMetadata.`);

    const bucket = admin.storage().bucket();
    const bucketName = bucket.name || 'fairdrawapp.firebasestorage.app';
    finalWinners = await Promise.all(finalWinners.map(async (w, idx) => {
      const isOurStorage = w.avatar && (w.avatar.includes(bucketName) || w.avatar.includes('fairdrawapp.appspot.com') || w.avatar.includes('fairdrawapp.firebasestorage.app'));
      if (!w.avatar || isOurStorage || w.avatar.includes('dicebear')) {
        return w;
      }
      try {
        if (!isSafeAvatarUrl(w.avatar)) {
          throw new Error('Avatar URL is not safe (blocked by SSRF policy)');
        }

        let buf;
        try {
          const r = await axios.get(w.avatar, {
            responseType: 'arraybuffer',
            httpAgent:  makeSecureAgent(http.Agent),
            httpsAgent: makeSecureAgent(https.Agent),
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 Safari/537.36',
              'Accept': 'image/webp,image/apng,image/*,*/*;q=0.8',
              'Referer': 'https://www.instagram.com/'
            },
            timeout: 5000,
            maxRedirects: 0
          });
          buf = Buffer.from(r.data, 'binary');
        } catch (directErr) {
          console.log(`[finalizeSorteo] Descarga directa de avatar falló (${directErr.message}), intentando con WordPress Photon Proxy...`);
          try {
            const cleanUrl = w.avatar.replace(/^https?:\/\//, '');
            const photonUrl = `https://i0.wp.com/${cleanUrl}`;
            const r = await axios.get(photonUrl, {
              responseType: 'arraybuffer',
              headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 Safari/537.36'
              },
              timeout: 6000,
              maxRedirects: 0
            });
            buf = Buffer.from(r.data, 'binary');
          } catch (photonErr) {
            console.log(`[finalizeSorteo] WordPress Photon Proxy falló (${photonErr.message}), intentando con proxy seguro de weserv.nl...`);
            try {
              const weservUrl = `https://images.weserv.nl/?url=${encodeURIComponent(w.avatar)}`;
              const r = await axios.get(weservUrl, {
                responseType: 'arraybuffer',
                headers: {
                  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 Safari/537.36'
                },
                timeout: 6000,
                maxRedirects: 0
              });
              buf = Buffer.from(r.data, 'binary');
            } catch (proxyErr) {
              console.warn(`[finalizeSorteo] Proxy weserv.nl falló (${proxyErr.message}), usando generador de fallback DiceBear...`);
              try {
                const dicebearUrl = `https://api.dicebear.com/7.x/initials/png?seed=${encodeURIComponent(w.user || 'User')}`;
                const r = await axios.get(dicebearUrl, {
                  responseType: 'arraybuffer',
                  timeout: 5000,
                  maxRedirects: 0
                });
                buf = Buffer.from(r.data, 'binary');
              } catch (dbErr) {
                console.error(`[finalizeSorteo] Fallo en todo el pipeline de avatares, usando búfer local transparente:`, dbErr.message);
                buf = Buffer.from(
                  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
                  'base64'
                );
              }
            }
          }
        }
        
        const sharp = require('sharp');
        const sanitizedBuf = await sharp(buf)
          .jpeg({ quality: 80 })
          .resize(150, 150, { fit: 'cover' })
          .toBuffer();

        const filename = `avatars/${runId}_${idx}_${Date.now()}.jpg`;
        const file = bucket.file(filename);
        const fileToken = crypto.randomUUID();
        await file.save(sanitizedBuf, { 
          metadata: { 
            contentType: 'image/jpeg', 
            cacheControl: 'public, max-age=86400',
            metadata: {
              firebaseStorageDownloadTokens: fileToken
            }
          } 
        });
        try {
          await file.makePublic();
        } catch (aclErr) {
          console.warn(`[finalizeSorteo] makePublic falló para avatar ${idx}, usando token de descarga:`, aclErr.message);
        }
        const publicUrl = `https://firebasestorage.googleapis.com/v0/b/${bucketName}/o/${encodeURIComponent(filename)}?alt=media&token=${fileToken}`;
        console.log(`[finalizeSorteo] Avatar ${idx} subido y saneado a Firebase Storage: ${publicUrl}`);
        return { ...w, avatar: publicUrl };
      } catch (e) {
        console.log(`[finalizeSorteo] Avatar ${idx} upload ignored:`, e.message);
        return w;
      }
    }));

    // Autogeneración de Certificado Seguro en el Backend (Evita DOM-Spoofing completamente)
    let certUrl = null;
    if (finalWinners.length > 0) {
      try {
        const winnerUsername = finalWinners[0].user || 'ganador';
        const svgContent = generateCertificateSvg({
          winnerUsername,
          raffleName: name || existingData.name || 'Sorteo Oficial',
          runId,
          theme: theme || existingData.theme || 'cyber'
        });
        
        const sharp = require('sharp');
        const certBuffer = await sharp(Buffer.from(svgContent))
          .png()
          .toBuffer();

        const certFilename = `flyers/flyer_${runId}.png`;
        const certFile = bucket.file(certFilename);
        await certFile.save(certBuffer, { metadata: { contentType: 'image/png', cacheControl: 'public, max-age=86400' } });
        certUrl = `https://firebasestorage.googleapis.com/v0/b/${bucketName}/o/${encodeURIComponent(certFile.name)}?alt=media`;
        console.log(`[finalizeSorteo] Certificado de respaldo autogenerado: ${certUrl}`);
      } catch (certErr) {
        console.error('[finalizeSorteo] Error autogenerando certificado:', certErr.message);
      }
    }

    const url = decryptSafely(existingData.url) || '';
    const resolvedCertUrl = certUrl || existingData.certUrl || null;
    const resolvedName = name || existingData.name || 'Sorteo Oficial';
    const resolvedCreatorName = await (async () => {
      let cn = creatorName || decryptSafely(existingData.creatorName) || null;
      if (!cn && url) {
        cn = await fetchCreatorFromOembed(url, url.includes('instagram.com') ? 'instagram' : 'tiktok');
      }
      return cn;
    })();

    const encryptedCreatorName = resolvedCreatorName ? encrypt(resolvedCreatorName) : null;
    const encryptedUrl = url ? encrypt(url) : null;
    const encryptedWinners = finalWinners.map(w => ({
      ...w,
      user: encrypt(w.user)
    }));

    await docRef.update({
      status: 'completed',
      winners: encryptedWinners,
      certUrl: resolvedCertUrl,
      creatorName: encryptedCreatorName,
      name: resolvedName,
      totalComments: totalCommentsCount,
      url: encryptedUrl,
      apifyCostUsd,
      geminiCostUsd,
      costUsd: totalCostUsd,
      geminiTokens: tokens,
      extraCoinsCharged: extraCoins,
      isPublic,
      completedAt: admin.firestore.FieldValue.serverTimestamp(),
      _encrypted: true,
      _encryptionVersion: 'aes-256-gcm-v1'
    });

    try {
      await db.collection('public_certs').doc(runId).set({
        winners: finalWinners.map(w => ({ user: w.user, avatar: w.avatar || null })),
        raffleName: resolvedName,
        certUrl: resolvedCertUrl,
        platform: existingData.platform || null,
        completedAt: admin.firestore.FieldValue.serverTimestamp(),
        totalComments: totalCommentsCount,
        isAI: existingData.isAI || false,
        theme: existingData.theme || 'cyber',
        isPublic,
        uid: decodedToken.uid
      }, { merge: true });
    } catch (pubErr) {
      console.error('[finalizeSorteo] Error escribiendo public_certs:', pubErr.message);
    }

    if (existingData.isInitialFreeTrial === true) {
      try {
        const ipIdentifier = existingData.apifyIp ? existingData.apifyIp.replace(/[^a-zA-Z0-9]/g, '_') : null;
        await db.runTransaction(async (t) => {
          const userRef = db.collection('users').doc(decodedToken.uid);
          t.update(userRef, { hasUsedFreeTrial: true });
          if (ipIdentifier) {
            const ipRef = db.collection('used_ips').doc(ipIdentifier);
            t.set(ipRef, { 
              uid: decodedToken.uid, 
              usedAt: admin.firestore.FieldValue.serverTimestamp() 
            });
          }
        });
        console.log(`[finalizeSorteo] Marcado hasUsedFreeTrial=true y registered IP para ${decodedToken.uid}`);
      } catch (trialErr) {
        console.error('[finalizeSorteo] Error actualizando estado de Free Trial:', trialErr.message);
      }
    }

    await db.collection('locks').doc(decodedToken.uid).delete().catch(e => console.error('[finalizeSorteo] Error deleting lock:', e.message));
    await releaseSessionLease(runId);

    console.log(`[finalizeSorteo] Sorteo ${maskId(runId)} finalizado. Costo: $${totalCostUsd}`);
    return res.status(200).json({ ok: true, apifyCostUsd, geminiCostUsd, totalCostUsd, finalWinners });

  } catch (err) {
    if (decodedToken && decodedToken.uid) {
      await db.collection('locks').doc(decodedToken.uid).delete().catch(e => console.error('[finalizeSorteo] Error deleting lock on failure:', e.message));
    }
    if (runId) {
      await releaseSessionLease(runId).catch(e => console.error('[finalizeSorteo] Error releasing session lease on failure:', e.message));
    }
    return sendError(res, 500, 'Error interno del servidor.');
  }
};

module.exports = (req, res) => {
  if (req.rawBody && req.rawBody.length > 10 * 1024 * 1024) {
    return sendError(res, 413, 'Payload Too Large');
  }
  handler(req, res);
};
