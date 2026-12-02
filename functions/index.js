/**
 * FAIRDRAW — Firebase Cloud Functions Entry Point (Lazy Loaded)
 */

const { onRequest } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const functions = require('firebase-functions/v1');
const { corsOptions } = require('./src/config/cors');
// ─── 1. SESSIONS ───
exports.proxyImage = onRequest({ invoker: 'public', cors: corsOptions, cpu: 0.25, maxInstances: 3 }, (req, res) => {
  return require('./src/handlers/sessions').proxyImage(req, res);
});

exports.getSession = onRequest({ invoker: 'public', cors: corsOptions, timeoutSeconds: 300, maxInstances: 1, cpu: 0.25, secrets: ['ENCRYPTION_KEY'] }, (req, res) => {
  return require('./src/handlers/sessions').getSession(req, res);
});

exports.reportSession = onRequest({ invoker: 'public', cors: corsOptions, timeoutSeconds: 300, maxInstances: 1, cpu: 0.25 }, (req, res) => {
  return require('./src/handlers/sessions').reportSession(req, res);
});

exports.testSession = onRequest({ invoker: 'public', cors: corsOptions, timeoutSeconds: 300, maxInstances: 1, cpu: 0.25, secrets: ['ENCRYPTION_KEY'] }, (req, res) => {
  return require('./src/handlers/sessions').testSession(req, res);
});

exports.getResults = onRequest({ invoker: 'public', cors: corsOptions, timeoutSeconds: 300, maxInstances: 1, cpu: 0.25, secrets: ['ENCRYPTION_KEY'] }, (req, res) => {
  return require('./src/handlers/sessions').getResults(req, res);
});

exports.checkScraperStatus = onRequest({ invoker: 'public', cors: corsOptions, timeoutSeconds: 300, maxInstances: 1, cpu: 0.25 }, (req, res) => {
  return require('./src/handlers/sessions').checkScraperStatus(req, res);
});

// TEMPORARY DEBUG ENDPOINT (TO BE REMOVED)
exports.getDebugLogs = onRequest({ invoker: 'public', cors: corsOptions }, async (req, res) => {
  try {
    const admin = require('firebase-admin');
    if (!admin.apps.length) admin.initializeApp();
    const db = admin.firestore();
    const sorteos = await db.collection('sorteos').orderBy('createdAt', 'desc').limit(3).get();
    let result = [];
    for (const s of sorteos.docs) {
       const data = s.data();
       const commentsSnap = await s.ref.collection('comments').get();
       result.push({
          id: s.id,
          url: data.url,
          platform: data.platform,
          status: data.status,
          extractedCount: data.extractedCount,
          estimatedComments: data.estimatedComments,
          actualCommentsSaved: commentsSnap.size
       });
    }
    res.json(result);
  } catch (e) {
    res.status(500).send(e.message);
  }
});

// ─── 2. DRAWS ───
exports.extractComments = onRequest({ invoker: 'public', cors: corsOptions, timeoutSeconds: 300, maxInstances: 1, cpu: 0.25, secrets: ['ENCRYPTION_KEY'] }, (req, res) => {
  return require('./src/handlers/extractComments')(req, res);
});

exports.finalizeSorteo = onRequest({ invoker: 'public', cors: corsOptions, cpu: 0.25, maxInstances: 3, secrets: ['ENCRYPTION_KEY'] }, (req, res) => {
  return require('./src/handlers/finalizeSorteo')(req, res);
});

exports.finalizeFileDraw = onRequest({ invoker: 'public', cors: corsOptions, timeoutSeconds: 60, maxInstances: 2, cpu: 0.25, secrets: ['ENCRYPTION_KEY'] }, (req, res) => {
  return require('./src/handlers/finalizeFileDraw')(req, res);
});



const { onDocumentCreated, onDocumentUpdated } = require('firebase-functions/v2/firestore');
exports.onDrawCreated = onDocumentCreated({ document: 'sorteos/{drawId}', timeoutSeconds: 540, memory: '512MiB', cpu: 1, maxInstances: 20, secrets: ['RAPIDAPI_KEY', 'RAPIDAPI_TIKTOK_KEY', 'ENCRYPTION_KEY'] }, (event) => {
  return require('./src/handlers/processDraw').processDraw(event);
});
exports.onDrawUpdated = onDocumentUpdated({ document: 'sorteos/{drawId}', timeoutSeconds: 540, memory: '512MiB', cpu: 1, maxInstances: 20, secrets: ['RAPIDAPI_KEY', 'RAPIDAPI_TIKTOK_KEY', 'ENCRYPTION_KEY'] }, (event) => {
  return require('./src/handlers/processDraw').processDraw(event);
});

