const CORS_WHITELIST = [
  'https://fairdrawapp.com',
  'https://www.fairdrawapp.com',
  'https://fairdrawapp.web.app',
  'https://fairdrawapp.firebaseapp.com',
  'https://luckypick-5e524.web.app',
  'https://luckypick-5e524.firebaseapp.com',
  'https://fairdraw-admin.web.app',
  'https://fairdraw-admin.firebaseapp.com'
];

const corsOptions = {
  origin: (origin, callback) => {
    // [Security] Reject null/undefined origin in production to prevent cross-origin abuse.
    const isEmulator = process.env.FUNCTIONS_EMULATOR === 'true';
    if (!origin) {
      if (isEmulator) return callback(null, true);
      return callback(null, false);
    }

    if (CORS_WHITELIST.includes(origin)) {
      return callback(null, true);
    }

    return callback(null, false);
  },
  credentials: true
};

const corsInstance = require('cors')(corsOptions);

module.exports = {
  CORS_WHITELIST,
  corsOptions,
  cors: corsInstance
};
