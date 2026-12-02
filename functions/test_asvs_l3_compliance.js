const crypto = require('crypto');

process.env.FUNCTIONS_EMULATOR = 'true';


// Mock environment setup
const mockDb = {
  users: {},
  sessions: {},
  sorteos: {},
  rate_limits: {},
  clear() {
    this.users = {};
    this.sessions = {};
    this.sorteos = {};
    this.rate_limits = {};
  }
};

const admin = {
  auth: () => ({
    verifyIdToken: async (token, checkRevoked) => {
      if (token === 'valid-token') {
        return { uid: 'user-123', email: 'user@test.com', aud: 'fairdrawapp' };
      }
      if (token === 'invalid-aud-token') {
        return { uid: 'user-123', email: 'user@test.com', aud: 'malicious-project-id' };
      }
      throw new Error('Invalid token');
    },
    revokeRefreshTokens: async (uid) => {
      console.log(`[MOCK AUTH] Revoked refresh tokens for ${uid}`);
      return true;
    },
    getUser: async (uid) => {
      return { uid, customClaims: { admin: false } };
    }
  }),
  firestore: {
    FieldValue: {
      serverTimestamp: () => new Date()
    }
  }
};

const db = {
  collection: (name) => {
    return {
      doc: (docId) => {
        const fullPath = `${name}/${docId}`;
        return {
          get: async () => {
            const docData = mockDb[name]?.[docId] || null;
            return {
              exists: docData !== null,
              data: () => docData
            };
          },
          set: async (data, options) => {
            if (!mockDb[name]) mockDb[name] = {};
            if (options && options.merge) {
              mockDb[name][docId] = { ...mockDb[name][docId], ...data };
            } else {
              mockDb[name][docId] = data;
            }
            return true;
          },
          update: async (data) => {
            if (!mockDb[name]?.[docId]) {
              throw new Error(`Document ${fullPath} does not exist`);
            }
            mockDb[name][docId] = { ...mockDb[name][docId], ...data };
            return true;
          },
          delete: async () => {
            if (mockDb[name]) {
              delete mockDb[name][docId];
            }
            return true;
          },
          collection: (subName) => {
            return {
              doc: (subDocId) => {
                const subPath = `${fullPath}/${subName}/${subDocId}`;
                return {
                  get: async () => {
                     const subData = mockDb[subName]?.[`${docId}/${subDocId}`] || null;
                     return {
                       exists: subData !== null,
                       data: () => subData
                     };
                  },
                  set: async (data) => {
                     if (!mockDb[subName]) mockDb[subName] = {};
                     mockDb[subName][`${docId}/${subDocId}`] = data;
                     return true;
                  },
                  update: async (data) => {
                     const key = `${docId}/${subDocId}`;
                     if (!mockDb[subName]?.[key]) {
                       throw new Error(`Subdocument ${subPath} does not exist`);
                     }
                     mockDb[subName][key] = { ...mockDb[subName][key], ...data };
                     return true;
                  },
                  delete: async () => {
                     const key = `${docId}/${subDocId}`;
                     if (mockDb[subName]) {
                       delete mockDb[subName][key];
                     }
                     return true;
                  }
                };
              }
            };
          }
        };
      }
    };
  }
};

// Mocks for runSecureHandler
let activePromise = null;
const cors = (req, res, callback) => {
  activePromise = callback();
};
const secretsPromise = Promise.resolve();
const corsOptions = {};

// Safe log message mock
function safeLogMsg(msg) {
  return msg;
}

function maskId(str) {
  return str ? str.substring(0, 4) + '...' : '...';
}

function createMockRes(req) {
  return {
    req: req || {},
    headers: {},
    statusCode: null,
    responseData: null,
    setHeader(name, val) {
      this.headers[name] = val;
    },
    removeHeader(name) {
      delete this.headers[name];
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.responseData = data;
      return this;
    },
    send(data) {
      this.responseData = data;
      return this;
    }
  };
}

// Mock global dependencies for reportMetadata
const getApifyInternalToken = () => 'mock-internal-token';
const timingSafeCompare = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  return a === b;
};
const getPlanCommentLimit = (plan) => {
  if (plan === 'rookie') return 300;
  if (plan === 'player') return 2000;
  if (plan === 'pro_sub') return 5000;
  if (plan === 'star') return 15000;
  if (plan === 'legend') return 50000;
  return 0;
};

