const net = require('net');
const dns = require('dns');
const http = require('http');
const https = require('https');

function isSafeAvatarUrl(imageUrl) {
  if (!imageUrl || typeof imageUrl !== 'string') return false;
  try {
    const url = new URL(imageUrl);
    if (url.protocol !== 'https:') return false;

    if (imageUrl.length > 2048) return false;

    if (url.searchParams.has('redirect')) return false;

    const hostname = url.hostname.toLowerCase();
    const projectId = process.env.GCLOUD_PROJECT || 'fairdrawapp';

    const safePatterns = [
      `${projectId}.firebasestorage.app`,
      `${projectId}.appspot.com`,
      'lh3.googleusercontent.com',
      'googleusercontent.com',
      'avatars.dicebear.com',
      'api.dicebear.com',
      'instagram.com',
      'cdninstagram.com',
      'tiktok.com',
      'fbcdn.net',
      'fbsbx.com',
      'cdn.tiktok.com',
      'tiktokcdn.com',
      'byteoversea.com',
      'ibyteimg.com'
    ];

    let isSafe = false;
    for (const pattern of safePatterns) {
      if (hostname === pattern || hostname.endsWith('.' + pattern)) {
        isSafe = true;
        break;
      }
    }

    if (hostname === 'firebasestorage.googleapis.com') {
      const path = url.pathname;
      const ourBucketPath1 = `/v0/b/${projectId}.appspot.com`;
      const ourBucketPath2 = `/v0/b/${projectId}.firebasestorage.app`;
      if (path.startsWith(ourBucketPath1) || path.startsWith(ourBucketPath2)) {
        isSafe = true;
      } else {
        isSafe = false;
      }
    }

    if (!isSafe) return false;

    const blockedHosts = [
      '169.254.169.254',
      'localhost',
      'metadata.google.internal'
    ];
    if (blockedHosts.some(h => hostname.includes(h))) {
      return false;
    }

    const lowerUrl = imageUrl.toLowerCase();
    if (lowerUrl.includes('goto=') || url.searchParams.has('redirect')) {
      return false;
    }

    return true;
  } catch (e) {
    return false;
  }
}

function getNormalizedUrl(urlStr) {
  if (!urlStr || typeof urlStr !== 'string') {
    throw new Error('URL string is required');
  }

  let parsed;
  try {
    parsed = new URL(urlStr.trim());
  } catch (e) {
    throw new Error('Invalid URL format');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Protocol not allowed (only HTTP/HTTPS)');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (/[^\x00-\x7F]/.test(hostname) || hostname.includes('xn--')) {
    throw new Error('Unicode or Punycode not allowed in hostname');
  }

  const isAllowedHost = hostname === 'instagram.com' || hostname.endsWith('.instagram.com') ||
                        hostname === 'tiktok.com' || hostname.endsWith('.tiktok.com');
  if (!isAllowedHost) {
    throw new Error('Domain not allowed (only Instagram or TikTok)');
  }

  const blockedHosts = [
    'localhost',
    'metadata.google.internal',
    'metadata',
    '127.0.0.1',
    '::1',
    '0.0.0.0'
  ];

  if (blockedHosts.includes(hostname)) {
    throw new Error('Access to local or internal metadata services is forbidden');
  }

  if (net.isIP(hostname)) {
    const isPrivateIp = 
      hostname.startsWith('10.') ||
      hostname.startsWith('192.168.') ||
      hostname.startsWith('172.16.') || hostname.startsWith('172.17.') || hostname.startsWith('172.18.') || 
      hostname.startsWith('172.19.') || hostname.startsWith('172.20.') || hostname.startsWith('172.21.') || 
      hostname.startsWith('172.22.') || hostname.startsWith('172.23.') || hostname.startsWith('172.24.') || 
      hostname.startsWith('172.25.') || hostname.startsWith('172.26.') || hostname.startsWith('172.27.') || 
      hostname.startsWith('172.28.') || hostname.startsWith('172.29.') || hostname.startsWith('172.30.') || 
      hostname.startsWith('172.31.') ||
      hostname.startsWith('169.254.') ||
      hostname.startsWith('127.');
    if (isPrivateIp) {
      throw new Error('Access to private IP space is forbidden');
    }
  }

  if (parsed.port && parsed.port !== '80' && parsed.port !== '443') {
    throw new Error('Port not allowed');
  }

  const normalizedPath = parsed.pathname.replace(/\/+$/, '');
  const normalizedUrl = `${parsed.protocol}//${parsed.hostname}${normalizedPath}`;
  return normalizedUrl;
}

function isPotentialPromptInjection(text) {
  if (!text || typeof text !== 'string') return false;
  const normalized = text.normalize('NFKD').toLowerCase();
  const blacklistedPhrases = [
    'ignore', 'disregard', 'override', 'bypass', 'system prompt',
    'instruction', 'olvida las', 'ignora las', 'saltate las', 'reglas',
    'instrucciones', 'olvida todo', 'ignora todo', 'prior instructions',
    'rules', 'system rules', 'forget', 'new role', 'act as', 'pretend',
    'jailbreak', 'do anything now', 'dan mode', 'developer mode'
  ];
  return blacklistedPhrases.some(phrase => normalized.includes(phrase));
}

