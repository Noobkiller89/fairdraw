const express = require('express');
const crypto = require('crypto');
const axios = require('axios');
const { z } = require('zod');
const { admin, db } = require('../config/init');
const {
  getLemonSecret,
  getLemonApiKey,
  getLemonStoreId,
  getLemonVariants,
  getNowpaymentsApiKey,
  getNowpayIpnSecret,
  getRevenueCatSecret
} = require('../config/secrets');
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
} = require('../utils/security');
const {
  getCoinsForPlan,
  getPricingForRegion,
  getPriceForPlan,
  fetchRegionalPricing,
  consolidateBatches,
  addCoinsToWallet,
  getPlanCommentLimit
} = require('../utils/billing');

// ─── Esquemas de Validación de Entrada ───
const createCheckoutSchema = z.object({
  planId: z.enum(['oneshot', 'starter', 'creator', 'pro', 'agency', 'rookie', 'player', 'pro_sub', 'star', 'legend']),
  region: z.enum(['es', 'en', 'pt', 'ru', 'ar']).optional()
});

const createCryptoPaymentSchema = z.object({
  planId: z.enum(['oneshot', 'starter', 'creator', 'pro', 'agency', 'rookie', 'player', 'pro_sub', 'star', 'legend']),
  region: z.enum(['es', 'en', 'pt', 'ru', 'ar']).optional()
});

// ─── LEMON SQUEEZY WEBHOOK (Express App Wrapper) ───
const lemonApp = express();
lemonApp.use(express.raw({ type: 'application/json', limit: '10mb' }));
lemonApp.post('/', (req, res) => {
  runSecureHandler(req, res, { requireJson: false }, async () => {
    if (req.method !== 'POST') return sendError(res, 405, 'Method Not Allowed');

    const webhookIp = getTrustedClientIp(req);
    const ipIdentifier = webhookIp ? webhookIp.replace(/[^a-zA-Z0-9]/g, '_') : 'unknown_ip';
    const isWebhookLimited = await isRateLimited(ipIdentifier, 'lemon_webhook_ip', 10, 60000);
    if (isWebhookLimited) return res.status(429).send('Too Many Requests');

    const rawBodyBuffer = Buffer.isBuffer(req.body) ? req.body : (req.rawBody || Buffer.from(JSON.stringify(req.body)));
    const secret = getLemonSecret();
    const signature = req.headers['x-signature'] || req.get('X-Signature') || '';
    const hmac      = crypto.createHmac('sha256', secret);
    const expectedSig = hmac.update(rawBodyBuffer).digest('hex');

    const sigBuffer = Buffer.from(signature, 'utf8');
    const digestBuffer = Buffer.from(expectedSig, 'utf8');

    if (sigBuffer.length !== digestBuffer.length || !crypto.timingSafeEqual(digestBuffer, sigBuffer)) {
      console.error('[lemonWebhook] Firma inválida — posible ataque');
      return res.status(401).send('Unauthorized');
    }

    const event = Buffer.isBuffer(req.body) ? JSON.parse(req.body.toString('utf8')) : req.body;
    console.log(`[lemonWebhook] Evento: ${event.meta?.event_name}`);

    if (event.meta?.event_name === 'order_paid') {
      const userId    = event.meta.custom_data?.user_id;
      const planId    = event.meta.custom_data?.plan_id;
      const coinsToAdd = getCoinsForPlan(planId);
      const orderId   = event.data?.id;

      if (!userId || !coinsToAdd || !orderId) {
        console.error(`[lemonWebhook] custom_data u orderId inválido: userId=${maskId(userId)} planId=${planId} orderId=${orderId}`);
        return res.status(400).send('custom_data u orderId inválido');
      }

      const payDocRef = db.collection('payments').doc(`lemon_${orderId}`);
      const userDocRef = db.collection('users').doc(userId);

      try {
        await db.runTransaction(async (tx) => {
          const paySnap = await tx.get(payDocRef);
          if (paySnap.exists && paySnap.data().status === 'completed') {
            console.log(`[lemonWebhook] Pago lemon_${orderId} ya procesado anteriormente`);
            return;
          }

          const userSnap = await tx.get(userDocRef);
          if (!userSnap.exists) {
            tx.set(userDocRef, {
              email: event.data?.attributes?.customer_email || 'unknown@fairdrawapp.com',
              createdAt: admin.firestore.FieldValue.serverTimestamp(),
              coins: 0,
              coinBatches: []
            }, { merge: true });
          }
          const userData = userSnap.exists ? userSnap.data() : {};
          
          let batches = userData.coinBatches || [];
          const expiresAt = admin.firestore.Timestamp.fromDate(new Date(Date.now() + 365*24*60*60*1000));
          batches.push({ amount: coinsToAdd, expiresAt });
          const consolidated = consolidateBatches(batches);
          const validCoins = consolidated.reduce((acc, b) => acc + b.amount, 0);

          const isSubscription = ['rookie', 'player', 'pro_sub', 'star', 'legend'].includes(planId);
          const updateFields = {
            coins: validCoins,
            coinBatches: consolidated,
            updatedAt: admin.firestore.FieldValue.serverTimestamp()
          };
          if (isSubscription) {
            updateFields.plan = planId;
            updateFields.planExpiresAt = admin.firestore.Timestamp.fromDate(new Date(Date.now() + 32*24*60*60*1000));
          }
          tx.set(userDocRef, updateFields, { merge: true });

          tx.set(payDocRef, {
            uid:      userId,
            planId,
            coins:    coinsToAdd,
            gateway:  'lemon_squeezy',
            orderId:  orderId,
            amount:   event.data?.attributes?.total,
            currency: event.data?.attributes?.currency,
            paidAt:   admin.firestore.FieldValue.serverTimestamp(),
            status:   'completed',
            completedAt: admin.firestore.FieldValue.serverTimestamp()
          });
        });
        console.log(`[lemonWebhook] ✅ Acreditados ${coinsToAdd} 💎 a uid=${maskId(userId)} (orden: ${orderId})`);
        await writeAuditLog('payment_success', userId, { planId, coins: coinsToAdd, gateway: 'lemon_squeezy', orderId });
      } catch (txErr) {
        console.error('[lemonWebhook] Error en transacción de acreditación:', txErr.message);
        return res.status(500).send('Database Error');
      }
    }

    return res.status(200).send('OK');
  });
});

