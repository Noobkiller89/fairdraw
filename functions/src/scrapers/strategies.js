const axios = require('axios');

function shortcodeToId(shortcode) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  let id = 0n;
  for (let i = 0; i < shortcode.length; i++) {
    id = (id * 64n) + BigInt(alphabet.indexOf(shortcode[i]));
  }
  return id.toString();
}

function extractShortcode(url) {
  const match = url.match(/(?:p|reel|reels|tv|video)\/([a-zA-Z0-9_-]+)/i);
  return match ? match[1] : null;
}

async function resolveTikTokUrl(url) {
  if (url.includes('vm.tiktok.com') || url.includes('vt.tiktok.com')) {
    try {
      const resp = await axios.get(url, { maxRedirects: 5, timeout: 5000 });
      return resp.request.res.responseUrl || url;
    } catch (e) {
      if (e.response && e.response.request && e.response.request.res) {
         return e.response.request.res.responseUrl;
      }
      return url;
    }
  }
  return url;
}

const instagramStrategy = {
  getApiConfig: async (url, next_cursor, currentKeyIndex) => {
    const shortcode = extractShortcode(url);
    if (!shortcode) {
      throw new Error("No se pudo extraer el shortcode de la URL de Instagram");
    }
    const pk = shortcodeToId(shortcode);
    
    const rapidApiKeyString = process.env.RAPIDAPI_KEY;
    if (!rapidApiKeyString) throw new Error("RAPIDAPI_KEY no configurada");
    
    const rapidApiKeys = rapidApiKeyString.split(',').map(k => k.trim()).filter(k => k);
    const rapidApiKey = rapidApiKeys[currentKeyIndex % rapidApiKeys.length];

    return {
      apiUrl: `https://instagram-scraper-stable-api.p.rapidapi.com/get_post_comments.php?media_code=${shortcode}&sort_order=popular${next_cursor ? '&pagination_token=' + encodeURIComponent(next_cursor) : ''}`,
      headers: {
        'x-rapidapi-host': 'instagram-scraper-stable-api.p.rapidapi.com',
        'x-rapidapi-key': rapidApiKey
      },
      keysCount: rapidApiKeys.length
    };
  },
  validateResponse: (data) => {
    if (!Array.isArray(data.comments)) {
       const err = new Error("Instagram stable api returned object instead of array for comments");
       err.response = { status: 502 }; 
       throw err;
    }
  },
  parseResponse: (data) => {
    const commentsRaw = data.comments || [];
    
    const comments = commentsRaw
      .filter(c => c.text && c.owner)
      .map(c => ({
        id: String(c.id || `ig_${Math.random()}`),
        text: String(c.text || ''),
        ownerProfilePicUrl: String(c.owner.profile_pic_url || ''),
        ownerUsername: String(c.owner.username || 'user'),
        timestamp: Number(c.created_at || Math.floor(Date.now() / 1000))
      }));

    const next_cursor = data.pagination_token;
    const count = data.count || 0;
    
    return {
      comments,
      hasNextPage: !!next_cursor,
      next_cursor: next_cursor,
      estimatedRemaining: count // Usamos el conteo que devuelve la API
    };
  }
};

const tiktokStrategy = {
  getApiConfig: async (url, next_cursor, currentKeyIndex) => {
    const resolvedUrl = await resolveTikTokUrl(url);
    const match = resolvedUrl.match(/video\/(\d+)/) || resolvedUrl.match(/v\/(\d+)/);
    if (!match) {
      throw new Error("No se pudo extraer el ID del video de TikTok");
    }
    const aweme_id = match[1];

    const rapidApiKeyString = process.env.RAPIDAPI_TIKTOK_KEY;
    if (!rapidApiKeyString) throw new Error("RAPIDAPI_TIKTOK_KEY no configurada");
    
    const rapidApiKeys = rapidApiKeyString.split(',').map(k => k.trim()).filter(k => k);
    const rapidApiKey = rapidApiKeys[currentKeyIndex % rapidApiKeys.length];

    return {
      apiUrl: `https://tiktok-api-fast-reliable-data-scraper.p.rapidapi.com/comments/${aweme_id}?cursor=${next_cursor || 0}&count=50`,
      headers: {
        'x-rapidapi-host': 'tiktok-api-fast-reliable-data-scraper.p.rapidapi.com',
        'x-rapidapi-key': rapidApiKey
      },
      keysCount: rapidApiKeys.length
    };
  },
  validateResponse: (data) => {
    if (data.data && data.data.comments && !Array.isArray(data.data.comments)) {
       const err = new Error("TikTok returned object instead of array");
       err.response = { status: 502 }; 
       throw err;
    }
  },
  parseResponse: (data) => {
    const commentsRaw = (data.data && data.data.comments) ? data.data.comments : [];
    const pagination = data.data || {};

    const comments = commentsRaw
      .filter(c => c.text && c.user)
      .map(c => ({
        id: String(c.cid || c.id || `tiktok_${Math.random()}`),
        text: String(c.text || ''),
        ownerProfilePicUrl: String(c.user.avatar_thumb?.url_list?.[0] || ''),
        ownerUsername: String(c.user.unique_id || 'user'),
        timestamp: Number(c.create_time || Math.floor(Date.now() / 1000))
      }));

    const next_cursor = pagination.cursor || pagination.end_cursor || pagination.next_min_id || pagination.next_max_id;
    
    return {
      comments,
      hasNextPage: pagination.has_more === 1 || pagination.has_next_page === true || !!next_cursor,
      next_cursor: next_cursor,
      estimatedRemaining: parseInt(pagination.total || 0, 10)
    };
  }
};

module.exports = {
  instagramStrategy,
  tiktokStrategy
};