exports.confirmDraw = onRequest({ invoker: 'public', cors: corsOptions, timeoutSeconds: 30, maxInstances: 2, cpu: 0.25 }, (req, res) => {
  return require('./src/handlers/draws').confirmDraw(req, res);
});

exports.cancelDraw = onRequest({ invoker: 'public', cors: corsOptions, timeoutSeconds: 60, maxInstances: 2, cpu: 0.25, secrets: ['ENCRYPTION_KEY'] }, (req, res) => {
  return require('./src/handlers/draws').cancelDraw(req, res);
});

exports.spendCoin = onRequest({ invoker: 'public', cors: corsOptions, timeoutSeconds: 300, maxInstances: 1, cpu: 0.25, secrets: ['ENCRYPTION_KEY'] }, (req, res) => {
  return require('./src/handlers/draws').spendCoin(req, res);
});

exports.refundFailedRun = onRequest({ invoker: 'public', cors: corsOptions, timeoutSeconds: 300, maxInstances: 1, cpu: 0.25 }, (req, res) => {
  return require('./src/handlers/draws').refundFailedRun(req, res);
});

exports.cleanupStuckRuns = onSchedule({ schedule: 'every 5 minutes', timeZone: 'UTC', cpu: 0.25, memory: '256MiB' }, (event) => {
  return require('./src/handlers/draws').cleanupStuckRuns(event);
});

// ─── 3. BILLING ───
exports.lemonSqueezyWebhook = onRequest({ secrets: ['LEMON_SECRET'], cpu: 0.25, maxInstances: 2 }, (req, res) => {
  return require('./src/handlers/billing').lemonSqueezyWebhook(req, res);
});

exports.createCheckout = onRequest({ invoker: 'public', cors: corsOptions, timeoutSeconds: 300, maxInstances: 1, cpu: 0.25, secrets: ['LEMON_API_KEY', 'LEMON_STORE_ID', 'LEMON_VARIANTS'] }, (req, res) => {
  return require('./src/handlers/billing').createCheckout(req, res);
});

exports.createCryptoPayment = onRequest({ invoker: 'public', cors: corsOptions, timeoutSeconds: 300, maxInstances: 1, cpu: 0.25, secrets: ['NOWPAY_KEY'] }, (req, res) => {
  return require('./src/handlers/billing').createCryptoPayment(req, res);
});

exports.cryptoWebhook = onRequest({ secrets: ['NOWPAY_IPN_SECRET', 'NOWPAY_KEY'], cpu: 0.25, maxInstances: 2 }, (req, res) => {
  return require('./src/handlers/billing').cryptoWebhook(req, res);
});

exports.revenuecatWebhook = onRequest({ cpu: 0.25, maxInstances: 2, secrets: ['REVENUECAT_SECRET'] }, (req, res) => {
  return require('./src/handlers/billing').revenuecatWebhook(req, res);
});

exports.adminCreditCoins = onRequest({ invoker: 'public', cors: corsOptions, timeoutSeconds: 300, maxInstances: 1, cpu: 0.25 }, (req, res) => {
  return require('./src/handlers/billing').adminCreditCoins(req, res);
});

exports.createPersonalCryptoPayment = onRequest({ invoker: 'public', cors: corsOptions, timeoutSeconds: 300, maxInstances: 1, cpu: 0.25, secrets: ['PERSONAL_TRC20_WALLET'] }, (req, res) => {
  return require('./src/handlers/billing').createPersonalCryptoPayment(req, res);
});

exports.checkPersonalCryptoPayments = onSchedule({ schedule: 'every 1 minutes', timeZone: 'UTC', cpu: 0.25, memory: '256MiB', secrets: ['PERSONAL_TRC20_WALLET'] }, (event) => {
  return require('./src/handlers/billing').checkPersonalCryptoPayments(event);
});

// ─── 4. USERS ───
exports.getUserSorteos = onRequest({ invoker: 'public', cors: corsOptions, timeoutSeconds: 60, maxInstances: 5, cpu: 0.25, secrets: ['ENCRYPTION_KEY'] }, (req, res) => {
  return require('./src/handlers/users').getUserSorteos(req, res);
});

exports.onUserCreated = functions.runWith({
  secrets: ['ENCRYPTION_KEY', 'BREVO_API_KEY']
}).auth.user().onCreate((user) => {
  return require('./src/handlers/users').onUserCreated(user);
});