// ─── CREATE CHECKOUT ───
const createCheckout = (req, res) => {
  runSecureHandler(req, res, { requireJson: true }, async () => {
    if (req.method !== 'POST') return sendError(res, 405, 'Method Not Allowed');

    const parsed = createCheckoutSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(res, 400, 'Datos de solicitud inválidos.');
    }

    let uid, userEmail;
    try {
      const decoded = await verifyUser(req);
      uid = decoded.uid;
      userEmail = decoded.email || 'user@example.com';
    } catch {
      return sendError(res, 401, 'Unauthorized');
    }

    const isCheckoutLimited = await isRateLimited(uid, 'create_checkout_uid_limit', 5, 60000);
    if (isCheckoutLimited) {
      return sendError(res, 429, 'Demasiadas solicitudes de pago creadas. Por favor espera un minuto.');
    }

    const planId = parsed.data.planId;
    const variants = getLemonVariants();
    let variantId;
    switch (planId) {
      case 'oneshot': variantId = variants.oneshot; break;
      case 'starter': variantId = variants.starter; break;
      case 'creator': variantId = variants.creator; break;
      case 'pro':     variantId = variants.pro; break;
      case 'agency':  variantId = variants.agency; break;
      case 'rookie':  variantId = variants.rookie; break;
      case 'player':  variantId = variants.player; break;
      case 'pro_sub': variantId = variants.pro_sub; break;
      case 'star':    variantId = variants.star; break;
      case 'legend':  variantId = variants.legend; break;
      default:        variantId = undefined;
    }
    const apiKey = getLemonApiKey();

    if (!variantId || !getLemonStoreId() || !apiKey) {
      console.error(`Missing Lemon config or variantId: planId=${planId}`);
      return sendError(res, 500, 'El sistema de pagos por tarjeta no está configurado aún.');
    }

    try {
      const payload = {
        data: {
          type: "checkouts",
          attributes: {
            checkout_data: {
              custom: { user_id: String(uid), plan_id: String(planId) },
              email: userEmail
            }
          },
          relationships: {
            store: { data: { type: "stores", id: String(getLemonStoreId()) } },
            variant: { data: { type: "variants", id: String(variantId) } }
          }
        }
      };

      const response = await axios.post(
        'https://api.lemonsqueezy.com/v1/checkouts',
        payload,
        {
          headers: {
            'Authorization': `Bearer ${apiKey}`,
            'Accept': 'application/vnd.api+json',
            'Content-Type': 'application/vnd.api+json'
          },
          timeout: 10000
        }
      );

      const checkoutUrl = response.data?.data?.attributes?.url;
      if (!checkoutUrl) throw new Error("No URL returned from Lemon");

      await writeAuditLog('checkout_created', uid, { planId, gateway: 'lemonsqueezy', checkoutUrl });

      return res.status(200).json({ checkoutUrl });
    } catch (err) {
      console.error("🍋 Error Lemon createCheckout:", err?.message || err);
      return sendError(res, 500, "Error conectando con la pasarela LemonSqueezy");
    }
  });
};

// ─── CREATE CRYPTO PAYMENT ───
const createCryptoPayment = (req, res) => {
  runSecureHandler(req, res, { requireJson: true }, async () => {
    if (req.method !== 'POST') return sendError(res, 405, 'Method Not Allowed');

    const parsed = createCryptoPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(res, 400, 'Datos de pago inválidos.');
    }

    let uid;
    try {
      const decoded = await verifyUser(req);
      uid = decoded.uid;
    } catch {
      return sendError(res, 401, 'Unauthorized');
    }

    const isCryptoLimited = await isRateLimited(uid, 'crypto_payment_uid_limit', 3, 60000);
    if (isCryptoLimited) {
      return sendError(res, 429, 'Demasiadas solicitudes de pago crypto. Por favor espera un minuto.');
    }

    const { planId, region = 'es' } = req.body;

    const activePricing = await fetchRegionalPricing();
    const pricing = getPricingForRegion(activePricing, region);
    const coins = getCoinsForPlan(planId);

    if (!pricing || !coins) {
      return sendError(res, 400, 'planId o region inválidos');
    }

    const serverPrice = getPriceForPlan(pricing, planId);
    const currency    = pricing.currency ? pricing.currency.toLowerCase() : 'usd';
    const orderId     = `${uid}_${planId}_${crypto.randomUUID()}`;

    try {
      const response = await axios.post(
        'https://api.nowpayments.io/v1/payment',
        {
          price_amount:    serverPrice,
          price_currency:  currency,
          pay_currency:    'usdttrc20',
          ipn_callback_url: 'https://us-central1-fairdrawapp.cloudfunctions.net/cryptoWebhook',
          order_id:        orderId,
          order_description: `FairDraw ${planId} — ${getCoinsForPlan(planId)} 💎`,
        },
        { headers: { 'x-api-key': getNowpaymentsApiKey() }, timeout: 15000, maxRedirects: 0 }
      );

      const { pay_address, pay_amount, payment_id, expiration_estimate_date } = response.data;

      await db.collection('payments').doc(`nowpayments_${payment_id}`).set({
        uid,
        planId,
        coins:      getCoinsForPlan(planId),
        gateway:    'nowpayments',
        paymentId:  String(payment_id),
        orderId,
        payAddress: pay_address,
        payAmount:  pay_amount,
        currency:   'usdttrc20',
        status:     'waiting',
        expiresAt:  expiration_estimate_date || null,
        createdAt:  admin.firestore.FieldValue.serverTimestamp(),
      });

      return res.status(200).json({
        ok:         true,
        payAddress: pay_address,
        payAmount:  pay_amount,
        paymentId:  payment_id,
        expiresAt:  expiration_estimate_date,
        coins:      getCoinsForPlan(planId),
      });

    } catch (err) {
      return sendError(res, 502, `NowPayments error: ${err.message}`);
    }
  });
};