// Configure require cache mocks BEFORE importing the modules
const path = require('path');

const initPath = require.resolve('./src/config/init');
const corsPath = require.resolve('./src/config/cors');
const secretsPath = require.resolve('./src/config/secrets');

// Mock config/init
require.cache[initPath] = {
  id: initPath,
  filename: initPath,
  loaded: true,
  exports: {
    admin,
    db,
    safeLogMsg: (msg) => msg
  }
};

// Mock config/cors
require.cache[corsPath] = {
  id: corsPath,
  filename: corsPath,
  loaded: true,
  exports: {
    cors: (req, res, callback) => {
      activePromise = callback();
    },
    corsOptions: {}
  }
};

// Mock config/secrets
require.cache[secretsPath] = {
  id: secretsPath,
  filename: secretsPath,
  loaded: true,
  exports: {
    secrets: {
      SMTP_HOST: 'smtp.test.com',
      SMTP_PORT: '587',
      SMTP_USER: 'user',
      SMTP_PASS: 'pass',
      APIFY_TOKEN: 'mock-apify-token',
      APIFY_INTERNAL_TOKEN: 'mock-internal-token',
      ENCRYPTION_KEY: 'mock-encryption-key-32-chars-long-1234'
    },
    secretsPromise: Promise.resolve(),
    getEncryptionKey: () => 'mock-encryption-key-32-chars-long-1234',
    getApifyInternalToken: () => 'mock-internal-token',
    getApifyToken: () => 'mock-apify-token'
  }
};

// Now require the actual modules and pull functions into global scope
const securityModule = require('./src/utils/security');
securityModule.isRateLimited = async () => false;
securityModule.writeAuditLog = async (action, uid, details) => {
  console.log(`[MOCK AUDIT LOG] Action: ${action}, User: ${uid}, Details:`, details);
};
securityModule.getTrustedClientIp = (req) => '127.0.0.1';
securityModule.verifyAdminStatus = async (uid) => true;

const {
  sanitizeNullBytes,
  verifyUser,
  sendError,
  runSecureHandler
} = securityModule;

const billingModule = require('./src/utils/billing');
billingModule.deductCoinsFromWallet = async (uid, amount, allowPartial) => {
  console.log(`[MOCK WALLET] Deducted ${amount} coins from ${uid}`);
  if (!mockDb.users[uid]) {
    mockDb.users[uid] = { coins: 0 };
  }
  mockDb.users[uid].coins -= amount;
  return { success: true };
};
billingModule.addCoinsToWallet = async (uid, amountToAdd) => {
  console.log(`[MOCK WALLET] Added ${amountToAdd} coins to ${uid}`);
  if (!mockDb.users[uid]) {
    mockDb.users[uid] = { coins: 0 };
  }
  mockDb.users[uid].coins += amountToAdd;
};

const {
  calculateExtraCoins,
  calculateAICoins,
  hasActiveSubscription
} = billingModule;

const {
  apifyCircuitBreaker,
  apifyRequest
} = require('./src/utils/apify');

const {
  revokeTokens
} = require('./src/handlers/users');

const {
  reportMetadata
} = require('./src/handlers/draws');