exports.onUserUpdated = functions.firestore.document('users/{uid}').onUpdate((change, context) => {
  return require('./src/handlers/users').onUserUpdated(change, context);
});

exports.revokeTokens = onRequest({ invoker: 'public', timeoutSeconds: 60, maxInstances: 1, cpu: 0.25 }, (req, res) => {
  return require('./src/handlers/users').revokeTokens(req, res);
});

exports.deleteAccount = onRequest({ invoker: 'public', cors: corsOptions, timeoutSeconds: 300, maxInstances: 1, cpu: 0.25 }, (req, res) => {
  return require('./src/handlers/users').deleteAccount(req, res);
});

exports.adminDeleteUser = onRequest({ invoker: 'public', cors: corsOptions, timeoutSeconds: 300, maxInstances: 1, cpu: 0.25 }, (req, res) => {
  return require('./src/handlers/users').adminDeleteUser(req, res);
});

exports.adminGetSorteosLog = onRequest({ invoker: 'public', cors: corsOptions, timeoutSeconds: 300, maxInstances: 1, cpu: 0.25, secrets: ['ENCRYPTION_KEY'] }, (req, res) => {
  return require('./src/handlers/users').adminGetSorteosLog(req, res);
});


exports.setUserRegion = onRequest({ invoker: 'public', cors: corsOptions, maxInstances: 2, cpu: 0.25, memory: '256MiB' }, (req, res) => {
  return require('./src/handlers/users').setUserRegion(req, res);
});


// ─── 5. CONTENT ───
exports.uploadFlyer = onRequest({ invoker: 'public', cors: corsOptions, timeoutSeconds: 300, maxInstances: 1, cpu: 0.25 }, (req, res) => {
  return require('./src/handlers/content').uploadFlyer(req, res);
});

exports.renderCert = onRequest({ invoker: 'public', cors: corsOptions, cpu: 0.25, maxInstances: 3 }, (req, res) => {
  return require('./src/handlers/content').renderCert(req, res);
});

exports.finalizeTerms = onRequest({ invoker: 'public', cors: corsOptions, timeoutSeconds: 30, maxInstances: 1, cpu: 0.25, secrets: ['ENCRYPTION_KEY'] }, (req, res) => {
  return require('./src/handlers/content').finalizeTerms(req, res);
});// Force redeploy to bypass "No changes detected" cache

exports.translateBlogPost = onRequest({ invoker: 'public', cors: corsOptions, timeoutSeconds: 300, maxInstances: 2, cpu: 0.25, memory: '512MiB', secrets: ['GEMINI_API_KEY'] }, (req, res) => {
  return require('./src/handlers/content').translateBlogPost(req, res);
});

exports.renderBlogPost = onRequest({ invoker: 'public', cors: corsOptions, cpu: 0.25, maxInstances: 5, memory: '256MiB' }, (req, res) => {
  return require('./src/handlers/content').renderBlogPost(req, res);
});

exports.renderSitemap = onRequest({ invoker: 'public', cors: corsOptions, cpu: 0.25, maxInstances: 2, memory: '256MiB' }, (req, res) => {
  return require('./src/handlers/content').renderSitemap(req, res);
});

exports.gdprAutoPurge = onSchedule({ schedule: '0 0 * * 0', timeZone: 'UTC', cpu: 0.25, memory: '256MiB' }, (event) => {
  return require('./src/handlers/content').gdprAutoPurge(event);
});

exports.sitemap = onRequest({ invoker: 'public', cpu: 0.25, maxInstances: 1, memory: '256MiB' }, (req, res) => {
  return require('./src/handlers/content').sitemap(req, res);
});

exports.renderLandingPage = onRequest({ invoker: 'public', cors: corsOptions, cpu: 0.25, maxInstances: 10, memory: '256MiB' }, (req, res) => {
  return require('./src/handlers/content').renderLandingPage(req, res);
});

// ─── 6. AI ───
exports.processAIWinners = onRequest({ invoker: 'public', cors: corsOptions, timeoutSeconds: 300, maxInstances: 1, cpu: 0.25, secrets: ['GEMINI_API_KEY', 'ENCRYPTION_KEY'] }, (req, res) => {
  return require('./src/handlers/processAIWinners')(req, res);
});

exports.adminCropImage = onRequest({ invoker: 'public', timeoutSeconds: 300, memory: '1GiB', cpu: 1 }, (req, res) => {
  return require('./src/handlers/adminCropImage').adminCropImage(req, res);
});
