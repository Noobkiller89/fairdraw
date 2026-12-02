const { admin, db } = require('../config/init');

const REGIONAL_PRICING = {
  es: { oneshot: 1.99, starter: 4.99, creator: 12.99, pro: 22.99, agency: 39.99, player: 9.40, pro_sub: 18.90, star: 28.40, legend: 46.50, currency: 'USD' },
  en: { oneshot: 1.99, starter: 6.99, creator: 17.99, pro: 34.99, agency: 59.99, player: 9.40, pro_sub: 18.90, star: 28.40, legend: 46.50, currency: 'USD' },
  pt: { oneshot: 1.99, starter: 4.99, creator: 12.99, pro: 22.99, agency: 39.99, player: 9.40, pro_sub: 18.90, star: 28.40, legend: 46.50, currency: 'USD' },
  ru: { oneshot: 1.99, starter: 6.99, creator: 17.99, pro: 34.99, agency: 59.99, player: 9.40, pro_sub: 18.90, star: 28.40, legend: 46.50, currency: 'USD' },
  ar: { oneshot: 1.99, starter: 6.99, creator: 17.99, pro: 34.99, agency: 59.99, player: 9.40, pro_sub: 18.90, star: 28.40, legend: 46.50, currency: 'USD' },
};

const COINS_MAP = { oneshot: 2, starter: 5, creator: 15, pro: 30, agency: 60, starter_ww: 5, creator_ww: 15, pro_ww: 30, agency_ww: 60, rookie: 2, player: 6, pro_sub: 15, star: 40, legend: 100 };

function getCoinsForPlan(planId) {
  switch (planId) {
    case 'oneshot': return 2;
    case 'starter': case 'starter_ww': return 5;
    case 'creator': case 'creator_ww': return 15;
    case 'pro':     case 'pro_ww':     return 30;
    case 'agency':  case 'agency_ww':  return 60;
    case 'rookie':  return 2;
    case 'player':  return 6;
    case 'pro_sub': return 15;
    case 'star':    return 40;
    case 'legend':  return 100;
    default: {
      // Mapeo de Stripe Product IDs (prod_xxx) → coins
      // Esto permite que el webhook de RevenueCat acredite diamantes
      // cuando envía el product_id de Stripe en vez del planId interno
      const STRIPE_PRODUCT_MAP = {
        // Suscripciones
        'prod_UgdnFce1mg4avz': 2,   // Plan_Basic (rookie)
        'prod_Uh4gzBbQftOPNu': 6,   // Plan_Influencer (player)
        'prod_Uh5Le99yEb7cAW': 15,  // Plan_Viral (pro_sub)
        'prod_Uh6Iv3DLeFB3eE': 40,  // Plan_Elite (star)
        'prod_Uh6UneM4Zzfmvf': 100, // Plan_Legend (legend)
        // Packs de recarga
        'prod_UhSxQegyiqkMqu': 2,   // OneShot_Pack
        'prod_UhTGaZgYaAX3GO': 5,   // Starter_Pack
        'prod_UhTQmMzeW24En8': 15,  // Creator_Pack
        'prod_UhTUCoyquAbFL7': 30,  // Pro_Pack
        'prod_UhTaPX7JMS62aY': 60,  // Agency_Pack
        // Packs Worldwide
        'prod_UiE7HTWll8hnlf': 5,   // Starter_Pack_Worldwide
        'prod_UiECU0Aimc8GvE': 15,  // Creator_Pack_Worldwide
        'prod_UiEGW0S8mAjQPv': 30,  // Pro_Pack_Worldwide
        'prod_UiEJjuh1T7jiGS': 60,  // Agency_Pack_Worldwide
      };
      return STRIPE_PRODUCT_MAP[planId] || 0;
    }
  }
}


function getPricingForRegion(activePricing, region) {
  if (!activePricing) return undefined;
  switch (region) {
    case 'es': return activePricing.es;
    case 'en': return activePricing.en;
    case 'pt': return activePricing.pt;
    case 'ru': return activePricing.ru;
    case 'ar': return activePricing.ar;
    default:   return undefined;
  }
}