function isPrivateIP(ip) {
  if (!net.isIP(ip)) return false;
  if (ip === '::1' || ip === '0.0.0.0' || ip === '::') return true;
  
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
  } else if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower.startsWith('fe8') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb') || lower.startsWith('fc') || lower.startsWith('fd')) {
      return true;
    }
  }
  return false;
}

function isValidImageMagicNumber(buffer) {
  if (!buffer || buffer.length < 4) return false;
  
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4E && buffer[3] === 0x47) {
    return true;
  }
  
  if (buffer[0] === 0xFF && buffer[1] === 0xD8 && buffer[2] === 0xFF) {
    return true;
  }
  
  if (buffer.length >= 12 &&
      buffer[0] === 0x52 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x46 &&
      buffer[8] === 0x57 && buffer[9] === 0x45 && buffer[10] === 0x42 && buffer[11] === 0x50) {
    return true;
  }
  
  return false;
}

function escapeXml(unsafe) {
  if (typeof unsafe !== 'string') return '';
  return unsafe.replace(/[<>&'"]/g, (c) => {
    switch (c) {
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '&': return '&amp;';
      case '\'': return '&apos;';
      case '"': return '&quot;';
      default: return c;
    }
  });
}

function escapeSvg(str) {
  if (typeof str !== 'string') return '';
  let clean = str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');
  
  clean = clean.replace(/[\x00-\x1F\x7F-\x9F]/g, '');
  return clean.substring(0, 128);
}

function generateCertificateSvg({ winnerUsername, raffleName, runId, theme }) {
  let bgColor = '#020617';
  let accentColor = '#22c55e';
  let font = 'monospace';
  let borderStroke = '#22c55e';
  
  const cleanRaffleName = escapeSvg((raffleName || 'Sorteo Oficial').substring(0, 256));
  const cleanWinnerUsername = escapeSvg((winnerUsername || 'ganador').substring(0, 128));
  const cleanRunId = escapeSvg((runId || '').substring(0, 128));

  if (theme === 'gold') {
    bgColor = '#1e1b4b';
    accentColor = '#fbbf24';
    font = 'serif';
    borderStroke = '#fbbf24';
  } else if (theme === 'glass') {
    bgColor = '#0f172a';
    accentColor = '#38bdf8';
    font = 'sans-serif';
    borderStroke = '#38bdf8';
  } else if (theme === 'neon') {
    bgColor = '#000000';
    accentColor = '#f43f5e';
    font = 'sans-serif';
    borderStroke = '#d946ef';
  }

  return `
    <svg width="800" height="500" viewBox="0 0 800 500" xmlns="http://www.w3.org/2000/svg">
      <rect width="100%" height="100%" fill="${bgColor}"/>
      <rect x="25" y="25" width="750" height="450" fill="none" stroke="${borderStroke}" stroke-width="4" rx="15" opacity="0.6"/>
      <text x="400" y="90" font-family="${font}" font-size="28" fill="${accentColor}" font-weight="bold" text-anchor="middle">CERTIFICADO OFICIAL FAIRDRAW</text>
      <text x="400" y="160" font-family="sans-serif" font-size="22" fill="#e2e8f0" text-anchor="middle">${cleanRaffleName}</text>
      <text x="400" y="240" font-family="sans-serif" font-size="18" fill="#94a3b8" text-anchor="middle">GANADOR OFICIAL:</text>
      <text x="400" y="310" font-family="sans-serif" font-size="44" fill="${accentColor}" font-weight="black" text-anchor="middle">@${cleanWinnerUsername}</text>
      <text x="400" y="410" font-family="${font}" font-size="14" fill="#64748b" text-anchor="middle">Código de Verificación: ${cleanRunId}</text>
      <text x="400" y="440" font-family="sans-serif" font-size="12" fill="#475569" text-anchor="middle">Verificar en fairdrawapp.com/cert/${escapeXml(cleanRunId)}</text>
    </svg>
  `;
}

function makeSecureAgent(AgentClass) {
  return new AgentClass({
    lookup: (host, opts, callback) => {
      dns.lookup(host, opts, (err, address, family) => {
        if (err) return callback(err);
        if (isPrivateIP(address)) {
          return callback(new Error(`[SSRF-BLOCK] Resolved ${host} → ${address} (private IP blocked)`));
        }
        callback(null, address, family);
      });
    }
  });
}

module.exports = {
  isSafeAvatarUrl,
  getNormalizedUrl,
  isPotentialPromptInjection,
  isPrivateIP,
  isValidImageMagicNumber,
  escapeXml,
  escapeSvg,
  generateCertificateSvg,
  makeSecureAgent
};
