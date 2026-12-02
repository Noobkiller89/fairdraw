
const crypto = require('crypto');
const { admin, db } = require('../config/init');
const { secrets, secretsPromise } = require('../config/secrets');
const {
  getTrustedClientIp,
  timingSafeCompare,
  maskId,
  maskEmail,
  writeAuditLog,
  verifyUser,
  verifyAdminStatus,
  sendError,
  runSecureHandler,
  isRateLimited,
  decryptSafely,
  getEncryptionKey
} = require('../utils/security');

// ─── HELPER: ENVIAR EMAIL DE BIENVENIDA ───
async function sendWelcomeEmail(toEmail, toName) {
  if (!toEmail) return;
  const brevoApiKey = secrets['BREVO_API_KEY'];

  if (!brevoApiKey) {
    console.warn('[Brevo Welcome Email] Skipping welcome email: BREVO_API_KEY is not configured in the environment.');
    return;
  }

  try {
    const payload = {
      templateId: 2,
      to: [
        {
          email: toEmail,
          name: toName || 'Usuario'
        }
      ]
    };

    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'Accept': 'application/json',
        'Content-Type': 'application/json',
        'api-key': brevoApiKey
      },
      body: JSON.stringify(payload)
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Brevo API Error ${response.status}: ${errText}`);
    }

    console.log(`[Brevo Welcome Email] Welcome email successfully sent to ${maskEmail(toEmail)} using template 2`);
  } catch (err) {
    let cleanMsg = err.message || '';
    if (brevoApiKey) {
      cleanMsg = cleanMsg.split(brevoApiKey).join('[REDACTED_API_KEY]');
    }
    console.error(`[Brevo Welcome Email] Error sending welcome email:`, cleanMsg);
  }
}

// ─── HANDLERS ───

const getUserSorteos = (req, res) => {
  runSecureHandler(req, res, { requireJson: false }, async () => {
    let uid;
    try {
      const decoded = await verifyUser(req);
      uid = decoded.uid;
    } catch {
      return sendError(res, 401, 'Unauthorized');
    }

    try {
      const limitVal = req.query.limit || req.body?.limit ? parseInt(req.query.limit || req.body.limit, 10) : null;
      let q = db.collection('sorteos')
        .where('uid', '==', uid)
        .orderBy('startedAt', 'desc');

      if (limitVal && limitVal > 0) {
        q = q.limit(limitVal);
      }

      const snap = await q.get();
      const sorteosList = [];

      snap.forEach(doc => {
        const data = doc.data();
        const decryptedUrl = decryptSafely(data.url);
        const decryptedCreatorName = decryptSafely(data.creatorName);
        
        let decryptedWinners = [];
        if (Array.isArray(data.winners)) {
          decryptedWinners = data.winners.map(w => ({
            ...w,
            user: decryptSafely(w.user)
          }));
        }

        let decryptedAiWinners = [];
        if (Array.isArray(data.aiWinners)) {
          decryptedAiWinners = data.aiWinners.map(w => ({
            ...w,
            user: decryptSafely(w.user)
          }));
        }

        sorteosList.push({
          id: doc.id,
          ...data,
          url: decryptedUrl,
          creatorName: decryptedCreatorName,
          winners: decryptedWinners,
          aiWinners: decryptedAiWinners
        });
      });

      return res.status(200).json({ ok: true, sorteos: sorteosList });
    } catch (err) {
      console.error('[getUserSorteos] Error listing user drawings:', err.message);
      return sendError(res, 500, 'Error interno del servidor.');
    }
  });
};

const onUserCreated = async (user) => {
  await secretsPromise;
  try {
    const docRef = db.collection('users').doc(user.uid);
    await docRef.set({
      email: user.email || null,
      name: user.displayName || null,
      coins: 0,
      totalSorteos: 0,
      createdAt: admin.firestore.FieldValue.serverTimestamp()
    }, { merge: true });
    console.log(`[onUserCreated] Usuario registrado en Firestore: ${maskId(user.uid)} (${maskEmail(user.email)})`);
  } catch (err) {
    console.error(`[onUserCreated] Error registrando usuario: ${err.message}`);
  }

  const email = user.email;
  const displayName = user.displayName;
  if (email) {
    console.log(`[onUserCreated] Triggering welcome email sending for ${maskEmail(email)}...`);
    await sendWelcomeEmail(email, displayName);
  } else {
    console.log(`[onUserCreated] User has no email, skipping welcome email.`);
  }
};

const onUserUpdated = async (change, context) => {
  const beforeData = change.before.data() || {};
  const afterData = change.after.data() || {};
  const beforeCoins = beforeData.coins !== undefined ? beforeData.coins : 0;
  const afterCoins = afterData.coins !== undefined ? afterData.coins : 0;

  if (beforeCoins !== afterCoins) {
    try {
      const uid = context.params.uid;
      await db.collection('admin_logs').add({
        action: 'coin_balance_changed',
        uid: uid,
        email: afterData.email || beforeData.email || 'unknown',
        beforeCoins: beforeCoins,
        afterCoins: afterCoins,
        difference: afterCoins - beforeCoins,
        timestamp: admin.firestore.FieldValue.serverTimestamp()
      });
      console.log(`[onUserUpdated] Logged coin balance change for ${maskId(uid)}: ${beforeCoins} -> ${afterCoins}`);
    } catch (err) {
      console.error('[onUserUpdated] Error writing audit log:', err.message);
    }
  }
};

const revokeTokens = (req, res) => {
  runSecureHandler(req, res, { requireAppCheck: false }, async () => {
    if (req.method !== 'POST') return sendError(res, 405, 'Method Not Allowed');

    let uid;
    try {
      const decoded = await verifyUser(req);
      uid = decoded.uid;
    } catch {
      return sendError(res, 401, 'Unauthorized');
    }

    try {
      await admin.auth().revokeRefreshTokens(uid);
      console.log(`[revokeTokens] Refresh tokens revoked successfully for uid=${maskId(uid)}`);
      await db.collection('users').doc(uid).collection('sessions').doc('active').delete().catch(() => {});
      res.setHeader('Clear-Site-Data', '"cache", "cookies", "storage"');
      return res.status(200).json({ ok: true, msg: 'Tokens revocados con éxito' });
    } catch (err) {
      console.error(`[revokeTokens] Error revoking tokens for uid=${maskId(uid)}:`, err.message);
      return sendError(res, 500, 'Error interno del servidor.');
    }
  });
};

const deleteAccount = (req, res) => {
  runSecureHandler(req, res, { requireJson: true }, async () => {
    if (req.method !== 'POST') return sendError(res, 405, 'Method Not Allowed');
    
    const { confirm } = req.body || {};
    if (confirm !== true) {
      return sendError(res, 400, 'Confirmation parameter required');
    }

    let uid;
    try {
      const decoded = await verifyUser(req);
      uid = decoded.uid;
    } catch {
      return sendError(res, 401, 'Unauthorized');
    }

    try {
      await admin.auth().deleteUser(uid);

      const sorteosSnap = await db.collection('sorteos').where('uid', '==', uid).get();
      const runIds = sorteosSnap.docs.map(doc => doc.id);
      if (runIds.length > 0) {
        try {
          const bucketName = 'fairdrawapp.firebasestorage.app';
          const bucket = admin.storage().bucket(bucketName);
          for (const runId of runIds) {
            try {
              await bucket.deleteFiles({ prefix: `flyers/flyer_${runId}` });
              await bucket.deleteFiles({ prefix: `avatars/${runId}` });
            } catch (storageErr) {
              console.warn(`[deleteAccount] Error no fatal limpiando Storage para runId=${runId}:`, storageErr.message);
            }
          }
        } catch (bucketErr) {
          console.error('[deleteAccount] Error inicializando bucket para purga:', bucketErr.message);
        }
      }

      const batch = db.batch();
      sorteosSnap.docs.forEach(doc => {
        batch.delete(doc.ref);
      });
      
      const paymentsSnap = await db.collection('payments').where('uid', '==', uid).get();
      paymentsSnap.docs.forEach(doc => {
        batch.delete(doc.ref);
      });

      batch.delete(db.collection('users').doc(uid));

      await batch.commit();

      console.log(`[deleteAccount] Cuenta purgada con éxito para uid=${maskId(uid)}`);
      return res.status(200).json({ ok: true });
    } catch (err) {
      console.error(`[deleteAccount] Error eliminando cuenta para uid=${maskId(uid)}:`, err.message);
      return sendError(res, 500, 'Error interno del servidor.');
    }
  });
};

const adminDeleteUser = (req, res) => {
  runSecureHandler(req, res, { requireJson: true, requireAppCheck: false }, async () => {
    if (req.method !== 'POST') return sendError(res, 405, 'Method Not Allowed');

    let callerUid, decoded;
    try {
      decoded = await verifyUser(req);
      callerUid = decoded.uid;
    } catch {
      return sendError(res, 401, 'Unauthorized');
    }

    const isDbAdmin = await verifyAdminStatus(callerUid);
    if (!decoded.admin || !isDbAdmin) {
      return sendError(res, 403, 'Forbidden — solo los administradores autorizados pueden eliminar usuarios');
    }

    const { targetUid } = req.body;
    if (!targetUid) {
      return sendError(res, 400, 'targetUid requerido');
    }

    if (targetUid === callerUid) {
      return sendError(res, 400, 'No puedes eliminar tu propia cuenta de administrador.');
    }

    try {
      try {
        await admin.auth().deleteUser(targetUid);
      } catch (authErr) {
        if (authErr.code !== 'auth/user-not-found') {
          console.error(`[adminDeleteUser] Error borrando de Auth:`, authErr.message);
          throw authErr;
        }
      }

      const sorteosSnap = await db.collection('sorteos').where('uid', '==', targetUid).get();
      const runIds = sorteosSnap.docs.map(doc => doc.id);
      if (runIds.length > 0) {
        try {
          const bucketName = 'fairdrawapp.firebasestorage.app';
          const bucket = admin.storage().bucket(bucketName);
          for (const runId of runIds) {
            try {
              await bucket.deleteFiles({ prefix: `flyers/flyer_${runId}` });
              await bucket.deleteFiles({ prefix: `avatars/${runId}` });
            } catch (storageErr) {
              console.warn(`[adminDeleteUser] Error no fatal limpiando Storage para runId=${runId}:`, storageErr.message);
            }
          }
        } catch (bucketErr) {
          console.error('[adminDeleteUser] Error inicializando bucket para purga:', bucketErr.message);
        }
      }

      const batch = db.batch();
      sorteosSnap.docs.forEach(doc => {
        batch.delete(doc.ref);
      });

      const paymentsSnap = await db.collection('payments').where('uid', '==', targetUid).get();
      paymentsSnap.docs.forEach(doc => {
        batch.delete(doc.ref);
      });

      batch.delete(db.collection('users').doc(targetUid));

      await batch.commit();

      await db.collection('admin_logs').add({
        action: 'admin_delete_user',
        adminUid: callerUid,
        adminEmail: decoded.email || '',
        targetUid,
        timestamp: admin.firestore.FieldValue.serverTimestamp()
      });

      console.log(`[adminDeleteUser] Cuenta del usuario ${targetUid} purgada por admin ${callerUid}`);
      return res.status(200).json({ ok: true });
    } catch (err) {
      console.error(`[adminDeleteUser] Error eliminando cuenta para uid=${targetUid}:`, err.message);
      return sendError(res, 500, 'Error interno del servidor.');
    }
  });
};

const setUserRegion = (req, res) => {
  runSecureHandler(req, res, { requireJson: true }, async () => {
    if (req.method !== 'POST') return sendError(res, 405, 'Method Not Allowed');

    let uid;
    try {
      const decoded = await verifyUser(req);
      uid = decoded.uid;
    } catch (e) {
      return sendError(res, 401, 'Unauthorized');
    }

    const isLimited = await isRateLimited(uid, 'set_user_region_limit', 3, 60000);
    if (isLimited) {
      return sendError(res, 429, 'Demasiadas solicitudes. Límite excedido (máximo 3 por minuto).');
    }

    const { timezone, region, deviceLang } = req.body;

    // ── Timezones por región ──────────────────────────────────────────────────
    const RU_TIMEZONES = [
      // Rusia
      'Europe/Moscow', 'Europe/Kaliningrad', 'Europe/Samara', 'Europe/Saratov',
      'Europe/Ulyanovsk', 'Europe/Volgograd', 'Asia/Yekaterinburg', 'Asia/Omsk',
      'Asia/Novosibirsk', 'Asia/Barnaul', 'Asia/Tomsk', 'Asia/Novokuznetsk',
      'Asia/Krasnoyarsk', 'Asia/Irkutsk', 'Asia/Chita', 'Asia/Yakutsk',
      'Asia/Khandyga', 'Asia/Vladivostok', 'Asia/Ust-Nera', 'Asia/Magadan',
      'Asia/Sakhalin', 'Asia/Srednekolymsk', 'Asia/Kamchatka', 'Asia/Anadyr',
      // CIS — Belarus, Ucrania, Kazajistán, etc.
      'Europe/Minsk', 'Europe/Kiev', 'Europe/Kyiv', 'Europe/Zaporozhye',
      'Europe/Uzhgorod', 'Europe/Simferopol', 'Asia/Almaty', 'Asia/Qyzylorda',
      'Asia/Aqtau', 'Asia/Aqtobe', 'Asia/Atyrau', 'Asia/Oral', 'Asia/Bishkek',
      'Asia/Dushanbe', 'Asia/Ashgabat', 'Asia/Tashkent', 'Asia/Samarkand',
      'Asia/Yerevan', 'Asia/Tbilisi', 'Asia/Baku',
    ];

    const EN_TIMEZONES = [
      // EE.UU.
      'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles',
      'America/Phoenix', 'America/Anchorage', 'America/Adak', 'Pacific/Honolulu',
      'America/Detroit', 'America/Indiana/Indianapolis', 'America/Indiana/Knox',
      'America/Indiana/Marengo', 'America/Indiana/Petersburg', 'America/Indiana/Tell_City',
      'America/Indiana/Vevay', 'America/Indiana/Vincennes', 'America/Indiana/Winamac',
      'America/Kentucky/Louisville', 'America/Kentucky/Monticello',
      'America/North_Dakota/Beulah', 'America/North_Dakota/Center',
      'America/North_Dakota/New_Salem', 'America/Boise', 'America/Menominee',
      // Reino Unido, Irlanda, Australia, NZ, Canadá, Sudáfrica
      'Europe/London', 'Europe/Dublin', 'Australia/Sydney', 'Australia/Melbourne',
      'Australia/Brisbane', 'Australia/Perth', 'Australia/Adelaide', 'Australia/Darwin',
      'Pacific/Auckland', 'America/Toronto', 'America/Vancouver', 'America/Edmonton',
      'America/Winnipeg', 'America/Halifax', 'America/St_Johns',
      'Africa/Johannesburg', 'Africa/Nairobi',
      // India
      'Asia/Kolkata', 'Asia/Calcutta',
      // Europa occidental (no hispanohablante)
      'Europe/Paris', 'Europe/Berlin', 'Europe/Amsterdam', 'Europe/Brussels',
      'Europe/Vienna', 'Europe/Zurich', 'Europe/Rome', 'Europe/Madrid',
      'Europe/Lisbon', 'Europe/Stockholm', 'Europe/Oslo', 'Europe/Copenhagen',
      'Europe/Helsinki', 'Europe/Warsaw', 'Europe/Prague', 'Europe/Budapest',
      'Europe/Bucharest', 'Europe/Sofia', 'Europe/Athens', 'Europe/Istanbul',
    ];

    const PT_TIMEZONES = [
      'America/Sao_Paulo', 'America/Noronha', 'America/Belem', 'America/Fortaleza',
      'America/Recife', 'America/Araguaina', 'America/Maceio', 'America/Bahia',
      'America/Campo_Grande', 'America/Cuiaba', 'America/Santarem',
      'America/Porto_Velho', 'America/Boa_Vista', 'America/Manaus',
      'America/Eirunepe', 'America/Rio_Branco', 'America/Porto_Acre',
      'Atlantic/Azores', 'Atlantic/Madeira', 'Europe/Lisbon',
    ];

    const AR_TIMEZONES = [
      // Árabe — Medio Oriente y Norte de África
      'Asia/Riyadh', 'Asia/Dubai', 'Asia/Kuwait', 'Asia/Qatar', 'Asia/Bahrain',
      'Asia/Muscat', 'Asia/Aden', 'Asia/Baghdad', 'Asia/Amman', 'Asia/Beirut',
      'Asia/Damascus', 'Asia/Gaza', 'Asia/Hebron', 'Asia/Jerusalem',
      'Africa/Cairo', 'Africa/Tripoli', 'Africa/Tunis', 'Africa/Algiers',
      'Africa/Casablanca', 'Africa/Ceuta', 'Africa/Khartoum',
    ];

    // ── Función de resolución ─────────────────────────────────────────────────
    function resolveRegionFromTimezone(tz) {
      if (!tz) return null;
      if (RU_TIMEZONES.includes(tz)) return 'ru';
      if (PT_TIMEZONES.includes(tz)) return 'pt';
      if (AR_TIMEZONES.includes(tz)) return 'ar';
      if (EN_TIMEZONES.includes(tz)) return 'en';
      // Latinoamérica hispanohablante: América/... que no sea Brasil
      if (tz.startsWith('America/') && !PT_TIMEZONES.includes(tz)) return 'es';
      return null;
    }

    function resolveRegionFromLang(lang) {
      if (!lang) return null;
      const l = lang.split('-')[0].toLowerCase();
      if (l === 'ru') return 'ru';
      if (l === 'pt') return 'pt';
      if (l === 'ar') return 'ar';
      if (['en', 'fr', 'de', 'it', 'nl', 'pl', 'tr', 'hi', 'ko', 'ja', 'zh'].includes(l)) return 'en';
      if (l === 'es') return 'es';
      return null;
    }

    // ── Prioridad de resolución ───────────────────────────────────────────────
    // 1. region explícita enviada por el cliente
    // 2. timezone del dispositivo
    // 3. idioma del dispositivo
    // 4. fallback a 'es'
    let resolvedRegion = 'es';
    if (region && ['es', 'en', 'pt', 'ru', 'ar'].includes(region.toLowerCase())) {
      resolvedRegion = region.toLowerCase();
    } else {
      resolvedRegion =
        resolveRegionFromTimezone(timezone) ||
        resolveRegionFromLang(deviceLang) ||
        'es';
    }

    const userRef = db.collection('users').doc(uid);

    try {
      await db.runTransaction(async (tx) => {
        const userDoc = await tx.get(userRef);
        if (!userDoc.exists) {
          tx.set(userRef, {
            region: resolvedRegion,
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
            updatedAt: admin.firestore.FieldValue.serverTimestamp()
          });
        } else {
          const data = userDoc.data();
          if (!data.region) {
            tx.update(userRef, {
              region: resolvedRegion,
              updatedAt: admin.firestore.FieldValue.serverTimestamp()
            });
          }
        }
      });
      return res.status(200).json({ ok: true, region: resolvedRegion });
    } catch (err) {
      return sendError(res, 500, 'Error interno del servidor.');
    }
  });
};



const adminGetSorteosLog = (req, res) => {
  runSecureHandler(req, res, { requireJson: false, requireAppCheck: false }, async () => {
    let callerUid, decoded;
    try {
      decoded = await verifyUser(req);
      callerUid = decoded.uid;
    } catch {
      return sendError(res, 401, 'Unauthorized');
    }

    const isDbAdmin = await verifyAdminStatus(callerUid);
    if (!decoded.admin || !isDbAdmin) {
      return sendError(res, 403, 'Forbidden — solo los administradores autorizados pueden ver el log de sorteos');
    }

    try {
      const limitVal = req.query.limit || req.body?.limit ? parseInt(req.query.limit || req.body.limit, 10) : 100;
      const snap = await db.collection('sorteos')
        .orderBy('startedAt', 'desc')
        .limit(Math.min(limitVal, 500))
        .get();

      const uids = new Set();
      snap.forEach(doc => {
        const uid = doc.data().uid;
        if (uid) uids.add(uid);
      });

      const userMap = {};
      if (uids.size > 0) {
        const uidsArray = Array.from(uids);
        const chunks = [];
        for (let i = 0; i < uidsArray.length; i += 30) {
          chunks.push(uidsArray.slice(i, i + 30));
        }

        const userQueries = chunks.map(chunk => 
          db.collection('users').where(admin.firestore.FieldPath.documentId(), 'in', chunk).get()
        );
        
        const userSnaps = await Promise.all(userQueries);
        userSnaps.forEach(userSnap => {
          userSnap.forEach(userDoc => {
            userMap[userDoc.id] = userDoc.data().email || 'Sin correo';
          });
        });
      }

      const sorteosList = [];
      snap.forEach(doc => {
        const data = doc.data();
        const decryptedUrl = decryptSafely(data.url);
        const decryptedCreatorName = decryptSafely(data.creatorName);
        
        let decryptedWinners = [];
        if (Array.isArray(data.winners)) {
          decryptedWinners = data.winners.map(w => ({
            ...w,
            user: decryptSafely(w.user)
          }));
        }

        let decryptedAiWinners = [];
        if (Array.isArray(data.aiWinners)) {
          decryptedAiWinners = data.aiWinners.map(w => ({
            ...w,
            user: decryptSafely(w.user)
          }));
        }

        const userEmailReal = userMap[data.uid] || data.userEmail || '';
        const hasRealEmail = userEmailReal && !userEmailReal.includes('@hashed.fairdraw');

        sorteosList.push({
          id: doc.id,
          ...data,
          userEmail: hasRealEmail ? userEmailReal : (data.userEmail || ''),
          url: decryptedUrl,
          creatorName: decryptedCreatorName,
          winners: decryptedWinners,
          aiWinners: decryptedAiWinners
        });
      });

      return res.status(200).json({ ok: true, sorteos: sorteosList });
    } catch (err) {
      console.error('[adminGetSorteosLog] Error listing admin drawings:', err.message);
      return sendError(res, 500, 'Error interno del servidor.');
    }
  });
};

module.exports = {
  getUserSorteos,
  onUserCreated,
  onUserUpdated,
  revokeTokens,
  deleteAccount,
  adminDeleteUser,
  setUserRegion,

  adminGetSorteosLog
};