function getPriceForPlan(pricingObj, planId) {
  if (!pricingObj) return undefined;
  switch (planId) {
    case 'oneshot': return pricingObj.oneshot;
    case 'starter': return pricingObj.starter;
    case 'creator': return pricingObj.creator;
    case 'pro':     return pricingObj.pro;
    case 'agency':  return pricingObj.agency;
    case 'rookie':  return pricingObj.rookie;
    case 'player':  return pricingObj.player;
    case 'pro_sub': return pricingObj.pro_sub;
    case 'star':    return pricingObj.star;
    case 'legend':  return pricingObj.legend;
    default:        return undefined;
  }
}

async function fetchRegionalPricing() {
  try {
    const docRef = db.collection('config').doc('pricing');
    const docSnap = await docRef.get();
    if (docSnap.exists) {
      return docSnap.data();
    }
  } catch (err) {
    console.error('[Pricing Config] Error fetching dynamic pricing, falling back:', err.message);
  }
  return REGIONAL_PRICING;
}

function consolidateBatches(batches) {
  const nowMillis = Date.now();
  let active = (batches || []).filter(b => {
    if (!b || b.amount <= 0) return false;
    if (!b.expiresAt) return false;
    const t = typeof b.expiresAt.toMillis === 'function' ? b.expiresAt.toMillis() : new Date(b.expiresAt).getTime();
    return t > nowMillis;
  });

  active.sort((a, b) => {
    const tA = typeof a.expiresAt.toMillis === 'function' ? a.expiresAt.toMillis() : new Date(a.expiresAt).getTime();
    const tB = typeof b.expiresAt.toMillis === 'function' ? b.expiresAt.toMillis() : new Date(b.expiresAt).getTime();
    return tA - tB;
  });

  if (active.length > 100) {
    const numToMerge = active.length - 99;
    const toMerge = active.slice(0, numToMerge);
    const rest = active.slice(numToMerge);

    let sumAmount = 0;
    let minExpiryMillis = Infinity;

    for (const b of toMerge) {
      sumAmount += b.amount;
      const t = typeof b.expiresAt.toMillis === 'function' ? b.expiresAt.toMillis() : new Date(b.expiresAt).getTime();
      if (t < minExpiryMillis) {
        minExpiryMillis = t;
      }
    }

    const mergedBatch = {
      amount: sumAmount,
      expiresAt: admin.firestore.Timestamp.fromMillis(minExpiryMillis)
    };

    active = [mergedBatch, ...rest];
  }

  return active;
}

