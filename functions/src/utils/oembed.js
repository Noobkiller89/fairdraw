const axios = require('axios');
const http = require('http');
const https = require('https');
const { getNormalizedUrl, makeSecureAgent } = require('./validation');

const OEMBED_CACHE_MAX = 500;
const OEMBED_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
const oembedCache = new Map(); // Map<key, { value, expiresAt }>

function oembedCacheGet(key) {
  const entry = oembedCache.get(key);
  if (!entry) return undefined;
  if (Date.now() > entry.expiresAt) {
    oembedCache.delete(key);
    return undefined;
  }
  return entry.value;
}

function oembedCacheSet(key, value) {
  if (oembedCache.size >= OEMBED_CACHE_MAX) {
    // Evict oldest entry
    oembedCache.delete(oembedCache.keys().next().value);
  }
  oembedCache.set(key, { value, expiresAt: Date.now() + OEMBED_CACHE_TTL_MS });
}

async function fetchCreatorFromOembed(url, platform) {
  if (!url) return null;
  
  // SSRF Protection: Validate URL strictly before performing oembed lookup
  try {
    getNormalizedUrl(url);
  } catch (e) {
    console.warn(`[oembed] Invalid URL provided: ${e.message}`);
    return null;
  }

  // Normalize URL to use as cache key
  const cacheKey = url.trim().split('?')[0].replace(/\/+$/, '');
  if (oembedCache.has(cacheKey)) {
    const cachedCreator = oembedCacheGet(cacheKey);
    if (cachedCreator !== undefined) {
      console.log(`[oembedCache] Servido desde cache para key '${cacheKey}': @${cachedCreator}`);
      return cachedCreator;
    }
  }

  let extractedCreator = null;
  const isInstagram = platform === 'instagram' || url.includes('instagram.com');
  const isTikTok = platform === 'tiktok' || url.includes('tiktok.com');

  if (isInstagram) {
    try {
      const oembedResp = await axios.get(`https://www.instagram.com/api/v1/oembed/?url=${encodeURIComponent(url)}`, {
        timeout: 8000,
        maxRedirects: 0,
        httpAgent: makeSecureAgent(http.Agent),
        httpsAgent: makeSecureAgent(https.Agent)
      });
      if (oembedResp.data && oembedResp.data.author_name) {
        extractedCreator = oembedResp.data.author_name;
        console.log(`[oembed] Creador extraido de oembed Instagram: @${extractedCreator}`);
      }
    } catch (e) {
      console.log(`[oembed] Oembed Instagram fallo: ${e.message}. Intentando scraping de embed HTML...`);
      try {
        let embedUrl = url.split('?')[0];
        if (!embedUrl.endsWith('/')) embedUrl += '/';
        embedUrl += 'embed/captioned/';
        const embedResp = await axios.get(embedUrl, {
          timeout: 8000,
          maxRedirects: 0,
          httpAgent: makeSecureAgent(http.Agent),
          httpsAgent: makeSecureAgent(https.Agent)
        });
        const userMatch = embedResp.data.match(/\"owner_username\"\\?[:=]\\?\"([^\"]+)\"/i) || embedResp.data.match(/hovercard.*?(?=>)>([^<]+)</i);
        if (userMatch) {
          extractedCreator = userMatch[1];
          console.log(`[oembed] Creador extraido de embed HTML Instagram: @${extractedCreator}`);
        }
      } catch (embedErr) {
        console.log(`[oembed] Error extrayendo HTML embed Instagram:`, embedErr.message);
      }
    }
  } else if (isTikTok) {
    try {
      const oResp = await axios.get(`https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`, {
        timeout: 6000,
        maxRedirects: 0,
        httpAgent: makeSecureAgent(http.Agent),
        httpsAgent: makeSecureAgent(https.Agent)
      });
      if (oResp.data && oResp.data.author_unique_id) {
        extractedCreator = oResp.data.author_unique_id;
        console.log(`[oembed] Creador extraido de oembed TikTok: @${extractedCreator}`);
      }
    } catch (e) {
      console.log(`[oembed] Oembed TikTok fallo: ${e.message}. Intentando extraer de URL...`);
      const match = url.match(/tiktok\.com\/@([^/?]+)/);
      if (match && match[1]) {
        extractedCreator = match[1];
        console.log(`[oembed] Creador extraido de URL de TikTok: @${extractedCreator}`);
      }
    }
  }

  if (extractedCreator) {
    // Sanitize creatorName to prevent XSS / HTML injection
    extractedCreator = String(extractedCreator)
      .replace(/[&<>"']/g, (m) => {
        switch (m) {
          case '&': return '&amp;';
          case '<': return '&lt;';
          case '>': return '&gt;';
          case '"': return '&quot;';
          case "'": return '&#039;';
          default: return m;
        }
      })
      .trim();
    oembedCacheSet(cacheKey, extractedCreator);
  }
  return extractedCreator;
}

module.exports = {
  fetchCreatorFromOembed
};
