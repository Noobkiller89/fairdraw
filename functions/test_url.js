const crypto = require('crypto');

// Simulate encryption/decryption from security.js
const algorithm = 'aes-256-gcm';
const password = process.env.ENCRYPTION_KEY || 'fairdraw-dev-key-123456789012345';
const key = crypto.scryptSync(password, 'salt', 32);

function encrypt(text) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(algorithm, key, iv);
  let encrypted = cipher.update(text, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const authTag = cipher.getAuthTag().toString('hex');
  return `${iv.toString('hex')}:${authTag}:${encrypted}`;
}

function decryptSafely(encryptedData) {
  try {
    if (!encryptedData || typeof encryptedData !== 'string') return null;
    const parts = encryptedData.split(':');
    if (parts.length !== 3) return null;
    const iv = Buffer.from(parts[0], 'hex');
    const authTag = Buffer.from(parts[1], 'hex');
    const encryptedText = Buffer.from(parts[2], 'hex');
    const decipher = crypto.createDecipheriv(algorithm, key, iv);
    decipher.setAuthTag(authTag);
    let decrypted = decipher.update(encryptedText, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted;
  } catch (e) {
    return null;
  }
}

const normalizeUrlOld = (u) => (u || '').toLowerCase().trim().replace(/\/$/, '').split('?')[0];
const normalizeUrlNew = (u) => (u || '').toLowerCase().trim().replace(/^https?:\/\/(www\.|m\.)?/i, 'https://').replace(/\/$/, '').split('?')[0];

const originalUrl = "https://www.instagram.com/reels/DTxyaTBDtSn/";
const encryptedUrl = encrypt(originalUrl);

const pastedUrl1 = "https://www.instagram.com/reels/DTxyaTBDtSn/";
const pastedUrl2 = "https://instagram.com/reels/DTxyaTBDtSn";
const pastedUrl3 = "https://www.instagram.com/reels/DTxyaTBDtSn/?igshid=12345";

console.log("--- TEST OLD LOGIC ---");
console.log("Match 1 (Exact):", normalizeUrlOld(decryptSafely(encryptedUrl)) === normalizeUrlOld(pastedUrl1));
console.log("Match 2 (No www):", normalizeUrlOld(decryptSafely(encryptedUrl)) === normalizeUrlOld(pastedUrl2));
console.log("Match 3 (With query):", normalizeUrlOld(decryptSafely(encryptedUrl)) === normalizeUrlOld(pastedUrl3));

console.log("\n--- TEST NEW LOGIC ---");
console.log("Match 1 (Exact):", normalizeUrlNew(decryptSafely(encryptedUrl)) === normalizeUrlNew(pastedUrl1));
console.log("Match 2 (No www):", normalizeUrlNew(decryptSafely(encryptedUrl)) === normalizeUrlNew(pastedUrl2));
console.log("Match 3 (With query):", normalizeUrlNew(decryptSafely(encryptedUrl)) === normalizeUrlNew(pastedUrl3));