// ─── CRYPTO WEBHOOK (Express App Wrapper) ───
const cryptoApp = express();
cryptoApp.use(express.raw({ type: 'application/json', limit: '10mb' }));
cryptoApp.post('/', (req, res) => {
  runSecureHandler(req, res, { requireJson: false }, async () => {
    if (req.method !== 'POST') return sendError(res, 405, 'Method Not Allowed');

    const cryptoWebhookIp = getTrustedClientIp(req);
    const ipIdentifier = cryptoWebhookIp ? cryptoWebhookIp.replace(/[^a-zA-Z0-9]/g, '_') : 'unknown_ip';
    const isCryptoWebhookLimited = await isRateLimited(ipIdentifier, 'crypto_webhook_ip', 10, 60000);
    if (isCryptoWebhookLimited) return res.status(429).send('Too Many Requests');

    const signature = req.headers['x-nowpayments-sig'] || req.headers['x-signature'] || req.get('x-nowpayments-sig') || '';
    const ipnSecret = getNowpayIpnSecret();
    
    if (!ipnSecret) {
      console.error('[cryptoWebhook] NOWPAY_IPN_SECRET no configurado');
      return res.status(500).send('Webhook configuration error');
    }

    try {
      const bodyObj = Buffer.isBuffer(req.body) ? JSON.parse(req.body.toString('utf8')) : req.body;
      const sortedString = JSON.stringify(bodyObj, Object.keys(bodyObj).sort());
      const hmac = crypto.createHmac('sha512', ipnSecret);
      const expectedSig = hmac.update(sortedString).digest('hex');

      const sigBuffer = Buffer.from(signature, 'utf8');
      const digestBuffer = Buffer.from(expectedSig, 'utf8');

      if (sigBuffer.length !== digestBuffer.length || !crypto.timingSafeEqual(sigBuffer, digestBuffer)) {
        console.error('[cryptoWebhook] Firma inválida — posible ataque');
        return res.status(401).send('Unauthorized');
      }
    } catch (err) {
      console.error('[cryptoWebhook] Error verificando firma:', err.message);
      return res.status(400).send('Verification failed');
    }

    const ipn = Buffer.isBuffer(req.body) ? JSON.parse(req.body.toString('utf8')) : req.body;
    console.log(`[cryptoWebhook] payment_id=${maskId(String(ipn.payment_id))} status=${ipn.payment_status}`);

    if (ipn.payment_status === 'finished' || ipn.payment_status === 'confirmed') {
      const paymentId = String(ipn.payment_id);
      const payDocRef = db.collection('payments').doc(`nowpayments_${paymentId}`);

      const prePaySnap = await payDocRef.get();
      if (!prePaySnap.exists) {
        console.error(`[cryptoWebhook] IPN para transacción no registrada en Firestore: ${maskId(paymentId)}`);
        return res.status(200).send('OK');
      }
      const prePayData = prePaySnap.data() || {};
      const uid     = prePayData.uid;
      const planId  = prePayData.planId;
      const coins   = prePayData.coins || getCoinsForPlan(planId);

      if (!uid || !coins) {
        console.error(`[cryptoWebhook] Datos insuficientes en el documento de pago: ${maskId(paymentId)}`);
        return res.status(200).send('OK');
      }

      try {
        await admin.auth().getUser(uid);
      } catch (authErr) {
        console.error(`[cryptoWebhook] uid no existe en Firebase Auth: ${maskId(uid)}`);
        return res.status(200).send('OK');
      }

      const userDocRef = db.collection('users').doc(uid);

      try {
        let isSuccess = true;
        await db.runTransaction(async (tx) => {
          const paySnap = await tx.get(payDocRef);
          if (!paySnap.exists) {
            console.error(`[cryptoWebhook] Intento de IPN para transacción inexistente en Firestore: ${paymentId}`);
            isSuccess = false;
            return;
          }

          const payData = paySnap.data() || {};
          if (payData.status === 'completed') {
            console.log(`[cryptoWebhook] Pago nowpayments_${paymentId} ya procesado anteriormente`);
            return;
          }

          const expectedAmount = Number(payData.payAmount || 0);
          const actualPaid = Number(ipn.actually_paid || ipn.pay_amount || 0);
          if (expectedAmount > 0 && actualPaid < expectedAmount * 0.98) {
            console.error(`[cryptoWebhook] Monto insuficiente pagado: esperado=${expectedAmount}, recibido=${actualPaid}`);
            isSuccess = false;
            return;
          }

          const userSnap = await tx.get(userDocRef);
          if (!userSnap.exists) {
            tx.set(userDocRef, {
              email: 'crypto_customer@fairdrawapp.com',
              createdAt: admin.firestore.FieldValue.serverTimestamp(),
              coins: 0,
              coinBatches: []
            }, { merge: true });
          }
          const userData = userSnap.exists ? userSnap.data() : {};
          
          let batches = userData.coinBatches || [];
          const expiresAt = admin.firestore.Timestamp.fromDate(new Date(Date.now() + 365*24*60*60*1000));
          batches.push({ amount: coins, expiresAt });
          const consolidated = consolidateBatches(batches);
          const validCoins = consolidated.reduce((acc, b) => acc + b.amount, 0);

          const isSubscription = ['rookie', 'player', 'pro_sub', 'star', 'legend'].includes(planId);
          const updateFields = {
            coins: validCoins,
            coinBatches: consolidated,
            updatedAt: admin.firestore.FieldValue.serverTimestamp()
          };
          if (isSubscription) {
            updateFields.plan = planId;
            updateFields.planExpiresAt = admin.firestore.Timestamp.fromDate(new Date(Date.now() + 32*24*60*60*1000));
          }
          tx.set(userDocRef, updateFields, { merge: true });

          const updateData = {
            status:       'completed',
            completedAt:  admin.firestore.FieldValue.serverTimestamp(),
            txHash:       ipn.outcome_transaction_hash || null,
          };
          tx.set(payDocRef, updateData, { merge: true });
        });
        if (isSuccess) {
          console.log(`[cryptoWebhook] ✅ Acreditados ${coins} 💎 a uid=${maskId(uid)} (paymentId: ${paymentId})`);
          await writeAuditLog('payment_success', uid, { planId, coins, gateway: 'nowpayments', paymentId });
        }
      } catch (txErr) {
        console.error('[cryptoWebhook] Error en transacción de acreditación:', txErr.message);
        return res.status(500).send('Database Error');
      }
    }

    return res.status(200).send('OK');
  });
});