async function addCoinsToWallet(uid, amountToAdd) {
  const expiresAt = admin.firestore.Timestamp.fromDate(new Date(Date.now() + 365*24*60*60*1000));
  const newBatch = { amount: amountToAdd, expiresAt };
  await db.runTransaction(async (tx) => {
    const userRef = db.collection('users').doc(uid);
    const doc = await tx.get(userRef);
    const data = doc.exists ? doc.data() : {};
    let batches = data.coinBatches || [];
    batches.push(newBatch);
    
    const consolidated = consolidateBatches(batches);
    const validCoins = consolidated.reduce((acc, b) => acc + b.amount, 0);
    
    tx.set(userRef, { coins: validCoins, coinBatches: consolidated, updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
  });
}

async function deductCoinsFromWallet(uid, amount, allowPartial = true) {
  const userRef = db.collection('users').doc(uid);
  return db.runTransaction(async (tx) => {
    const doc = await tx.get(userRef);
    const data = doc.exists ? doc.data() : {};
    let batches = data.coinBatches || [];
    let consolidated = consolidateBatches(batches);
    const currentVersion = data.walletVersion || 0;

    if (doc.exists && data.walletVersion !== undefined && data.walletVersion !== currentVersion) {
      throw new Error('Wallet version mismatch');
    }

    const beforeCoins = consolidated.reduce((acc, b) => acc + b.amount, 0);

    let remaining = amount;
    for (let b of consolidated) {
      if (remaining <= 0) break;
      if (b.amount >= remaining) {
        b.amount -= remaining;
        remaining = 0;
      } else {
        remaining -= b.amount;
        b.amount = 0;
      }
    }

    if (remaining > 0 && !allowPartial) {
      throw new Error('INSUFFICIENT_COINS');
    }

    const finalBatches = consolidateBatches(consolidated);
    const validTotal = finalBatches.reduce((acc, b) => acc + b.amount, 0);

    tx.set(userRef, { coins: validTotal, coinBatches: finalBatches, walletVersion: currentVersion + 1 }, { merge: true });

    const logRef = db.collection('admin_logs').doc();
    tx.set(logRef, {
      action: 'deduct_coins',
      uid: uid,
      details: { amount, beforeCoins, afterCoins: validTotal },
      timestamp: admin.firestore.FieldValue.serverTimestamp()
    });

    return { success: true, deducted: amount - (remaining > 0 ? remaining : 0) };
  });
}

function calculateExtraCoins(totalComments) {
  if (!totalComments || totalComments <= 2000) return 0;
  if (totalComments <= 5000) return 2;
  if (totalComments <= 15000) return 5;
  if (totalComments <= 30000) return 9;
  if (totalComments <= 50000) return 14;
  const extraAbove50k = totalComments - 50000;
  const blocks = Math.ceil(extraAbove50k / 10000);
  return 14 + (blocks * 5);
}

// Sorteos estándar (aleatorio) sin suscripción — escala por volumen.
// ≤300 gratis; luego la suscripción siempre es más barata que diamantes para >10 sorteos/mes.
function calculateStandardCoins(totalComments) {
  if (!totalComments || totalComments <= 300)  return 0; // gratis
  if (totalComments <= 2000)                   return 1;
  if (totalComments <= 5000)                   return 3;
  if (totalComments <= 15000)                  return 5;
  if (totalComments <= 30000)                  return 8;
  if (totalComments <= 50000)                  return 12;
  const extraAbove50k = totalComments - 50000;
  const blocks = Math.ceil(extraAbove50k / 10000);
  return 12 + (blocks * 4);
}

// CRITICAL: Sorteos con IA — escala agresiva para garantizar margen en posts masivos.
function calculateAICoins(totalComments) {
  if (!totalComments || totalComments <= 2000)  return 1;
  if (totalComments <= 5000)                    return 4;
  if (totalComments <= 15000)                   return 8;
  if (totalComments <= 30000)                   return 15;
  if (totalComments <= 50000)                   return 22;
  if (totalComments <= 75000)                   return 35;
  if (totalComments <= 100000)                  return 50;
  const extraAbove100k = totalComments - 100000;
  const blocks = Math.ceil(extraAbove100k / 10000);
  return 50 + (blocks * 12);
}

function hasActiveSubscription(userData) {
  if (!userData) return false;
  const plan = userData.plan;
  if (!plan || plan === 'none') return false;
  const plans = ['rookie', 'player', 'pro_sub', 'star', 'legend'];
  if (!plans.includes(plan)) return false;
  
  if (userData.planExpiresAt) {
    const expires = userData.planExpiresAt.toMillis ? userData.planExpiresAt.toMillis() : new Date(userData.planExpiresAt).getTime();
    if (expires < Date.now()) return false;
  }
  return true;
}

function getPlanCommentLimit(plan) {
  switch (plan) {
    case 'rookie': return 300;
    case 'player': return 2000;
    case 'pro_sub': return 5000;
    case 'star': return 15000;
    case 'legend': return 50000;
    default: return 0;
  }
}

module.exports = {
  REGIONAL_PRICING,
  COINS_MAP,
  getCoinsForPlan,
  getPricingForRegion,
  getPriceForPlan,
  fetchRegionalPricing,
  consolidateBatches,
  addCoinsToWallet,
  deductCoinsFromWallet,
  calculateExtraCoins,
  calculateStandardCoins,
  calculateAICoins,
  hasActiveSubscription,
  getPlanCommentLimit
};