async function runTests() {
  console.log('\n=============================================');
  console.log('RUNNING COMPLIANCE AND SECURITY TESTS');
  console.log('=============================================\n');

  // Test 1: Null Byte Sanitization (V5.5.1)
  console.log('--- Test 1: Null Byte Sanitization Helper ---');
  const testInput = {
    username: 'john\x00doe',
    emails: ['test\x00@test.com', 'valid@test.com'],
    metadata: {
      nested: 'val\x00ue',
      number: 123,
      nil: null,
      date: new Date(2026, 5, 11) // Object with custom prototype
    }
  };
  const sanitized = sanitizeNullBytes(testInput);
  const ok1 = sanitized.username === 'johndoe' &&
              sanitized.emails[0] === 'test@test.com' &&
              sanitized.metadata.nested === 'value' &&
              sanitized.metadata.number === 123 &&
              sanitized.metadata.date instanceof Date;
  console.log(ok1 ? '✅ Test 1 Passed: Null bytes removed correctly' : '❌ Test 1 Failed');

  // Test 1b: Global Sanitization in runSecureHandler
  console.log('\n--- Test 1b: Global Sanitization in runSecureHandler ---');
  const req1 = {
    headers: {},
    body: { name: 'admin\x00' },
    query: { search: 'term\x00' },
    params: { id: '12\x003' }
  };
  let handlerCalled = false;
  const res1 = createMockRes(req1);
  activePromise = null;
  runSecureHandler(req1, res1, {}, async () => {
    handlerCalled = true;
    if (req1.body.name === 'admin' && req1.query.search === 'term' && req1.params.id === '123') {
      console.log('✅ Test 1b Passed: Global req parameters sanitized inside handler');
    } else {
      console.log('❌ Test 1b Failed: Request parameters not sanitized');
    }
  });
  if (activePromise) await activePromise;

  // Test 2: Session Fingerprinting and Initial Registration
  console.log('\n--- Test 2: Session Registration & Fingerprint Verification ---');
  mockDb.clear();
  const req2_1 = {
    headers: {
      'x-authorization': 'Bearer valid-token',
      'user-agent': 'Mozilla/5.0 (Windows NT 10.0)',
      'accept-language': 'es-ES'
    }
  };
  
  const decoded1 = await verifyUser(req2_1);
  console.log('User Verified:', decoded1.uid === 'user-123' ? '✅ Yes' : '❌ No');
  
  const sessionKey = 'user-123/active';
  const sessionDoc = mockDb.sessions[sessionKey];
  const expectedFingerprint = crypto.createHash('sha256').update('Mozilla/5.0 (Windows NT 10.0)|es-ES').digest('hex');
  
  const ok2_1 = sessionDoc && sessionDoc.fingerprint === expectedFingerprint;
  console.log(ok2_1 ? '✅ Test 2.1 Passed: Session registered in Firestore with fingerprint' : '❌ Test 2.1 Failed');

  // Call again with same fingerprint: should succeed
  let ok2_2 = false;
  try {
    await verifyUser(req2_1);
    ok2_2 = true;
  } catch (err) {
    console.error(err);
  }
  console.log(ok2_2 ? '✅ Test 2.2 Passed: Verification succeeds on subsequent request' : '❌ Test 2.2 Failed');

  // Call with different fingerprint: should throw SESSION_HIJACKED
  const req2_3 = {
    headers: {
      'x-authorization': 'Bearer valid-token',
      'user-agent': 'Mozilla/5.0 (iPhone)',
      'accept-language': 'es-ES'
    }
  };
  let ok2_3 = false;
  try {
    await verifyUser(req2_3);
  } catch (err) {
    if (err.message === 'SESSION_HIJACKED' && req2_3.authError === 'SESSION_HIJACKED') {
      ok2_3 = true;
    }
  }
  console.log(ok2_3 ? '✅ Test 2.3 Passed: Session hijacking rejected and req.authError set' : '❌ Test 2.3 Failed');

  // Test 3: Session Inactivity Timeout (60 mins)
  console.log('\n--- Test 3: Session Inactivity Timeout (60 mins) ---');
  // Set lastActivity to 61 minutes ago
  mockDb.sessions[sessionKey] = {
    fingerprint: expectedFingerprint,
    lastActivity: new Date(Date.now() - 61 * 60 * 1000)
  };
  
  let ok3_1 = false;
  try {
    await verifyUser(req2_1);
  } catch (err) {
    const sessionDocAfter = mockDb.sessions[sessionKey];
    if (err.message === 'SESSION_TIMEOUT' && req2_1.authError === 'SESSION_TIMEOUT' && !sessionDocAfter) {
      ok3_1 = true;
    }
  }
  console.log(ok3_1 ? '✅ Test 3 Passed: Inactive session timed out and deleted' : '❌ Test 3 Failed');

  // Test 4: sendError Formatting and Masking Exemption
  console.log('\n--- Test 4: sendError Masking Exemption ---');
  const mockRes = createMockRes();

  // 4.1 Test generic technical error masking
  mockRes.req = {};
  sendError(mockRes, 401, new Error('FirebaseError: Connection failed'));
  const ok4_1 = mockRes.statusCode === 401 && mockRes.responseData.error === 'Ha ocurrido un error al procesar la solicitud.';
  console.log(ok4_1 ? '✅ Test 4.1 Passed: Technical FirebaseError masked' : '❌ Test 4.1 Failed');

  // 4.2 Test SESSION_TIMEOUT exemption
  mockRes.req = { authError: 'SESSION_TIMEOUT' };
  sendError(mockRes, 401, 'Unauthorized');
  const ok4_2 = mockRes.statusCode === 401 && mockRes.responseData.error === 'SESSION_TIMEOUT';
  console.log(ok4_2 ? '✅ Test 4.2 Passed: SESSION_TIMEOUT error code returned without masking' : '❌ Test 4.2 Failed');

  // 4.3 Test SESSION_HIJACKED exemption
  mockRes.req = { authError: 'SESSION_HIJACKED' };
  sendError(mockRes, 401, 'Unauthorized');
  const ok4_3 = mockRes.statusCode === 401 && mockRes.responseData.error === 'SESSION_HIJACKED';
  console.log(ok4_3 ? '✅ Test 4.3 Passed: SESSION_HIJACKED error code returned without masking' : '❌ Test 4.3 Failed');

  // Test 5: revokeTokens Cleanup
  console.log('\n--- Test 5: revokeTokens Session Cleanup ---');
  // Re-establish session first
  mockDb.sessions[sessionKey] = {
    fingerprint: expectedFingerprint,
    lastActivity: new Date()
  };
  
  const reqLogout = {
    method: 'POST',
    headers: {
      'x-authorization': 'Bearer valid-token',
      'user-agent': 'Mozilla/5.0 (Windows NT 10.0)',
      'accept-language': 'es-ES'
    }
  };
  
  const resLogout = createMockRes(reqLogout);
  activePromise = null;
  revokeTokens(reqLogout, resLogout);
  if (activePromise) await activePromise;
  const sessionAfterLogout = mockDb.sessions[sessionKey];
  console.log('DEBUG Test 5 values: statusCode =', resLogout.statusCode, 'sessionAfterLogout =', sessionAfterLogout, 'Clear-Site-Data =', resLogout.headers['Clear-Site-Data']);
  const ok5 = resLogout.statusCode === 200 && !sessionAfterLogout && resLogout.headers['Clear-Site-Data'] === '"cache", "cookies", "storage"';
  console.log(ok5 ? '✅ Test 5 Passed: Active session deleted and Clear-Site-Data header sent on logout' : '❌ Test 5 Failed');

  // Test 6: reportMetadata 50k Hard Cap Abort (V5.5.2)
  console.log('\n--- Test 6: reportMetadata 50k Hard Cap ---');
  mockDb.clear();
  
  // Setup mock draw
  const testDrawId = 'draw-massive-50k';
  mockDb.sorteos[testDrawId] = {
    uid: 'user-123',
    status: 'pending'
  };

  const reqMassive = {
    method: 'POST',
    headers: {
      'x-internal-token': 'mock-internal-token',
      'content-type': 'application/json'
    },
    body: {
      drawId: testDrawId,
      totalComments: 50001
    }
  };

  const resMassive = createMockRes(reqMassive);
  activePromise = null;
  reportMetadata(reqMassive, resMassive);
  if (activePromise) await activePromise;

  const drawAfter = mockDb.sorteos[testDrawId];
  console.log('DEBUG Test 6 values: statusCode =', resMassive.statusCode, 'drawAfter =', drawAfter, 'response =', resMassive.responseData);
  
  const ok6 = resMassive.statusCode === 200 &&
              resMassive.responseData.ok === false &&
              resMassive.responseData.action === 'abort' &&
              resMassive.responseData.reason === 'massive_draw_detected' &&
              drawAfter &&
              drawAfter.status === 'failed' &&
              drawAfter.error === 'massive_draw_detected' &&
              drawAfter.totalComments === 50001;

  console.log(ok6 ? '✅ Test 6 Passed: Massive draw (>50,000 comments) aborted and marked failed in DB' : '❌ Test 6 Failed');

  // Test 7: reportMetadata 50k Hard Cap Bypass with enough coins
  console.log('\n--- Test 7: reportMetadata 50k Hard Cap Bypass ---');
  mockDb.clear();
  
  // Setup user with 20 coins
  mockDb.users['user-123'] = {
    coins: 20,
    plan: 'none'
  };

  // Setup mock draw
  mockDb.sorteos[testDrawId] = {
    uid: 'user-123',
    status: 'pending'
  };

  const reqBypass = {
    method: 'POST',
    headers: {
      'x-internal-token': 'mock-internal-token',
      'content-type': 'application/json'
    },
    body: {
      drawId: testDrawId,
      totalComments: 50001
    }
  };

  const resBypass = createMockRes(reqBypass);
  activePromise = null;
  reportMetadata(reqBypass, resBypass);
  if (activePromise) await activePromise;

  const drawAfterBypass = mockDb.sorteos[testDrawId];
  const userAfterBypass = mockDb.users['user-123'];
  console.log('DEBUG Test 7 values: statusCode =', resBypass.statusCode, 'drawAfter =', drawAfterBypass, 'userAfter =', userAfterBypass, 'response =', resBypass.responseData);
  
  const ok7 = resBypass.statusCode === 200 &&
              resBypass.responseData.ok === true &&
              resBypass.responseData.action === 'continue' &&
              drawAfterBypass &&
              drawAfterBypass.status === 'running' &&
              userAfterBypass &&
              userAfterBypass.coins === 0; // 20 - 20 = 0

  console.log(ok7 ? '✅ Test 7 Passed: Massive draw (>50,000 comments) allowed to bypass when user has sufficient coins' : '❌ Test 7 Failed');

  // Test 8: JWT Audience Validation (ASVS L3 Requirement)
  console.log('\n--- Test 8: JWT Audience Validation ---');
  const req8 = {
    headers: {
      'x-authorization': 'Bearer invalid-aud-token',
      'user-agent': 'Mozilla/5.0 (Windows NT 10.0)',
      'accept-language': 'es-ES'
    }
  };
  const originalVerifyIdToken = admin.auth().verifyIdToken;
  admin.auth().verifyIdToken = async (token) => {
    if (token === 'invalid-aud-token') {
      return { uid: 'user-123', email: 'user@test.com', aud: 'malicious-project-id' };
    }
    return originalVerifyIdToken(token);
  };

  let ok8 = false;
  try {
    await verifyUser(req8);
  } catch (err) {
    if (err.message === 'Invalid JWT audience') {
      ok8 = true;
    } else {
      console.log('DEBUG Test 8: Unexpected error message:', err.message);
    }
  }
  admin.auth().verifyIdToken = originalVerifyIdToken;
  console.log(ok8 ? '✅ Test 8 Passed: Token with invalid audience was correctly rejected' : '❌ Test 8 Failed');

  // Test 9: Apify Circuit Breaker State Transitions
  console.log('\n--- Test 9: Apify Circuit Breaker ---');
  let callsExecuted = 0;
  const failingCall = async () => {
    callsExecuted++;
    throw new Error('Apify API is down');
  };
  const successfulCall = async () => {
    callsExecuted++;
    return 'success';
  };

  apifyCircuitBreaker.state = 'CLOSED';
  apifyCircuitBreaker.failureCount = 0;
  apifyCircuitBreaker.successCount = 0;
  apifyCircuitBreaker.lastFailureTime = 0;

  for (let i = 0; i < 5; i++) {
    try {
      await apifyRequest(failingCall);
    } catch (e) {
      // Expected failure
    }
  }

  const isStateOpenAfter5Failures = apifyCircuitBreaker.state === 'OPEN';
  
  let callBlocked = false;
  try {
    await apifyRequest(successfulCall);
  } catch (e) {
    if (e.message.includes('circuit breaker is OPEN')) {
      callBlocked = true;
    }
  }

  const ok9 = isStateOpenAfter5Failures && callBlocked && callsExecuted === 5;
  console.log(ok9 ? '✅ Test 9 Passed: Circuit breaker opened after 5 failures and blocked subsequent calls' : '❌ Test 9 Failed');
}

runTests().then(() => {
  console.log('\n=============================================');
  console.log('ALL COMPLIANCE TESTS FINISHED');
  console.log('=============================================\n');
}).catch(err => {
  console.error('Test execution failed:', err);
});