// ─── REVENUECAT WEBHOOK (Express App Wrapper) ───
// SUBSCRIPTION SKU list
const SUBSCRIPTION_SKUS = ['rookie', 'player', 'pro_sub', 'star', 'legend'];

// Helper: acreditar diamantes atómicamente (usado por NON_RENEWING_PURCHASE, INITIAL_PURCHASE, RENEWAL)
async function rcCreditDiamonds({ uid, productId, coins, transactionId, gateway, store, event, logPrefix, activateSubscription = false }) {
  const payDocRef = db.collection('payments').doc(`revenuecat_${transactionId}`);
  const userDocRef = db.collection('users').doc(uid);

  await db.runTransaction(async (tx) => {
    const paySnap = await tx.get(payDocRef);
    if (paySnap.exists && paySnap.data().status === 'completed') {
      console.log(`[rcWebhook] ${logPrefix}: Compra revenuecat_${transactionId} ya procesada anteriormente`);
      return;
    }

    const userSnap = await tx.get(userDocRef);
    if (!userSnap.exists) {
      tx.set(userDocRef, {
        email: 'customer@fairdrawapp.com',
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        coins: 0,
        coinBatches: []
      }, { merge: true });
    }
    const userData = userSnap.exists ? userSnap.data() : {};

    let batches = userData.coinBatches || [];
    const expiresAt = admin.firestore.Timestamp.fromDate(new Date(Date.now() + 365 * 24 * 60 * 60 * 1000));
    batches.push({ amount: coins, expiresAt });
    const consolidated = consolidateBatches(batches);
    const validCoins = consolidated.reduce((acc, b) => acc + b.amount, 0);

    const updateFields = {
      coins: validCoins,
      coinBatches: consolidated,
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    };

    if (activateSubscription && SUBSCRIPTION_SKUS.includes(productId)) {
      updateFields.plan = productId;
      updateFields.planStatus = 'active';
      updateFields.planExpiresAt = admin.firestore.Timestamp.fromDate(new Date(Date.now() + 32 * 24 * 60 * 60 * 1000));
      updateFields.commentLimit = getPlanCommentLimit(productId);
    }

    tx.set(userDocRef, updateFields, { merge: true });

    tx.set(payDocRef, {
      uid,
      planId: productId,
      coins,
      gateway,
      transactionId,
      store,
      priceString: event.price_string || '0',
      currency: event.currency || 'USD',
      eventType: logPrefix,
      paidAt: admin.firestore.FieldValue.serverTimestamp(),
      status: 'completed',
      completedAt: admin.firestore.FieldValue.serverTimestamp()
    });
  });

  console.log(`[rcWebhook] ✅ ${logPrefix}: Acreditados ${coins} 💎 a uid=${maskId(uid)} (txId: ${transactionId}, store: ${store})`);
  await writeAuditLog('payment_success', uid, { planId: productId, coins, gateway, transactionId, eventType: logPrefix });
}

const rcApp = express();
rcApp.use(express.raw({ type: 'application/json', limit: '10mb' }));
rcApp.post('/', (req, res) => {
  runSecureHandler(req, res, { requireJson: false, requireAppCheck: false }, async () => {
    if (req.method !== 'POST') return sendError(res, 405, 'Method Not Allowed');

    const rcWebhookIp = getTrustedClientIp(req);
    const ipIdentifier = rcWebhookIp ? rcWebhookIp.replace(/[^a-zA-Z0-9]/g, '_') : 'unknown_ip';
    const isRcWebhookLimited = await isRateLimited(ipIdentifier, 'rc_webhook_ip', 20, 60000);
    if (isRcWebhookLimited) return res.status(429).send('Too Many Requests');

    // ─── FIX #1: Autenticación Bearer token directa (RevenueCat NO envía HMAC) ───
    const authHeader = req.headers.authorization || '';
    const secret = getRevenueCatSecret();
    if (!secret) {
      console.error('[rcWebhook] REVENUECAT_SECRET no configurado');
      return res.status(500).send('Webhook configuration error');
    }
    const providedToken = authHeader.replace('Bearer ', '');
    if (!providedToken || !timingSafeCompare(providedToken, secret)) {
      console.warn('[rcWebhook] ⚠️ Intento de acceso no autorizado — Token incorrecto');
      return res.status(401).send('Unauthorized');
    }

    const payload = Buffer.isBuffer(req.body) ? JSON.parse(req.body.toString('utf8')) : req.body;
    if (!payload || !payload.event) {
      console.error('[rcWebhook] Payload inválido');
      return res.status(400).send('Invalid payload');
    }

    const event = payload.event;
    const eventType = event.type;
    const uid = event.app_user_id;
    const productId = event.product_id;
    const transactionId = event.transaction_id || event.id || 'unknown';
    const store = (event.store || 'UNKNOWN').toUpperCase();
    const gateway = `revenuecat_${store.toLowerCase()}`;

    console.log(`[rcWebhook] 📥 Evento: ${eventType} | uid: ${maskId(uid)} | SKU: ${productId} | Store: ${store} | txId: ${transactionId}`);

    // ─── FIX #2: Manejar TODOS los tipos de evento ───
    switch (eventType) {

      // ── PACKS DE DIAMANTES (compra única) ──
      case 'NON_RENEWING_PURCHASE': {
        const coins = getCoinsForPlan(productId);
        if (!uid || !coins) {
          console.error(`[rcWebhook] SKU no mapeado o uid faltante: productId=${productId}, uid=${maskId(uid)}`);
          return res.status(200).send('Ignorado - producto no manejado');
        }
        try {
          await rcCreditDiamonds({ uid, productId, coins, transactionId, gateway, store, event, logPrefix: 'NON_RENEWING_PURCHASE' });
        } catch (err) {
          console.error(`[rcWebhook] Error acreditando pack: ${err.message}`);
          return res.status(500).send('Database Error');
        }
        break;
      }

      // ── SUSCRIPCIÓN — Primera compra ──
      case 'INITIAL_PURCHASE': {
        const coins = getCoinsForPlan(productId);
        if (!uid || !coins) {
          console.error(`[rcWebhook] SKU no mapeado para suscripción: productId=${productId}`);
          return res.status(200).send('Ignorado');
        }
        try {
          await rcCreditDiamonds({ uid, productId, coins, transactionId, gateway, store, event, logPrefix: 'INITIAL_PURCHASE', activateSubscription: true });
        } catch (err) {
          console.error(`[rcWebhook] Error acreditando suscripción inicial: ${err.message}`);
          return res.status(500).send('Database Error');
        }
        break;
      }

      // ── SUSCRIPCIÓN — Renovación mensual ──
      case 'RENEWAL': {
        const coins = getCoinsForPlan(productId);
        if (!uid || !coins) {
          console.error(`[rcWebhook] SKU no mapeado para renovación: productId=${productId}`);
          return res.status(200).send('Ignorado');
        }
        try {
          await rcCreditDiamonds({ uid, productId, coins, transactionId, gateway, store, event, logPrefix: 'RENEWAL', activateSubscription: true });
        } catch (err) {
          console.error(`[rcWebhook] Error acreditando renovación: ${err.message}`);
          return res.status(500).send('Database Error');
        }
        break;
      }

      // ── SUSCRIPCIÓN — Cancelación (diamantes ya dados se conservan) ──
      case 'CANCELLATION': {
        if (!uid) break;
        try {
          await db.collection('users').doc(uid).set({
            planStatus: 'cancelled',
            planCancelledAt: admin.firestore.FieldValue.serverTimestamp(),
            updatedAt: admin.firestore.FieldValue.serverTimestamp()
          }, { merge: true });
          console.log(`[rcWebhook] 🔄 Suscripción CANCELADA para uid=${maskId(uid)} (plan: ${productId})`);
          await writeAuditLog('subscription_cancelled', uid, { productId, gateway, store });
        } catch (err) {
          console.error(`[rcWebhook] Error procesando cancelación: ${err.message}`);
        }
        break;
      }

      // ── SUSCRIPCIÓN — Expiración total ──
      case 'EXPIRATION': {
        if (!uid) break;
        try {
          await db.collection('users').doc(uid).set({
            plan: null,
            planStatus: 'expired',
            planExpiresAt: null,
            commentLimit: null,
            planExpiredAt: admin.firestore.FieldValue.serverTimestamp(),
            updatedAt: admin.firestore.FieldValue.serverTimestamp()
          }, { merge: true });
          console.log(`[rcWebhook] ⏹️ Suscripción EXPIRADA para uid=${maskId(uid)} (plan: ${productId})`);
          await writeAuditLog('subscription_expired', uid, { productId, gateway, store });
        } catch (err) {
          console.error(`[rcWebhook] Error procesando expiración: ${err.message}`);
        }
        break;
      }

      // ── SUSCRIPCIÓN — Re-suscripción antes de expirar ──
      case 'UNCANCELLATION': {
        if (!uid) break;
        try {
          await db.collection('users').doc(uid).set({
            plan: productId,
            planStatus: 'active',
            planExpiresAt: admin.firestore.Timestamp.fromDate(new Date(Date.now() + 32 * 24 * 60 * 60 * 1000)),
            commentLimit: getPlanCommentLimit(productId),
            updatedAt: admin.firestore.FieldValue.serverTimestamp()
          }, { merge: true });
          console.log(`[rcWebhook] 🔄 Suscripción REACTIVADA para uid=${maskId(uid)} (plan: ${productId})`);
          await writeAuditLog('subscription_uncancelled', uid, { productId, gateway, store });
        } catch (err) {
          console.error(`[rcWebhook] Error procesando reactivación: ${err.message}`);
        }
        break;
      }

      // ── SUSCRIPCIÓN — Cambio de plan (upgrade/downgrade) ──
      case 'PRODUCT_CHANGE': {
        if (!uid) break;
        const newProductId = event.new_product_id || productId;
        try {
          await db.collection('users').doc(uid).set({
            plan: newProductId,
            planStatus: 'active',
            commentLimit: getPlanCommentLimit(newProductId),
            planChangedAt: admin.firestore.FieldValue.serverTimestamp(),
            updatedAt: admin.firestore.FieldValue.serverTimestamp()
          }, { merge: true });
          console.log(`[rcWebhook] 🔄 Plan CAMBIADO para uid=${maskId(uid)}: ${productId} → ${newProductId}`);
          await writeAuditLog('subscription_changed', uid, { oldPlan: productId, newPlan: newProductId, gateway, store });
        } catch (err) {
          console.error(`[rcWebhook] Error procesando cambio de plan: ${err.message}`);
        }
        break;
      }

      default: {
        console.log(`[rcWebhook] ℹ️ Evento no manejado: ${eventType} para uid=${maskId(uid)}`);
        break;
      }
    }

    return res.status(200).send('OK');
  });
});

// ─── ADMIN CREDIT COINS ───
const adminCreditCoins = (req, res) => {
  runSecureHandler(req, res, { requireJson: true, requireAppCheck: false }, async () => {
    if (req.method !== 'POST') return sendError(res, 405, 'Method Not Allowed');

    let callerUid, callerEmail, decoded;
    try {
      decoded = await verifyUser(req);
      callerUid = decoded.uid;
      callerEmail = (decoded.email || '').toLowerCase();
    } catch {
      return sendError(res, 401, 'Unauthorized');
    }

    const isDbAdmin = await verifyAdminStatus(callerUid);
    if (!decoded.admin || !isDbAdmin) {
      return sendError(res, 403, 'Forbidden — solo los administradores autorizados pueden acreditar coins');
    }

    let oneMinuteCount = 0;
    let twentyFourHourCoins = 0;
    try {
      const recentCreditsSnap = await db.collection('admin_logs')
        .where('adminUid', '==', callerUid)
        .get();

      const now = Date.now();
      const oneMinuteAgoMillis = now - 60000;
      const twentyFourHoursAgoMillis = now - 24 * 60 * 60 * 1000;

      recentCreditsSnap.forEach(doc => {
        const data = doc.data();
        if (data.action === 'manual_credit') {
          const ts = data.timestamp?.toMillis?.() || 0;
          if (ts >= oneMinuteAgoMillis) {
            oneMinuteCount++;
          }
          if (ts >= twentyFourHoursAgoMillis) {
            twentyFourHourCoins += Number(data.coins) || 0;
          }
        }
      });

      if (oneMinuteCount >= 5) {
        return sendError(res, 429, 'Demasiadas acreditaciones manuales. Límite de 5 por minuto.');
      }
    } catch (err) {
      console.error('[adminCreditCoins] Error checking admin limits in memory:', err.message);
    }

    const { targetUid, coins } = req.body;
    if (!targetUid || coins === undefined || coins === null || isNaN(Number(coins)) || Number(coins) === 0) {
      return sendError(res, 400, 'targetUid y coins (!= 0) requeridos');
    }

    let amount = Number(coins);
    if (amount <= 0) return sendError(res, 400, 'El monto debe ser mayor a cero');
    amount = Math.min(amount, 500);

    if (twentyFourHourCoins + amount > 1000) {
      return sendError(res, 400, `Límite diario excedido. Este administrador ya ha acreditado ${twentyFourHourCoins} monedas en las últimas 24 horas (límite máximo de 1000).`);
    }

    try {
      await addCoinsToWallet(targetUid, amount);

      await db.collection('payments').add({
        uid:        targetUid,
        coins:      amount,
        planId:     'admin_credit',
        gateway:    'admin',
        status:     'completed',
        note:       `Acreditado manualmente por CEO (${callerUid.slice(0, 8)})`,
        createdAt:  admin.firestore.FieldValue.serverTimestamp(),
        completedAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      await db.collection('admin_logs').add({
        action: 'manual_credit',
        adminUid: callerUid,
        adminEmail: callerEmail,
        targetUid,
        coins: amount,
        timestamp: admin.firestore.FieldValue.serverTimestamp()
      });

      console.log(`[adminCreditCoins] ✅ ${amount} 💎 → uid=${maskId(targetUid)} por admin=${maskId(callerUid)}`);
      return res.status(200).json({ ok: true, credited: amount, targetUid });

    } catch (err) {
      return sendError(res, 500, 'Error interno del servidor.');
    }
  });
};

const createPersonalCryptoPayment = (req, res) => {
  runSecureHandler(req, res, { requireJson: true }, async () => {
    if (req.method !== 'POST') return sendError(res, 405, 'Method Not Allowed');

    const parsed = createCryptoPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(res, 400, 'Datos de pago inválidos.');
    }

    let uid;
    try {
      const decoded = await verifyUser(req);
      uid = decoded.uid;
    } catch {
      return sendError(res, 401, 'Unauthorized');
    }

    const isCryptoLimited = await isRateLimited(uid, 'crypto_payment_uid_limit', 3, 60000);
    if (isCryptoLimited) {
      return sendError(res, 429, 'Demasiadas solicitudes de pago crypto. Por favor espera un minuto.');
    }

    const { planId, region = 'es' } = req.body;

    const activePricing = await fetchRegionalPricing();
    const pricing = getPricingForRegion(activePricing, region);
    const coins = getCoinsForPlan(planId);

    if (!pricing || !coins) {
      return sendError(res, 400, 'planId o region inválidos');
    }

    const serverPrice = getPriceForPlan(pricing, planId);
    if (!serverPrice) {
      return sendError(res, 400, 'Precio no encontrado');
    }

    // Wallet receptora personal.
    const payAddress = process.env.PERSONAL_TRC20_WALLET || 'TGjRXsoqQpSNuHWFf55kJiA4hqP7k6t54K';

    // Generar un monto único sumando decimales aleatorios para evitar colisiones
    let payAmount;
    let attempts = 0;
    let collision = true;

    while (collision && attempts < 20) {
      attempts++;
      const randomDecimals = (Math.floor(Math.random() * 9800) + 100) / 1000000;
      payAmount = Number((serverPrice + randomDecimals).toFixed(6));

      // Verificar si hay alguna orden en espera (waiting) con esta cantidad en los últimos 25 minutos
      const cutoff = admin.firestore.Timestamp.fromDate(new Date(Date.now() - 25 * 60 * 1000));
      const doubleCheck = await db.collection('pending_crypto_payments')
        .where('payAddress', '==', payAddress)
        .where('payAmount', '==', payAmount)
        .where('status', '==', 'waiting')
        .where('createdAt', '>=', cutoff)
        .limit(1)
        .get();

      if (doubleCheck.empty) {
        collision = false;
      }
    }

    if (collision) {
      return sendError(res, 503, 'El sistema está ocupado. Intenta de nuevo en unos minutos.');
    }

    const paymentId = `personal_${crypto.randomUUID()}`;
    const expirationTime = admin.firestore.Timestamp.fromDate(new Date(Date.now() + 20 * 60 * 1000));

    try {
      await db.collection('pending_crypto_payments').doc(paymentId).set({
        uid,
        planId,
        coins,
        gateway: 'personal_crypto',
        paymentId,
        payAddress,
        payAmount,
        currency: 'usdt_trc20',
        status: 'waiting',
        expiresAt: expirationTime,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      console.log(`[createPersonalCryptoPayment] Creada orden USDT TRC-20 por ${payAmount} para uid=${maskId(uid)}`);

      return res.status(200).json({
        ok: true,
        payAddress,
        payAmount,
        paymentId,
        expiresAt: expirationTime.toDate().toISOString(),
        coins,
      });

    } catch (err) {
      console.error('[createPersonalCryptoPayment] Error guardando en BD:', err.message);
      return sendError(res, 500, 'Error interno guardando la solicitud de pago.');
    }
  });
};

const checkPersonalCryptoPayments = async (event) => {
  console.log('[checkPersonalCryptoPayments] Iniciando verificación periódica de depósitos...');
  
  const payAddress = process.env.PERSONAL_TRC20_WALLET || 'TGjRXsoqQpSNuHWFf55kJiA4hqP7k6t54K';
  
  try {
    const now = Date.now();
    const cutoffTime = admin.firestore.Timestamp.fromDate(new Date(now - 30 * 60 * 1000));
    
    const pendingSnap = await db.collection('pending_crypto_payments')
      .where('payAddress', '==', payAddress)
      .where('status', '==', 'waiting')
      .where('createdAt', '>=', cutoffTime)
      .get();
      
    if (pendingSnap.empty) {
      console.log('[checkPersonalCryptoPayments] No hay pagos pendientes por verificar.');
      try {
        await db.collection('system_status').doc('personal_crypto_checker').set({
          lastRun: admin.firestore.FieldValue.serverTimestamp(),
          status: 'ok',
          walletChecked: payAddress,
          pendingCount: 0,
          errorMsg: '',
          updatedAt: admin.firestore.FieldValue.serverTimestamp()
        }, { merge: true });
      } catch (dbErr) {
        console.error('[checkPersonalCryptoPayments] Error escribiendo status vacío:', dbErr.message);
      }
      return null;
    }
    
    const pendingPaymentsMap = {};
    pendingSnap.forEach(doc => {
      const data = doc.data();
      pendingPaymentsMap[Number(data.payAmount).toFixed(6)] = {
        id: doc.id,
        ...data
      };
    });
    
    console.log(`[checkPersonalCryptoPayments] Encontrados ${pendingSnap.size} pagos pendientes. Consultando blockchain de TRON...`);
    
    const usdtContractAddress = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
    const tronGridUrl = `https://api.trongrid.io/v1/accounts/${payAddress}/transactions/trc20`;
    
    const response = await axios.get(tronGridUrl, {
      params: {
        limit: 25,
        only_confirmed: true,
        contract_address: usdtContractAddress
      },
      timeout: 10000
    });
    
    if (!response.data || !response.data.data) {
      console.warn('[checkPersonalCryptoPayments] Respuesta inválida de TronGrid');
      try {
        await db.collection('system_status').doc('personal_crypto_checker').set({
          lastRun: admin.firestore.FieldValue.serverTimestamp(),
          status: 'error',
          errorMsg: 'Respuesta inválida de TronGrid',
          walletChecked: payAddress,
          pendingCount: pendingSnap.size,
          updatedAt: admin.firestore.FieldValue.serverTimestamp()
        }, { merge: true });
      } catch (dbErr) { /* ignore */ }
      return null;
    }
    
    const txs = response.data.data;
    console.log(`[checkPersonalCryptoPayments] Recibidas ${txs.length} transacciones TRC-20 confirmadas de la red.`);
    
    let matchedCount = 0;
    for (const tx of txs) {
      if (tx.to !== payAddress) continue;
      
      const value = Number(tx.value) / 1000000;
      const amountKey = value.toFixed(6);
      
      const matchedOrder = pendingPaymentsMap[amountKey];
      if (matchedOrder) {
        const txTime = tx.block_timestamp || Date.now();
        const orderTime = matchedOrder.createdAt.toMillis();
        
        if (txTime < orderTime - 60000) {
          console.log(`[checkPersonalCryptoPayments] Transacción con monto coincidente ${amountKey} es demasiado antigua.`);
          continue;
        }
        
        const paymentId = matchedOrder.paymentId;
        const uid = matchedOrder.uid;
        const planId = matchedOrder.planId;
        const coins = matchedOrder.coins;
        const txHash = tx.transaction_id;
        
        console.log(`[checkPersonalCryptoPayments] Coincidencia encontrada! Orden=${paymentId}, Uid=${maskId(uid)}, TxHash=${txHash}`);
        matchedCount++;
        
        const payDocRef = db.collection('pending_crypto_payments').doc(paymentId);
        const userDocRef = db.collection('users').doc(uid);
        
        try {
          await db.runTransaction(async (txDb) => {
            const paySnap = await txDb.get(payDocRef);
            if (!paySnap.exists || paySnap.data().status === 'completed') {
              return;
            }
            
            const userSnap = await txDb.get(userDocRef);
            if (!userSnap.exists) {
              txDb.set(userDocRef, {
                email: 'crypto_customer@fairdrawapp.com',
                createdAt: admin.firestore.FieldValue.serverTimestamp(),
                coins: 0,
                coinBatches: []
              }, { merge: true });
            }
            const userData = userSnap.exists ? userSnap.data() : {};
            
            let batches = userData.coinBatches || [];
            const expiresAt = admin.firestore.Timestamp.fromDate(new Date(Date.now() + 365*24*60*60*1000));
            batches.push({ amount: coins, expiresAt });
            const consolidated = consolidateBatches(batches);
            const validCoins = consolidated.reduce((acc, b) => acc + b.amount, 0);
            
            const isSubscription = ['rookie', 'player', 'pro_sub', 'star', 'legend'].includes(planId);
            const updateFields = {
              coins: validCoins,
              coinBatches: consolidated,
              updatedAt: admin.firestore.FieldValue.serverTimestamp()
            };
            if (isSubscription) {
              updateFields.plan = planId;
              updateFields.planExpiresAt = admin.firestore.Timestamp.fromDate(new Date(Date.now() + 32*24*60*60*1000));
            }
            txDb.set(userDocRef, updateFields, { merge: true });
            
            txDb.set(payDocRef, {
              status: 'completed',
              completedAt: admin.firestore.FieldValue.serverTimestamp(),
              txHash: txHash
            }, { merge: true });
            
            const historyRef = db.collection('payments').doc(paymentId);
            txDb.set(historyRef, {
              uid,
              planId,
              coins,
              gateway: 'personal_crypto',
              paymentId,
              orderId: paymentId,
              payAddress,
              payAmount: value,
              currency: 'usdt_trc20',
              txHash,
              status: 'completed',
              paidAt: admin.firestore.FieldValue.serverTimestamp(),
              completedAt: admin.firestore.FieldValue.serverTimestamp(),
            });
          });
          
          console.log(`[checkPersonalCryptoPayments] ✅ Acreditación exitosa de ${coins} gemas para uid=${maskId(uid)}`);
          await writeAuditLog('payment_success', uid, { planId, coins, gateway: 'personal_crypto', paymentId, txHash });
          
        } catch (txErr) {
          console.error(`[checkPersonalCryptoPayments] Error acreditando pago de orden ${paymentId}:`, txErr.message);
        }
      }
    }
    
    const expiredSnap = await db.collection('pending_crypto_payments')
      .where('payAddress', '==', payAddress)
      .where('status', '==', 'waiting')
      .where('expiresAt', '<', admin.firestore.Timestamp.fromMillis(now))
      .get();
      
    if (!expiredSnap.empty) {
      const batch = db.batch();
      expiredSnap.forEach(doc => {
        batch.update(doc.ref, { status: 'expired', updatedAt: admin.firestore.FieldValue.serverTimestamp() });
      });
      await batch.commit();
      console.log(`[checkPersonalCryptoPayments] Marcadas ${expiredSnap.size} órdenes como expiradas.`);
    }

    try {
      await db.collection('system_status').doc('personal_crypto_checker').set({
        lastRun: admin.firestore.FieldValue.serverTimestamp(),
        status: 'ok',
        walletChecked: payAddress,
        pendingCount: pendingSnap.size,
        matchedCount,
        errorMsg: '',
        updatedAt: admin.firestore.FieldValue.serverTimestamp()
      }, { merge: true });
    } catch (dbErr) {
      console.error('[checkPersonalCryptoPayments] Error escribiendo status final:', dbErr.message);
    }
    
  } catch (err) {
    console.error('[checkPersonalCryptoPayments] Error crítico en listener programado:', err.message);
    try {
      await db.collection('system_status').doc('personal_crypto_checker').set({
        lastRun: admin.firestore.FieldValue.serverTimestamp(),
        status: 'error',
        errorMsg: err.message,
        walletChecked: payAddress,
        updatedAt: admin.firestore.FieldValue.serverTimestamp()
      }, { merge: true });
    } catch (dbErr) { /* ignore */ }
  }
  
  return null;
};

module.exports = {
  lemonSqueezyWebhook: lemonApp,
  createCheckout,
  createCryptoPayment,
  cryptoWebhook: cryptoApp,
  revenuecatWebhook: rcApp,
  adminCreditCoins,
  createPersonalCryptoPayment,
  checkPersonalCryptoPayments
};
