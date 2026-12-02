const { z } = require('zod');
const crypto = require('crypto');
const url = require('url');
const fs = require('fs');
const fsPath = require('path');
const { GoogleGenAI } = require('@google/genai');
const { admin, db } = require('../config/init');
const { getGeminiApiKey } = require('../config/secrets');
const {
  getTrustedClientIp,
  maskId,
  verifyUser,
  verifyAdminStatus,
  writeAuditLog,
  sendError,
  runSecureHandler,
  isRateLimited,
  encrypt,
  releaseSessionLease
} = require('../utils/security');
const {
  isSafeAvatarUrl,
  isValidImageMagicNumber,
  escapeXml,
  escapeSvg,
  generateCertificateSvg
} = require('../utils/validation');

// ─── Esquemas de Validación de Entrada ───
const uploadFlyerSchema = z.object({
  filename: z.string().min(1).max(255),
  dataUrl: z.string().min(1).max(8 * 1024 * 1024).refine(val => val.startsWith('data:image/'), {
    message: 'Solo se permiten imágenes válidas en formato Data URL'
  }),
  runId: z.string().min(1).max(128),
  theme: z.string().max(50).optional(),
  sponsors: z.array(z.string().max(255)).max(100).optional(),
  brandLogo: z.string().max(2 * 1024 * 1024).refine(val => !val || val.startsWith('data:image/') || val.startsWith('http'), {
    message: 'brandLogo debe ser un Data URL o URL válida'
  }).optional().nullable(),
  isPublic: z.boolean().optional()
});

// ─── TEMPLATE CACHING HELPER ───
let cachedTemplateHtml = '';
let lastFetchTime = 0;

async function getTemplateHtml() {
  const now = Date.now();
  if (cachedTemplateHtml && (now - lastFetchTime < 5 * 60 * 1000)) {
    return cachedTemplateHtml;
  }

  const hostingUrl = 'https://fairdrawapp.web.app/index.html';
  try {
    if (!process.env.FUNCTIONS_EMULATOR) {
      console.log(`[getTemplateHtml] Fetching latest template from: ${hostingUrl}`);
      const response = await fetch(hostingUrl, { signal: AbortSignal.timeout ? AbortSignal.timeout(3000) : undefined });
      if (response.ok) {
        const html = await response.text();
        if (html.includes('<div id="root">') || html.includes('id="root"')) {
          cachedTemplateHtml = html;
          lastFetchTime = now;
          console.log('[getTemplateHtml] Successfully fetched and cached template from hosting.');
          return html;
        }
      }
      console.warn(`[getTemplateHtml] Fetch returned status ${response.status}. Falling back to disk.`);
    }
  } catch (err) {
    console.warn('[getTemplateHtml] Failed to fetch template from hosting:', err.message);
  }

  const templatePath = fsPath.join(__dirname, '..', '..', 'index_template.html');
  if (fs.existsSync(templatePath)) {
    cachedTemplateHtml = fs.readFileSync(templatePath, 'utf8');
    lastFetchTime = now;
    return cachedTemplateHtml;
  }
  
  const fallbackPath = fsPath.join(__dirname, '..', '..', '..', 'fairdraw', 'dist', 'index.html');
  if (fs.existsSync(fallbackPath)) {
    cachedTemplateHtml = fs.readFileSync(fallbackPath, 'utf8');
    lastFetchTime = now;
    return cachedTemplateHtml;
  }

  throw new Error('HTML template not found on disk or network');
}

// ─── HANDLERS ───

const uploadFlyer = (req, res) => {
  runSecureHandler(req, res, { requireJson: true }, async () => {
    if (req.method !== 'POST') return sendError(res, 405, 'Method Not Allowed');

    let uid;
    try {
      const decoded = await verifyUser(req);
      uid = decoded.uid;
    } catch {
      return sendError(res, 401, 'Unauthorized');
    }

    const rlUpload = await isRateLimited(uid, 'upload_flyer_limit', 10, 60000);
    if (rlUpload) {
      return sendError(res, 429, 'Demasiadas solicitudes de subida. Límite excedido (máximo 10 por minuto).');
    }

    const parsed = uploadFlyerSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(res, 400, 'Datos de solicitud inválidos.');
    }

    const { filename, dataUrl, runId, theme, sponsors, brandLogo, isPublic = true } = parsed.data;

    if (dataUrl.length > 8 * 1024 * 1024) {
      return sendError(res, 400, 'La imagen es demasiado grande (máximo 5MB)');
    }

    const sanitizedFilename = filename.replace(/[^a-zA-Z0-9_\.-]/g, '');
    if (sanitizedFilename.includes('..') || sanitizedFilename.startsWith('/') || sanitizedFilename.startsWith('\\')) {
      return sendError(res, 400, 'Nombre de archivo inválido');
    }

    if (!dataUrl.startsWith('data:image/')) {
      return sendError(res, 400, 'Solo se permiten imágenes válidas');
    }

    try {
      const docSnap = await db.collection('sorteos').doc(runId).get();
      if (!docSnap.exists || docSnap.data().uid !== uid) {
        return sendError(res, 403, 'No autorizado para subir flyers de este sorteo');
      }
      const raffleData = docSnap.data();
      if (raffleData.status !== 'completed') {
        return sendError(res, 400, 'El sorteo debe estar finalizado para subir un flyer');
      }
      if (raffleData.certUrl) {
        console.log(`[uploadFlyer] El flyer ya existe para el sorteo ${maskId(runId)}. Retornando certUrl existente.`);
        return res.status(200).json({ ok: true, url: raffleData.certUrl });
      }
    } catch (dbErr) {
      return sendError(res, 500, 'Error verificando propiedad del sorteo');
    }

    try {
      const base64Data = dataUrl.replace(/^data:image\/\w+;base64,/, '');
      const buffer = Buffer.from(base64Data, 'base64');
      
      if (!isValidImageMagicNumber(buffer)) {
        return sendError(res, 400, 'Tipo de archivo no permitido. Solo se permiten imágenes binarias (PNG, JPEG, WEBP).');
      }
      
      if (buffer.length > 5 * 1024 * 1024) {
        return sendError(res, 400, 'La imagen supera el límite de 5MB');
      }
      
      const sharp = require('sharp');
      const sanitizedBuffer = await sharp(buffer)
        .png()
        .resize(1200, 1200, { fit: 'inside', withoutEnlargement: true })
        .toBuffer();

      let bucketName = 'fairdrawapp.firebasestorage.app';
      let bucket = admin.storage().bucket(bucketName);
      
      let file = bucket.file(`flyers/${sanitizedFilename}`);
      
      const token = crypto.randomUUID();
      try {
        await file.save(sanitizedBuffer, { 
          metadata: { 
            contentType: 'image/png',
            metadata: {
              firebaseStorageDownloadTokens: token
            }
          }
        });
        try {
          await file.makePublic();
        } catch (aclErr) {
          console.warn(`[uploadFlyer] makePublic falló para ${file.name} (puede deberse a PAP), usando token de descarga:`, aclErr.message);
        }
      } catch (err1) {
        console.warn(`[uploadFlyer] Falló subir a ${bucketName}`, err1.message);
      }

      const url = `https://firebasestorage.googleapis.com/v0/b/${bucketName}/o/${encodeURIComponent(file.name)}?alt=media&token=${token}`;
      
      try {
        const docRef = db.collection('sorteos').doc(runId);
        const updateData = { certUrl: url, isPublic };
        if (theme) updateData.theme = theme;
        if (sponsors) updateData.sponsors = sponsors;
        if (brandLogo !== undefined) updateData.brandLogo = brandLogo;
        await docRef.update(updateData);
      } catch (dbErr) {
        console.warn('[uploadFlyer] No se pudo guardar certUrl en db', dbErr.message);
      }

      try {
        const pubData = { certUrl: url, isPublic, uid };
        if (theme) pubData.theme = theme;
        if (sponsors) pubData.sponsors = sponsors;
        if (brandLogo !== undefined) pubData.brandLogo = brandLogo;
        await db.collection('public_certs').doc(runId).set(pubData, { merge: true });
      } catch (pubErr) {
        console.warn('[uploadFlyer] No se pudo actualizar public_certs:', pubErr.message);
      }

      console.log(`[uploadFlyer] Subido flyer exitosamente: ${url}`);
      return res.status(200).json({ ok: true, url });

    } catch (err) {
      console.error('[uploadFlyer] Error fatal:', err.message || err);
      return sendError(res, 500, 'Error interno del servidor.');
    }
  });
};

const renderCert = async (req, res) => {
  if (req.rawBody && req.rawBody.length > 10 * 1024 * 1024) {
    return res.status(413).send('<h1>Payload Too Large</h1>');
  }
  try {
    const clientIp = getTrustedClientIp(req);
    const renderCertLimited = await isRateLimited(clientIp || 'unknown_ip', 'render_cert_ip_limit', 5, 60000);
    if (renderCertLimited) {
      return res.status(429).send('<h1>Demasiadas solicitudes. Límite excedido (máximo 5 por minuto).</h1>');
    }

    const parts = req.path.split('/cert/');
    const runId = parts.length > 1 ? parts[1].replace(/\//g, '') : null;
    if (!runId) return res.status(404).send('Not Found');
    
    const docSnap = await db.collection('public_certs').doc(runId).get();
    if (!docSnap.exists) return res.status(404).send('<h1>Certificado no encontrado / Sorteo no válido</h1>');
    
    const sortData = docSnap.data();
    const certUrl = sortData.certUrl;
    if (!certUrl) return res.status(404).send('<h1>El creador aún no ha generado la placa gráfica de este ganador.</h1>');

    const html = `
      <!DOCTYPE html>
      <html lang="es">
      <head>
        <meta charset="utf-8">
        <title>Certificado Oficial del Sorteo - FairDraw</title>
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <meta name="referrer" content="no-referrer">
        <meta http-equiv="refresh" content="0; url=/?cert=${runId}">
        <script>window.location.replace("/?cert=" + encodeURIComponent("${runId}"));</script>
        
        <!-- Open Graph / Redes Sociales -->
        <meta property="og:type" content="website">
        <meta property="og:title" content="¡Ganador Oficial! - Certificado FairDraw🏆">
        <meta property="og:description" content="Sorteo auditado de forma 100% transparente.">
        <meta property="og:image" content="${certUrl}">
        
        <!-- Twitter -->
        <meta name="twitter:card" content="summary_large_image">
        <meta name="twitter:title" content="Certificado Oficial - FairDraw🏆">
        <meta name="twitter:description" content="Sorteo auditado y limpio de bots.">
        <meta name="twitter:image" content="${certUrl}">
        
        <style>
          body { background: #09090b; color: #fff; font-family: sans-serif; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; }
        </style>
      </head>
      <body>
        <h3>Cargando certificado oficial...</h3>
      </body>
      </html>
    `;

    res.set('Content-Security-Policy', "default-src 'none'; img-src *; style-src 'unsafe-inline'; frame-ancestors 'none';");
    res.set('X-Frame-Options', 'DENY');
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'no-referrer');
    res.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
    res.set('Cache-Control', 'public, max-age=86400, s-maxage=86400');
    res.status(200).send(html);
  } catch (err) {
    console.error('[renderCert] Error:', err.message || err);
    res.status(500).send('<h1>Error interno cargando certificado</h1>');
  }
};

const finalizeTerms = (req, res) => {
  runSecureHandler(req, res, { requireJson: true }, async () => {
    if (req.method !== 'POST') return sendError(res, 405, 'Method Not Allowed');

    let uid;
    try {
      const decoded = await verifyUser(req);
      uid = decoded.uid;
    } catch {
      return sendError(res, 401, 'Unauthorized');
    }

    const isTermsLimited = await isRateLimited(uid, 'finalize_terms_uid_limit', 10, 60000);
    if (isTermsLimited) {
      return sendError(res, 429, 'Demasiadas solicitudes de finalización de términos. Por favor espera un minuto.');
    }

    const { birthDate, termsVersion, privacyVersion, dataConsent } = req.body;

    if (!birthDate || typeof birthDate !== 'string') {
      return sendError(res, 400, 'birthDate requerido');
    }
    if (!termsVersion || !privacyVersion) {
      return sendError(res, 400, 'termsVersion y privacyVersion requeridos');
    }
    if (dataConsent !== true) {
      return sendError(res, 400, 'Se requiere consentimiento explícito de tratamiento de datos');
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) {
      return sendError(res, 400, 'Formato de birthDate inválido (YYYY-MM-DD esperado)');
    }

    const today = new Date();
    const birth = new Date(birthDate);
    let age = today.getFullYear() - birth.getFullYear();
    const m = today.getMonth() - birth.getMonth();
    if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) age--;
    if (age < 13) {
      return sendError(res, 400, 'El usuario debe tener al menos 13 años (COPPA)');
    }

    let encryptedBirthDate;
    try {
      encryptedBirthDate = encrypt(birthDate);
    } catch (encErr) {
      console.error('[finalizeTerms] Error cifrando birthDate:', encErr.message);
      return sendError(res, 500, 'Error interno de cifrado');
    }

    try {
      const userRef = db.collection('users').doc(uid);
      await db.runTransaction(async (tx) => {
        const userSnap = await tx.get(userRef);
        const data = userSnap.exists ? userSnap.data() : {};
        
        const updateData = {
          birthDate: encryptedBirthDate,
          acceptedTermsAt: admin.firestore.FieldValue.serverTimestamp(),
          acceptedTermsVersion: String(termsVersion),
          acceptedPrivacyAt: admin.firestore.FieldValue.serverTimestamp(),
          acceptedPrivacyVersion: String(privacyVersion),
          dataConsentAt: admin.firestore.FieldValue.serverTimestamp()
        };

        if (!userSnap.exists || data.coins === undefined) {
          updateData.coins = 0;
          updateData.coinBatches = [];
        }
        if (!userSnap.exists || data.totalSorteos === undefined) {
          updateData.totalSorteos = 0;
        }
        if (!userSnap.exists || !data.createdAt) {
          updateData.createdAt = admin.firestore.FieldValue.serverTimestamp();
        }

        tx.set(userRef, updateData, { merge: true });
      });
    } catch (dbErr) {
      console.error('[finalizeTerms] Error guardando términos de usuario:', dbErr.message);
      return sendError(res, 500, 'Error guardando términos de usuario');
    }

    console.log(`[finalizeTerms] Términos finalizados para uid: ${maskId(uid)}`);
    return res.status(200).json({ ok: true });
  });
};

const translateBlogPost = (req, res) => {
  runSecureHandler(req, res, { requireJson: true, requireAppCheck: false }, async () => {
    if (req.method !== 'POST') return sendError(res, 405, 'Method Not Allowed');

    let decoded;
    try {
      decoded = await verifyUser(req);
    } catch {
      return sendError(res, 401, 'Unauthorized');
    }

    const isDbAdmin = await verifyAdminStatus(decoded.uid);
    if (!decoded.admin || !isDbAdmin) {
      return sendError(res, 403, 'Forbidden — solo los administradores autorizados pueden traducir artículos');
    }

    const { title, summary, content, sourceLang, metaTitle, metaDescription, imageAlt } = req.body;
    if (!title || !content || !sourceLang) {
      return sendError(res, 400, 'Faltan campos obligatorios: title, content, sourceLang');
    }

    if (title.length > 500) return sendError(res, 400, 'Título demasiado largo (máx 500 caracteres)');
    if (summary && summary.length > 2000) return sendError(res, 400, 'Resumen demasiado largo (máx 2000 caracteres)');
    if (content.length > 150000) return sendError(res, 400, 'Contenido demasiado largo (máx 150KB)');
    if (metaTitle && metaTitle.length > 500) return sendError(res, 400, 'Meta Title demasiado largo (máx 500 caracteres)');
    if (metaDescription && metaDescription.length > 2000) return sendError(res, 400, 'Meta Description demasiado largo (máx 2000 caracteres)');
    if (imageAlt && imageAlt.length > 2000) return sendError(res, 400, 'Texto ALT de imagen demasiado largo (máx 2000 caracteres)');

    const languages = ['es', 'en', 'pt', 'ru', 'ar'];
    if (!languages.includes(sourceLang)) {
      return sendError(res, 400, 'Idioma de origen no soportado');
    }

    const targetLangs = languages.filter(l => l !== sourceLang);
    const apiKey = getGeminiApiKey();
    const ai = new GoogleGenAI({ apiKey });
    const translations = {};

    const translateForLang = async (targetLang) => {
      const langNames = {
        es: 'Español / Spanish',
        en: 'Inglés / English',
        pt: 'Português / Portuguese',
        ru: 'Ruso / Russian',
        ar: 'Árabe / Arabic'
      };

      const sourceLangName = langNames[sourceLang] || sourceLang;
      const targetLangName = langNames[targetLang] || targetLang;

      const systemPrompt = `You are a professional translator and SEO expert. Translate the provided blog post fields from ${sourceLangName} to ${targetLangName}.
CRITICAL REQUIREMENTS:
1. Maintain all Markdown syntax (such as headers '#', '##', bold '**', italics '*', lists '-', blockquotes '>', links '[text](url)', and double newlines for paragraphs) EXACTLY as they are. Do not translate code blocks, HTML tags, or URL paths inside markdown links.
2. Translate the Title, Summary, Meta Title, Meta Description, and Image Alt accurately. If Meta Title or Meta Description is empty or missing, translate the main title or summary/first lines of content to generate suitable translations for them. If Image Alt is empty or missing, translate nothing or output an empty string for it.
3. For the 'slug', generate a clean, SEO-friendly, URL-safe slug in ${targetLangName} corresponding to the translated title. Use only lowercase letters, numbers, and dashes. No accents, spaces, or special characters.
4. Respond ONLY with a valid JSON object matching the JSON schema below. Do not wrap the JSON in markdown code blocks like \`\`\`json.

JSON Schema:
{
  "title": "Translated Title",
  "summary": "Translated Summary",
  "content": "Translated Markdown Content",
  "slug": "translated-seo-friendly-slug",
  "metaTitle": "Translated Meta Title",
  "metaDescription": "Translated Meta Description",
  "imageAlt": "Translated Image Alt Text"
}`;

      const userPrompt = `Fields to translate:
1. Title:
${title}

2. Summary:
${summary || ''}

3. Content:
${content}

4. Meta Title:
${metaTitle || ''}

5. Meta Description:
${metaDescription || ''}

6. Image Alt:
${imageAlt || ''}`;

      const makeCall = async (modelName) => {
        const response = await ai.models.generateContent({
          model: modelName,
          contents: userPrompt,
          config: {
            systemInstruction: systemPrompt,
            responseMimeType: 'application/json',
            safetySettings: [
              { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_NONE' },
              { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_NONE' },
              { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_NONE' },
              { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_NONE' }
            ]
          }
        });

        const text = response.text || '';
        let cleanText = text.replace(/\`\`\`(?:json)?[sS]*?\`\`\`/g, s => s.replace(/\`\`\`(?:json)?/g, '').replace(/\`\`\`/g, '')).trim();
        const start = cleanText.indexOf('{');
        const end = cleanText.lastIndexOf('}');
        if (start >= 0 && end >= 0) {
          cleanText = cleanText.substring(start, end + 1);
        }

        const parsed = JSON.parse(cleanText);
        if (parsed.title && parsed.content && parsed.slug) {
          parsed.metaTitle = parsed.metaTitle || parsed.title;
          parsed.metaDescription = parsed.metaDescription || parsed.summary || '';
          parsed.imageAlt = parsed.imageAlt || '';
          return parsed;
        }
        throw new Error('JSON missing fields');
      };

      const resilientCall = async (modelName, maxRetries = 3) => {
        let attempt = 0;
        while (attempt <= maxRetries) {
          try {
            return await makeCall(modelName);
          } catch (err) {
            console.warn(`[translateBlogPost] Attempt ${attempt} failed for model ${modelName} and lang ${targetLang}:`, err.message);
            if (attempt === maxRetries) {
              throw err;
            }
            const wait = Math.pow(2, attempt) * 1000 + Math.random() * 500;
            await new Promise(r => setTimeout(r, wait));
            attempt++;
          }
        }
      };

      try {
        return await resilientCall('gemini-3.1-flash-lite');
      } catch (err) {
        console.warn(`[translateBlogPost] Primary model gemini-3.1-flash-lite failed for lang ${targetLang}. Trying fallback gemini-3.1-pro-preview. Error:`, err.message);
        try {
          return await resilientCall('gemini-3.1-pro-preview');
        } catch (errPro) {
          console.warn(`[translateBlogPost] Fallback model gemini-3.1-pro-preview failed for lang ${targetLang}. Trying final fallback gemini-3.5-flash. Error:`, errPro.message);
          try {
            return await resilientCall('gemini-3.5-flash');
          } catch (errFallback) {
            throw new Error(`Fallback gemini-3.5-flash also failed: ${errFallback.message}`);
          }
        }
      }
    };

    try {
      const promises = targetLangs.map(async (lang) => {
        const result = await translateForLang(lang);
        translations[lang] = result;
      });
      await Promise.all(promises);
      return res.status(200).json({ translations });
    } catch (err) {
      console.error('[translateBlogPost] Translation failed:', err.message);
      return sendError(res, 500, 'Error interno del servidor.');
    }
  });
};

const renderBlogPost = async (req, res) => {
  if (req.rawBody && req.rawBody.length > 10 * 1024 * 1024) {
    return res.status(413).send('<h1>Payload Too Large</h1>');
  }
  if (req.headers['x-forwarded-proto'] === 'http') {
    return res.redirect(301, 'https://' + req.hostname + req.originalUrl);
  }
  try {
    const clientIp = getTrustedClientIp(req);
    const renderBlogPostLimited = await isRateLimited(clientIp || 'unknown_ip', 'render_blog_ip_limit', 15, 60000);
    if (renderBlogPostLimited) {
      return res.status(429).send('<h1>Demasiadas solicitudes. Límite excedido (máximo 15 por minuto).</h1>');
    }

    const path = req.path || '';
    let lang = 'es';
    let slug = '';
    
    const blogMatch = path.match(/^\/(?:(es|en|pt|ru|ar)\/)?blog\/(.+)$/i);
    if (blogMatch) {
      lang = blogMatch[1] ? blogMatch[1].toLowerCase() : 'es';
      slug = blogMatch[2].replace(/\/+$/, '');
    }

    if (!slug) {
      const redirectUrl = blogMatch && blogMatch[1] ? `/${lang}/blog` : '/blog';
      return res.redirect(301, redirectUrl);
    }

    let blogSnap = await db.collection('blog')
      .where('slug', '==', slug)
      .where('language', '==', lang)
      .where('status', '==', 'published')
      .limit(1)
      .get();

    let postData = null;
    let postLang = lang;
    let postSlug = slug;

    if (!blogSnap.empty) {
      postData = blogSnap.docs[0].data();
      postData.id = blogSnap.docs[0].id;
    } else {
      const globalSnap = await db.collection('blog')
        .where('slug', '==', slug)
        .where('status', '==', 'published')
        .limit(1)
        .get();

      if (!globalSnap.empty) {
        const matchedPost = globalSnap.docs[0].data();
        const matchedId = globalSnap.docs[0].id;
        const groupId = matchedPost.translationGroupId || matchedId;

        const transSnap = await db.collection('blog')
          .where('translationGroupId', '==', groupId)
          .where('language', '==', lang)
          .where('status', '==', 'published')
          .limit(1)
          .get();

        if (!transSnap.empty) {
          const transData = transSnap.docs[0].data();
          const langSuffix = lang === 'es' ? '' : lang + '/';
          return res.redirect(301, `https://fairdrawapp.com/${langSuffix}blog/${transData.slug}`);
        } else {
          const originalLang = matchedPost.language || 'es';
          const originalLangSuffix = originalLang === 'es' ? '' : originalLang + '/';
          return res.redirect(301, `https://fairdrawapp.com/${originalLangSuffix}blog/${matchedPost.slug}`);
        }
      }
    }

    if (!postData) {
      const redirectUrl = `/${lang}/blog`;
      return res.redirect(302, redirectUrl);
    }
    
    // Obtenemos todas las traducciones para el grupo para inyectar los hreflang correctos
    const groupId = postData.translationGroupId || postData.id;
    const allTransSnap = await db.collection('blog')
      .where('translationGroupId', '==', groupId)
      .where('status', '==', 'published')
      .get();
      
    const translations = {};
    if (!allTransSnap.empty) {
      allTransSnap.forEach(d => {
        const dData = d.data();
        if (dData.language && dData.slug) {
          translations[dData.language] = dData.slug;
        }
      });
    } else {
      translations[postLang] = postSlug;
    }
    if (postData.id === groupId) {
      translations[postData.language || 'es'] = postData.slug;
    }

    const title = postData.metaTitle || postData.title || 'FairDraw Blog';
    const description = postData.metaDescription || postData.summary || 'Noticias, trucos y consejos para realizar sorteos transparentes.';
    let imageUrl = postData.imageUrl || 'https://fairdrawapp.com/og-image.jpg';

    const imageAlt = postData.imageAlt || '';
    const langSuffix = postLang === 'es' ? '' : postLang + '/';
    const canonicalUrl = `https://fairdrawapp.com/${langSuffix}blog/${postSlug}`;

    let templateHtml = '';
    try {
      templateHtml = await getTemplateHtml();
    } catch (err) {
      console.error('[renderBlogPost] getTemplateHtml error:', err.message);
      return res.status(500).send('HTML template not found');
    }

    let html = templateHtml;

    html = html.replace('<html lang="es"', `<html lang="${lang}"`);
    html = html.replace(/<link rel="canonical" href="[^"]*"\s*\/?>/g, `<link rel="canonical" href="${canonicalUrl}" />`);
    
    // Build correct hreflang block for this blog post
    let hreflangBlock = '';
    ['es', 'en', 'pt', 'ru', 'ar'].forEach(l => {
      if (translations[l]) {
        const suffix = l === 'es' ? '' : l + '/';
        hreflangBlock += `<link rel="alternate" hreflang="${l}" href="https://fairdrawapp.com/${suffix}blog/${translations[l]}" />\n`;
      }
    });
    if (translations['es']) {
      hreflangBlock += `<link rel="alternate" hreflang="x-default" href="https://fairdrawapp.com/blog/${translations['es']}" />\n`;
    } else if (Object.keys(translations).length > 0) {
      const firstLang = Object.keys(translations)[0];
      const suffix = firstLang === 'es' ? '' : firstLang + '/';
      hreflangBlock += `<link rel="alternate" hreflang="x-default" href="https://fairdrawapp.com/${suffix}blog/${translations[firstLang]}" />\n`;
    }

    // Remove ALL existing alternate/hreflang tags from template, then inject correct block
    // Strategy: remove all <link rel="alternate" ...> tags in one pass, then insert after canonical
    html = html.replace(/<link rel="alternate"[^>]*\/?>\n?/g, '');
    html = html.replace(/(<link rel="canonical"[^>]*\/?>)/, `$1\n    ${hreflangBlock.trim()}`);
    
    html = html.replace(/<title>[^<]*<\/title>/g, `<title>${escapeXml(title)}</title>`);
    html = html.replace(/<meta name="description" content="[^"]*"\s*\/?>/g, `<meta name="description" content="${escapeXml(description)}" />`);
    html = html.replace(/<meta property="og:title" content="[^"]*"\s*\/?>/g, `<meta property="og:title" content="${escapeXml(title)}" />`);
    html = html.replace(/<meta property="og:description" content="[^"]*"\s*\/?>/g, `<meta property="og:description" content="${escapeXml(description)}" />`);
    html = html.replace(/<meta property="og:url" content="[^"]*"\s*\/?>/g, `<meta property="og:url" content="${canonicalUrl}" />`);
    html = html.replace(/<meta name="twitter:title" content="[^"]*"\s*\/?>/g, `<meta name="twitter:title" content="${escapeXml(title)}" />`);
    html = html.replace(/<meta name="twitter:description" content="[^"]*"\s*\/?>/g, `<meta name="twitter:description" content="${escapeXml(description)}" />`);
    html = html.replace(/<meta property="og:image" content="[^"]*"\s*\/?>/g, `<meta property="og:image" content="${escapeXml(imageUrl)}" />`);
    html = html.replace(/<meta name="twitter:image" content="[^"]*"\s*\/?>/g, `<meta name="twitter:image" content="${escapeXml(imageUrl)}" />`);
    if (imageAlt) {
      html = html.replace(/<meta property="og:image:alt" content="[^"]*"\s*\/?>/g, `<meta property="og:image:alt" content="${escapeXml(imageAlt)}" />`);
      html = html.replace(/<meta name="twitter:image:alt" content="[^"]*"\s*\/?>/g, `<meta name="twitter:image:alt" content="${escapeXml(imageAlt)}" />`);
    }

    // Inyectar HTML estático pre-renderizado del post para crawlers de SEO y buscadores
    const preRenderedHtml = getPreRenderedBlogPostHtml(postData, lang);
    html = html.replace(/<div id="root">[\s\S]*?<\/div>\s*<script type="module"/i, `<div id="root">${preRenderedHtml}</div>\n    <script type="module"`);

    res.set('Content-Security-Policy', "default-src 'self' https://apis.google.com https://www.google.com https://www.gstatic.com https://fairdrawapp.firebaseapp.com https://fairdraw-admin.firebaseapp.com https://fairdrawapp.web.app; script-src 'self' 'sha256-0VPN7V9TZVaKY49XDDr+Wml4ms7nj3npdRbTlkfbYLo=' 'unsafe-inline' https://apis.google.com https://www.google.com https://www.gstatic.com https://fairdrawapp.firebaseapp.com https://fairdraw-admin.firebaseapp.com https://fairdrawapp.web.app https://fairdrawapp.com https://www.googletagmanager.com https://www.google-analytics.com https://googleads.g.doubleclick.net https://www.googleadservices.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https://fairdrawapp.com https://api.qrserver.com https://flagcdn.com https://*.firebasestorage.googleapis.com https://firebasestorage.googleapis.com https://*.googleusercontent.com https://*.fbcdn.net https://*.instagram.com https://*.cdninstagram.com https://*.tiktok.com https://*.tiktokcdn.com https://*.byteoversea.com https://*.ibyteimg.com https://*.cloudfunctions.net https://*.run.app https://www.googletagmanager.com https://www.google-analytics.com https://*.doubleclick.net https://googleads.g.doubleclick.net; connect-src 'self' https://apis.google.com https://www.google.com https://*.googleapis.com https://fairdrawapp.firebaseapp.com https://fairdraw-admin.firebaseapp.com https://fairdrawapp.web.app https://*.firebaseio.com wss://*.firebaseio.com https://api.revenuecat.com https://api.nowpayments.io https://*.cloudfunctions.net https://*.run.app https://fonts.googleapis.com https://fonts.gstatic.com https://flagcdn.com https://*.firebasestorage.googleapis.com https://firebasestorage.googleapis.com https://*.googleusercontent.com https://*.fbcdn.net https://*.instagram.com https://*.cdninstagram.com https://*.tiktok.com https://*.tiktokcdn.com https://*.byteoversea.com https://*.ibyteimg.com https://www.googletagmanager.com https://www.google-analytics.com https://*.google-analytics.com https://ad.doubleclick.net https://googleads.g.doubleclick.net https://www.googleadservices.com; frame-src 'self' https://www.google.com https://fairdrawapp.firebaseapp.com https://fairdraw-admin.firebaseapp.com https://www.googletagmanager.com; frame-ancestors 'none'; object-src 'none';");
    res.set('X-Frame-Options', 'DENY');
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'no-referrer');
    res.set('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
    res.set('Cache-Control', 'public, max-age=600, s-maxage=600');
    res.status(200).send(html);
  } catch (err) {
    console.error('[renderBlogPost] Error:', err.message || err);
    res.status(500).send('<h1>Error interno cargando artículo</h1>');
  }
};

const renderSitemap = async (req, res) => {
  try {
    const blogSnap = await db.collection('blog')
      .where('status', '==', 'published')
      .get();

    const posts = [];
    blogSnap.forEach(doc => {
      posts.push({ id: doc.id, ...doc.data() });
    });

    const groups = {};
    posts.forEach(post => {
      const groupId = post.translationGroupId || post.id;
      if (!groups[groupId]) {
        groups[groupId] = {};
      }
      groups[groupId][post.language] = post;
    });

    let xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:xhtml="http://www.w3.org/1999/xhtml">

  <!-- ========================================== -->
  <!-- FairDraw — Sitemap Multilingüe Dinámico     -->
  <!-- Generado automáticamente en tiempo real     -->
  <!-- ========================================== -->

  <!-- ══ HOMEPAGE — 5 versiones multilingües ══ -->
`;

    const languages = ['es', 'en', 'pt', 'ru', 'ar'];

    languages.forEach(lang => {
      const langSuffix = lang === 'es' ? '' : lang;
      xml += `  <!-- Homepage: ${lang.toUpperCase()} -->
  <url>
    <loc>https://fairdrawapp.com/${langSuffix}</loc>
    <lastmod>2026-06-11</lastmod>
    <changefreq>weekly</changefreq>
    <priority>1.0</priority>\n`;
      
      languages.forEach(altLang => {
        const altLangSuffix = altLang === 'es' ? '' : altLang;
        xml += `    <xhtml:link rel="alternate" hreflang="${altLang}" href="https://fairdrawapp.com/${altLangSuffix}" />\n`;
      });
      xml += `    <xhtml:link rel="alternate" hreflang="x-default" href="https://fairdrawapp.com/" />\n`;
      xml += `  </url>\n\n`;
    });

    xml += `  <!-- ══ BLOG — Índice ══ -->
  <url>
    <loc>https://fairdrawapp.com/blog</loc>
    <lastmod>2026-06-11</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.8</priority>
  </url>

  <!-- ══ PRICING — Página de precios multilingüe ══ -->
  <url>
    <loc>https://fairdrawapp.com/pricing</loc>
    <lastmod>${new Date().toISOString().split('T')[0]}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.9</priority>
    <xhtml:link rel="alternate" hreflang="es" href="https://fairdrawapp.com/pricing" />
    <xhtml:link rel="alternate" hreflang="en" href="https://fairdrawapp.com/en/pricing" />
    <xhtml:link rel="alternate" hreflang="pt" href="https://fairdrawapp.com/pt/pricing" />
    <xhtml:link rel="alternate" hreflang="ru" href="https://fairdrawapp.com/ru/pricing" />
    <xhtml:link rel="alternate" hreflang="ar" href="https://fairdrawapp.com/ar/pricing" />
    <xhtml:link rel="alternate" hreflang="x-default" href="https://fairdrawapp.com/pricing" />
  </url>
  <url>
    <loc>https://fairdrawapp.com/en/pricing</loc>
    <lastmod>${new Date().toISOString().split('T')[0]}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.9</priority>
    <xhtml:link rel="alternate" hreflang="es" href="https://fairdrawapp.com/pricing" />
    <xhtml:link rel="alternate" hreflang="en" href="https://fairdrawapp.com/en/pricing" />
    <xhtml:link rel="alternate" hreflang="pt" href="https://fairdrawapp.com/pt/pricing" />
    <xhtml:link rel="alternate" hreflang="ru" href="https://fairdrawapp.com/ru/pricing" />
    <xhtml:link rel="alternate" hreflang="ar" href="https://fairdrawapp.com/ar/pricing" />
    <xhtml:link rel="alternate" hreflang="x-default" href="https://fairdrawapp.com/pricing" />
  </url>
  <url>
    <loc>https://fairdrawapp.com/pt/pricing</loc>
    <lastmod>${new Date().toISOString().split('T')[0]}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.9</priority>
    <xhtml:link rel="alternate" hreflang="es" href="https://fairdrawapp.com/pricing" />
    <xhtml:link rel="alternate" hreflang="en" href="https://fairdrawapp.com/en/pricing" />
    <xhtml:link rel="alternate" hreflang="pt" href="https://fairdrawapp.com/pt/pricing" />
    <xhtml:link rel="alternate" hreflang="ru" href="https://fairdrawapp.com/ru/pricing" />
    <xhtml:link rel="alternate" hreflang="ar" href="https://fairdrawapp.com/ar/pricing" />
    <xhtml:link rel="alternate" hreflang="x-default" href="https://fairdrawapp.com/pricing" />
  </url>

  <!-- ══ FAQS — Preguntas frecuentes multilingüe ══ -->
  <url>
    <loc>https://fairdrawapp.com/faqs</loc>
    <lastmod>${new Date().toISOString().split('T')[0]}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.8</priority>
    <xhtml:link rel="alternate" hreflang="es" href="https://fairdrawapp.com/faqs" />
    <xhtml:link rel="alternate" hreflang="en" href="https://fairdrawapp.com/en/faqs" />
    <xhtml:link rel="alternate" hreflang="pt" href="https://fairdrawapp.com/pt/faqs" />
    <xhtml:link rel="alternate" hreflang="ru" href="https://fairdrawapp.com/ru/faqs" />
    <xhtml:link rel="alternate" hreflang="ar" href="https://fairdrawapp.com/ar/faqs" />
    <xhtml:link rel="alternate" hreflang="x-default" href="https://fairdrawapp.com/faqs" />
  </url>
  <url>
    <loc>https://fairdrawapp.com/en/faqs</loc>
    <lastmod>${new Date().toISOString().split('T')[0]}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.8</priority>
    <xhtml:link rel="alternate" hreflang="es" href="https://fairdrawapp.com/faqs" />
    <xhtml:link rel="alternate" hreflang="en" href="https://fairdrawapp.com/en/faqs" />
    <xhtml:link rel="alternate" hreflang="pt" href="https://fairdrawapp.com/pt/faqs" />
    <xhtml:link rel="alternate" hreflang="ru" href="https://fairdrawapp.com/ru/faqs" />
    <xhtml:link rel="alternate" hreflang="ar" href="https://fairdrawapp.com/ar/faqs" />
    <xhtml:link rel="alternate" hreflang="x-default" href="https://fairdrawapp.com/faqs" />
  </url>
  <url>
    <loc>https://fairdrawapp.com/pt/faqs</loc>
    <lastmod>${new Date().toISOString().split('T')[0]}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.8</priority>
    <xhtml:link rel="alternate" hreflang="es" href="https://fairdrawapp.com/faqs" />
    <xhtml:link rel="alternate" hreflang="en" href="https://fairdrawapp.com/en/faqs" />
    <xhtml:link rel="alternate" hreflang="pt" href="https://fairdrawapp.com/pt/faqs" />
    <xhtml:link rel="alternate" hreflang="ru" href="https://fairdrawapp.com/ru/faqs" />
    <xhtml:link rel="alternate" hreflang="ar" href="https://fairdrawapp.com/ar/faqs" />
    <xhtml:link rel="alternate" hreflang="x-default" href="https://fairdrawapp.com/faqs" />
  </url>

\n\n  <!-- ══ LANDING PAGES — Herramientas de Sorteo (10 páginas estáticas) ══ -->


  <!-- Sorteos TikTok (ES) + Giveaway picker TikTok (EN) + Sorteios TikTok (PT) + Rozygrysh TikTok (RU) + Qura TikTok (AR) -->
  <url>
    <loc>https://fairdrawapp.com/sorteos-tiktok</loc>
    <lastmod>2026-07-01</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.9</priority>
    <xhtml:link rel="alternate" hreflang="es" href="https://fairdrawapp.com/sorteos-tiktok" />
    <xhtml:link rel="alternate" hreflang="en" href="https://fairdrawapp.com/tiktok-giveaway-picker" />
    <xhtml:link rel="alternate" hreflang="pt" href="https://fairdrawapp.com/sorteios-tiktok" />
    <xhtml:link rel="alternate" hreflang="ru" href="https://fairdrawapp.com/rozygrysh-tiktok" />
    <xhtml:link rel="alternate" hreflang="ar" href="https://fairdrawapp.com/qura-tiktok" />
    <xhtml:link rel="alternate" hreflang="x-default" href="https://fairdrawapp.com/sorteos-tiktok" />
  </url>

  <url>
    <loc>https://fairdrawapp.com/tiktok-giveaway-picker</loc>
    <lastmod>2026-07-01</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.9</priority>
    <xhtml:link rel="alternate" hreflang="es" href="https://fairdrawapp.com/sorteos-tiktok" />
    <xhtml:link rel="alternate" hreflang="en" href="https://fairdrawapp.com/tiktok-giveaway-picker" />
    <xhtml:link rel="alternate" hreflang="pt" href="https://fairdrawapp.com/sorteios-tiktok" />
    <xhtml:link rel="alternate" hreflang="ru" href="https://fairdrawapp.com/rozygrysh-tiktok" />
    <xhtml:link rel="alternate" hreflang="ar" href="https://fairdrawapp.com/qura-tiktok" />
    <xhtml:link rel="alternate" hreflang="x-default" href="https://fairdrawapp.com/sorteos-tiktok" />
  </url>

  <url>
    <loc>https://fairdrawapp.com/sorteios-tiktok</loc>
    <lastmod>2026-07-01</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.9</priority>
    <xhtml:link rel="alternate" hreflang="es" href="https://fairdrawapp.com/sorteos-tiktok" />
    <xhtml:link rel="alternate" hreflang="en" href="https://fairdrawapp.com/tiktok-giveaway-picker" />
    <xhtml:link rel="alternate" hreflang="pt" href="https://fairdrawapp.com/sorteios-tiktok" />
    <xhtml:link rel="alternate" hreflang="ru" href="https://fairdrawapp.com/rozygrysh-tiktok" />
    <xhtml:link rel="alternate" hreflang="ar" href="https://fairdrawapp.com/qura-tiktok" />
    <xhtml:link rel="alternate" hreflang="x-default" href="https://fairdrawapp.com/sorteos-tiktok" />
  </url>

  <url>
    <loc>https://fairdrawapp.com/rozygrysh-tiktok</loc>
    <lastmod>2026-07-01</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.9</priority>
    <xhtml:link rel="alternate" hreflang="es" href="https://fairdrawapp.com/sorteos-tiktok" />
    <xhtml:link rel="alternate" hreflang="en" href="https://fairdrawapp.com/tiktok-giveaway-picker" />
    <xhtml:link rel="alternate" hreflang="pt" href="https://fairdrawapp.com/sorteios-tiktok" />
    <xhtml:link rel="alternate" hreflang="ru" href="https://fairdrawapp.com/rozygrysh-tiktok" />
    <xhtml:link rel="alternate" hreflang="ar" href="https://fairdrawapp.com/qura-tiktok" />
    <xhtml:link rel="alternate" hreflang="x-default" href="https://fairdrawapp.com/sorteos-tiktok" />
  </url>

  <url>
    <loc>https://fairdrawapp.com/qura-tiktok</loc>
    <lastmod>2026-07-01</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.9</priority>
    <xhtml:link rel="alternate" hreflang="es" href="https://fairdrawapp.com/sorteos-tiktok" />
    <xhtml:link rel="alternate" hreflang="en" href="https://fairdrawapp.com/tiktok-giveaway-picker" />
    <xhtml:link rel="alternate" hreflang="pt" href="https://fairdrawapp.com/sorteios-tiktok" />
    <xhtml:link rel="alternate" hreflang="ru" href="https://fairdrawapp.com/rozygrysh-tiktok" />
    <xhtml:link rel="alternate" hreflang="ar" href="https://fairdrawapp.com/qura-tiktok" />
    <xhtml:link rel="alternate" hreflang="x-default" href="https://fairdrawapp.com/sorteos-tiktok" />
  </url>

  <!-- Sorteos Instagram (ES) + Comment picker Instagram (EN) + Sorteios Instagram (PT) + Rozygrysh Instagram (RU) + Qura Instagram (AR) -->
  <url>
    <loc>https://fairdrawapp.com/sorteos-instagram</loc>
    <lastmod>2026-07-01</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.9</priority>
    <xhtml:link rel="alternate" hreflang="es" href="https://fairdrawapp.com/sorteos-instagram" />
    <xhtml:link rel="alternate" hreflang="en" href="https://fairdrawapp.com/instagram-comment-picker" />
    <xhtml:link rel="alternate" hreflang="pt" href="https://fairdrawapp.com/sorteios-instagram" />
    <xhtml:link rel="alternate" hreflang="ru" href="https://fairdrawapp.com/rozygrysh-instagram" />
    <xhtml:link rel="alternate" hreflang="ar" href="https://fairdrawapp.com/qura-instagram" />
    <xhtml:link rel="alternate" hreflang="x-default" href="https://fairdrawapp.com/sorteos-instagram" />
  </url>

  <url>
    <loc>https://fairdrawapp.com/instagram-comment-picker</loc>
    <lastmod>2026-07-01</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.9</priority>
    <xhtml:link rel="alternate" hreflang="es" href="https://fairdrawapp.com/sorteos-instagram" />
    <xhtml:link rel="alternate" hreflang="en" href="https://fairdrawapp.com/instagram-comment-picker" />
    <xhtml:link rel="alternate" hreflang="pt" href="https://fairdrawapp.com/sorteios-instagram" />
    <xhtml:link rel="alternate" hreflang="ru" href="https://fairdrawapp.com/rozygrysh-instagram" />
    <xhtml:link rel="alternate" hreflang="ar" href="https://fairdrawapp.com/qura-instagram" />
    <xhtml:link rel="alternate" hreflang="x-default" href="https://fairdrawapp.com/sorteos-instagram" />
  </url>

  <url>
    <loc>https://fairdrawapp.com/sorteios-instagram</loc>
    <lastmod>2026-07-01</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.9</priority>
    <xhtml:link rel="alternate" hreflang="es" href="https://fairdrawapp.com/sorteos-instagram" />
    <xhtml:link rel="alternate" hreflang="en" href="https://fairdrawapp.com/instagram-comment-picker" />
    <xhtml:link rel="alternate" hreflang="pt" href="https://fairdrawapp.com/sorteios-instagram" />
    <xhtml:link rel="alternate" hreflang="ru" href="https://fairdrawapp.com/rozygrysh-instagram" />
    <xhtml:link rel="alternate" hreflang="ar" href="https://fairdrawapp.com/qura-instagram" />
    <xhtml:link rel="alternate" hreflang="x-default" href="https://fairdrawapp.com/sorteos-instagram" />
  </url>

  <url>
    <loc>https://fairdrawapp.com/rozygrysh-instagram</loc>
    <lastmod>2026-07-01</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.9</priority>
    <xhtml:link rel="alternate" hreflang="es" href="https://fairdrawapp.com/sorteos-instagram" />
    <xhtml:link rel="alternate" hreflang="en" href="https://fairdrawapp.com/instagram-comment-picker" />
    <xhtml:link rel="alternate" hreflang="pt" href="https://fairdrawapp.com/sorteios-instagram" />
    <xhtml:link rel="alternate" hreflang="ru" href="https://fairdrawapp.com/rozygrysh-instagram" />
    <xhtml:link rel="alternate" hreflang="ar" href="https://fairdrawapp.com/qura-instagram" />
    <xhtml:link rel="alternate" hreflang="x-default" href="https://fairdrawapp.com/sorteos-instagram" />
  </url>

  <url>
    <loc>https://fairdrawapp.com/qura-instagram</loc>
    <lastmod>2026-07-01</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.9</priority>
    <xhtml:link rel="alternate" hreflang="es" href="https://fairdrawapp.com/sorteos-instagram" />
    <xhtml:link rel="alternate" hreflang="en" href="https://fairdrawapp.com/instagram-comment-picker" />
    <xhtml:link rel="alternate" hreflang="pt" href="https://fairdrawapp.com/sorteios-instagram" />
    <xhtml:link rel="alternate" hreflang="ru" href="https://fairdrawapp.com/rozygrysh-instagram" />
    <xhtml:link rel="alternate" hreflang="ar" href="https://fairdrawapp.com/qura-instagram" />
    <xhtml:link rel="alternate" hreflang="x-default" href="https://fairdrawapp.com/sorteos-instagram" />
  </url>\n\n

    xml += `  <!-- ══ BLOG — Artículos (con hreflang dinámicos) ══ -->\n`;
    
    Object.keys(groups).forEach(groupId => {
      const group = groups[groupId];
      const originalPost = group.es || Object.values(group)[0];
      
      xml += `  <!-- Grupo de Traducción: "${originalPost.title}" -->\n`;
      
      Object.keys(group).forEach(lang => {
        const post = group[lang];
        const langSuffix = lang === 'es' ? '' : lang + '/';
        
        xml += `  <url>
    <loc>https://fairdrawapp.com/${langSuffix}blog/${post.slug}</loc>
    <lastmod>2026-06-11</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.7</priority>\n`;

        Object.keys(group).forEach(altLang => {
          const altPost = group[altLang];
          const altLangSuffix = altLang === 'es' ? '' : altLang + '/';
          xml += `    <xhtml:link rel="alternate" hreflang="${altLang}" href="https://fairdrawapp.com/${altLangSuffix}blog/${altPost.slug}" />\n`;
        });
        
        if (group.es) {
          xml += `    <xhtml:link rel="alternate" hreflang="x-default" href="https://fairdrawapp.com/blog/${group.es.slug}" />\n`;
        }
        
        xml += `  </url>\n`;
      });
      xml += `\n`;
    });

    xml += `</urlset>\n`;

    res.set('Content-Type', 'application/xml');
    res.set('Cache-Control', 'public, max-age=600, s-maxage=600');
    res.status(200).send(xml);
  } catch (err) {
    console.error('[renderSitemap] Error:', err.message || err);
    res.status(500).send('Error generating sitemap');
  }
};

const gdprAutoPurge = async (event) => {
  const oneYearAgo = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000);
  const cutoffTimestamp = admin.firestore.Timestamp.fromDate(oneYearAgo);
  
  try {
    const snap = await db.collection('sorteos')
      .where('completedAt', '<=', cutoffTimestamp)
      .limit(100)
      .get();
      
    console.log(`[gdprAutoPurge] Found ${snap.docs.length} drawings older than 1 year. Starting purge...`);
    if (snap.empty) return;
    
    const bucketName = 'fairdrawapp.firebasestorage.app';
    const bucket = admin.storage().bucket(bucketName);
    const batch = db.batch();
    
    for (const doc of snap.docs) {
      const runId = doc.id;
      batch.delete(db.collection('public_certs').doc(runId));
      batch.delete(doc.ref);
      
      try {
        await bucket.deleteFiles({ prefix: `flyers/flyer_${runId}` });
        await bucket.deleteFiles({ prefix: `avatars/${runId}` });
      } catch (storageErr) {
        console.warn(`[gdprAutoPurge] Safe-ignore Storage cleanup error for runId=${runId}:`, storageErr.message);
      }
    }
    
    await batch.commit();
    console.log('[gdprAutoPurge] GDPR auto-purge completed successfully.');
  } catch (err) {
    console.error('[gdprAutoPurge] Error during GDPR auto purge:', err.message);
  }
};

const sitemap = async (req, res) => {
  res.removeHeader('X-Powered-By');
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=14400');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  try {
    const blogSnap = await db.collection('blog')
      .where('status', '==', 'published')
      .orderBy('createdAt', 'desc')
      .get();

    let xml = `<?xml version="1.0" encoding="UTF-8"?>\n`;
    xml += `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n`;

    xml += `  <url>\n`;
    xml += `    <loc>https://fairdrawapp.com/</loc>\n`;
    xml += `    <lastmod>2026-06-08</lastmod>\n`;
    xml += `    <changefreq>weekly</changefreq>\n`;
    xml += `    <priority>1.0</priority>\n`;
    xml += `    <xhtml:link rel="alternate" hreflang="es" href="https://fairdrawapp.com/"/>\n`;
    xml += `    <xhtml:link rel="alternate" hreflang="en" href="https://fairdrawapp.com/en"/>\n`;
    xml += `    <xhtml:link rel="alternate" hreflang="pt" href="https://fairdrawapp.com/pt"/>\n`;
    xml += `    <xhtml:link rel="alternate" hreflang="ru" href="https://fairdrawapp.com/ru"/>\n`;
    xml += `    <xhtml:link rel="alternate" hreflang="ar" href="https://fairdrawapp.com/ar"/>\n`;
    xml += `    <xhtml:link rel="alternate" hreflang="x-default" href="https://fairdrawapp.com/"/>\n`;
    xml += `  </url>\n`;



    xml += `  <url>
    <loc>https://fairdrawapp.com/blog/</loc>
    <lastmod>2026-06-08</lastmod>
    <changefreq>daily</changefreq>
    <priority>0.9</priority>
    <xhtml:link rel="alternate" hreflang="es" href="https://fairdrawapp.com/blog/"/>
    <xhtml:link rel="alternate" hreflang="en" href="https://fairdrawapp.com/en/blog/"/>
    <xhtml:link rel="alternate" hreflang="pt" href="https://fairdrawapp.com/pt/blog/"/>
    <xhtml:link rel="alternate" hreflang="ru" href="https://fairdrawapp.com/ru/blog/"/>
    <xhtml:link rel="alternate" hreflang="ar" href="https://fairdrawapp.com/ar/blog/"/>
    <xhtml:link rel="alternate" hreflang="x-default" href="https://fairdrawapp.com/blog/"/>
  </url>\n`;

    blogSnap.forEach((doc) => {
      const post = doc.data();
      if (post.slug) {
        const date = post.updatedAt 
          ? (post.updatedAt.toDate ? post.updatedAt.toDate().toISOString().split('T')[0] : new Date(post.updatedAt).toISOString().split('T')[0])
          : (post.createdAt ? (post.createdAt.toDate ? post.createdAt.toDate().toISOString().split('T')[0] : new Date(post.createdAt).toISOString().split('T')[0]) : new Date().toISOString().split('T')[0]);
        
        xml += `  <url>\n`;
        xml += `    <loc>https://fairdrawapp.com/blog/${escapeXml(post.slug)}</loc>\n`;
        xml += `    <lastmod>${date}</lastmod>\n`;
        xml += `    <changefreq>monthly</changefreq>\n`;
        xml += `    <priority>0.8</priority>\n`;
        xml += `  </url>\n`;
      }
    });

    xml += `</urlset>\n`;
    return res.status(200).send(xml);
  } catch (err) {
    console.error('[sitemap] Error generating sitemap:', err.message);
    let fallbackXml = `<?xml version="1.0" encoding="UTF-8"?>\n`;
    fallbackXml += `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`;
    fallbackXml += `  <url><loc>https://fairdrawapp.com/</loc><lastmod>2026-06-08</lastmod><changefreq>weekly</changefreq><priority>1.0</priority></url>\n`;
    fallbackXml += `  <url><loc>https://fairdrawapp.com/blog/</loc><lastmod>2026-06-08</lastmod><changefreq>daily</changefreq><priority>0.9</priority></url>\n`;
    fallbackXml += `</urlset>\n`;
    return res.status(200).send(fallbackXml);
  }
};

const renderLandingPage = async (req, res) => {
  if (req.rawBody && req.rawBody.length > 10 * 1024 * 1024) {
    return res.status(413).send('<h1>Payload Too Large</h1>');
  }
  if (req.headers['x-forwarded-proto'] === 'http') {
    return res.redirect(301, 'https://' + req.hostname + req.originalUrl);
  }
  try {
    const clientIp = getTrustedClientIp(req);
    const renderLandingPageLimited = await isRateLimited(clientIp || 'unknown_ip', 'render_landing_ip_limit', 30, 60000);
    if (renderLandingPageLimited) {
      return res.status(429).send('<h1>Demasiadas solicitudes. Límite excedido (máximo 30 por minuto).</h1>');
    }

    const parsedUrl = url.parse(req.originalUrl || '', true);
    const pathName = parsedUrl.pathname || '';
    const path = pathName || req.path || '';
    
    console.log('[renderLandingPage] pathName:', pathName, 'req.path:', req.path, 'req.originalUrl:', req.originalUrl, 'query:', req.query);

    const match = path.match(/^\/(es|en|pt|ru|ar)(?:\/|$)/i);
    let lang = 'es';
    if (match) {
      lang = match[1].toLowerCase();
    } else if (req.query.lang && ['es', 'en', 'pt', 'ru', 'ar'].includes(req.query.lang.toLowerCase())) {
      lang = req.query.lang.toLowerCase();
    } else if (parsedUrl.query && parsedUrl.query.lang && ['es', 'en', 'pt', 'ru', 'ar'].includes(parsedUrl.query.lang.toLowerCase())) {
      lang = parsedUrl.query.lang.toLowerCase();
    }

    let templateHtml = '';
    try {
      templateHtml = await getTemplateHtml();
    } catch (err) {
      console.error('[renderLandingPage] getTemplateHtml error:', err.message);
      return res.status(500).send('HTML template not found');
    }

    const isPricing = path.includes('/pricing');
    const isFaqs = path.includes('/faqs');

    const homeTitles = {
      es: 'FairDraw – Sorteo de comentarios Instagram y TikTok con IA | Comment Picker',
      en: 'FairDraw – Instagram & TikTok AI Comment Picker | Giveaway Winner Picker',
      pt: 'FairDraw – Sorteio de comentários Instagram e TikTok com IA | Sorteador',
      ru: 'FairDraw – Розыгрыш в Инстаграм и ТикТок с ИИ | Выбор Победителя',
      ar: 'FairDraw – سحب تعليقات إنستغرام وتيك توك بالذكاء الاصطناعي | أداة اختيار الفائز'
    };

    const homeDescriptions = {
      es: 'FairDraw: la herramienta profesional para hacer sorteos justos en Instagram y TikTok. Extrae hasta 50,000 comentarios y elige al ganador con Inteligencia Artificial. Instagram comment picker with AI.',
      en: 'FairDraw: the professional tool for fair Instagram and TikTok giveaways. Extract up to 50,000 comments and pick the winner with Artificial Intelligence. Instagram comment picker with AI.',
      pt: 'FairDraw: a ferramenta profissional para fazer sorteios justos no Instagram e TikTok. Extraia até 50.000 comentários e escolha o vencedor com Inteligência Artificial. Instagram comment picker com IA.',
      ru: 'FairDraw: профессиональный инструмент для честных розыгрышей в Instagram и TikTok. Извлекайте до 50 000 комментариев и выбирайте победителя с помощью Искусственного Интеллекта. Instagram comment picker с ИИ.',
      ar: 'FairDraw: أداة احترافية لإجراء سحوبات عادلة على إنستغرام وتيك توك. استخرج ما يصل إلى 50,000 تعليق واختر الفائز باستخدام الذكاء الاصطناعي.'
    };

    const pricingTitles = {
      es: 'Precios de FairDraw – Planes para Sorteos en Instagram y TikTok',
      en: 'FairDraw Pricing – Plans for Instagram & TikTok Giveaways',
      pt: 'Preços do FairDraw – Planos para Sorteios no Instagram e TikTok',
      ru: 'Цены FairDraw – Планы для розыгрышей в Instagram и TikTok',
      ar: 'أسعار FairDraw – خطط مسابقات إنستغرام وتيك توك'
    };

    const pricingDescriptions = {
      es: 'Conoce los precios y planes de FairDraw. Sistema de créditos sin expiración y suscripciones mensuales para sorteos de hasta 50,000 comentarios con IA.',
      en: 'Check out FairDraw pricing and plans. Non-expiring credit system and monthly subscriptions for giveaways up to 50,000 comments with AI.',
      pt: 'Conheça os preços e planos do FairDraw. Sistema de créditos sem expiração e assinaturas mensais para sorteios de até 50.000 comentários com IA.',
      ru: 'Ознакомьтесь с ценами и планами FairDraw. Кредиты без срока действия и ежемесячные подписки для розыгрышей до 50 000 комментариев с ИИ.',
      ar: 'تعرف على أسعار وخطط FairDraw. نظام أرصدة لا تنتهي صلاحيتها واشتراكات شهرية للسحوبات حتى 50,000 تعليق.'
    };

    const faqsTitles = {
      es: 'Preguntas Frecuentes – Cómo hacer sorteos con IA | FairDraw',
      en: 'Frequently Asked Questions – How to run AI giveaways | FairDraw',
      pt: 'Perguntas Frequentes – Como fazer sorteios com IA | FairDraw',
      ru: 'Часто задаваемые вопросы – Как проводить розыгрыши с ИИ | FairDraw',
      ar: 'الأسئلة الشائعة – كيف تقوم بإجراء مسابقات الذكاء الاصطناعي | FairDraw'
    };

    const faqsDescriptions = {
      es: 'Resuelve tus dudas sobre cómo funciona FairDraw. Aprende a extraer comentarios de Instagram y TikTok, y cómo la Inteligencia Artificial elige al ganador de forma transparente.',
      en: 'Find answers to your questions about how FairDraw works. Learn how to extract comments from Instagram and TikTok, and how AI picks the winner transparently.',
      pt: 'Tire suas dúvidas sobre como o FairDraw funciona. Aprenda a extrair comentários do Instagram e TikTok, e como a IA escolhe o vencedor.',
      ru: 'Найдите ответы на вопросы о работе FairDraw. Узнайте, как извлекать комментарии и как ИИ прозрачно выбирает победителя.',
      ar: 'ابحث عن إجابات لأسئلتك حول كيفية عمل FairDraw وكيفية استخراج التعليقات.'
    };

    let title = homeTitles[lang] || homeTitles.es;
    let description = homeDescriptions[lang] || homeDescriptions.es;
    let pathSuffix = '';

    if (isPricing) {
      title = pricingTitles[lang] || pricingTitles.es;
      description = pricingDescriptions[lang] || pricingDescriptions.es;
      pathSuffix = '/pricing';
    } else if (isFaqs) {
      title = faqsTitles[lang] || faqsTitles.es;
      description = faqsDescriptions[lang] || faqsDescriptions.es;
      pathSuffix = '/faqs';
    }

    const langPrefix = lang === 'es' ? '' : `/${lang}`;
    const canonicalUrl = `https://fairdrawapp.com${langPrefix}${pathSuffix}`;

    let html = templateHtml;

    html = html.replace('<html lang="es"', `<html lang="${lang}"`);
    html = html.replace(/<link rel="canonical" href="[^"]*"\s*\/?>/g, `<link rel="canonical" href="${canonicalUrl}" />`);
    html = html.replace(/<link rel="alternate" hreflang="es" href="[^"]*"\s*\/?>/g, `<link rel="alternate" hreflang="es" href="https://fairdrawapp.com${pathSuffix}" />`);
    html = html.replace(/<link rel="alternate" hreflang="en" href="[^"]*"\s*\/?>/g, `<link rel="alternate" hreflang="en" href="https://fairdrawapp.com/en${pathSuffix}" />`);
    html = html.replace(/<link rel="alternate" hreflang="pt" href="[^"]*"\s*\/?>/g, `<link rel="alternate" hreflang="pt" href="https://fairdrawapp.com/pt${pathSuffix}" />`);
    html = html.replace(/<link rel="alternate" hreflang="ru" href="[^"]*"\s*\/?>/g, `<link rel="alternate" hreflang="ru" href="https://fairdrawapp.com/ru${pathSuffix}" />`);
    html = html.replace(/<link rel="alternate" hreflang="ar" href="[^"]*"\s*\/?>/g, `<link rel="alternate" hreflang="ar" href="https://fairdrawapp.com/ar${pathSuffix}" />`);
    html = html.replace(/<link rel="alternate" hreflang="x-default" href="[^"]*"\s*\/?>/g, `<link rel="alternate" hreflang="x-default" href="https://fairdrawapp.com${pathSuffix}" />`);
    html = html.replace(/<title>[^<]*<\/title>/g, `<title>${escapeXml(title)}</title>`);
    html = html.replace(/<meta name="description" content="[^"]*"\s*\/?>/g, `<meta name="description" content="${escapeXml(description)}" />`);
    html = html.replace(/<meta property="og:title" content="[^"]*"\s*\/?>/g, `<meta property="og:title" content="${escapeXml(title)}" />`);
    html = html.replace(/<meta property="og:description" content="[^"]*"\s*\/?>/g, `<meta property="og:description" content="${escapeXml(description)}" />`);
    html = html.replace(/<meta property="og:url" content="[^"]*"\s*\/?>/g, `<meta property="og:url" content="${canonicalUrl}" />`);
    html = html.replace(/<meta name="twitter:title" content="[^"]*"\s*\/?>/g, `<meta name="twitter:title" content="${escapeXml(title)}" />`);
    html = html.replace(/<meta name="twitter:description" content="[^"]*"\s*\/?>/g, `<meta name="twitter:description" content="${escapeXml(description)}" />`);

    res.set('Content-Security-Policy', "default-src 'self' https://apis.google.com https://www.google.com https://www.gstatic.com https://fairdrawapp.firebaseapp.com https://fairdraw-admin.firebaseapp.com https://fairdrawapp.web.app; script-src 'self' 'sha256-0VPN7V9TZVaKY49XDDr+Wml4ms7nj3npdRbTlkfbYLo=' 'unsafe-inline' https://apis.google.com https://www.google.com https://www.gstatic.com https://fairdrawapp.firebaseapp.com https://fairdraw-admin.firebaseapp.com https://fairdrawapp.web.app https://fairdrawapp.com https://www.googletagmanager.com https://www.google-analytics.com https://googleads.g.doubleclick.net https://www.googleadservices.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https://fairdrawapp.com https://api.qrserver.com https://flagcdn.com https://*.firebasestorage.googleapis.com https://firebasestorage.googleapis.com https://*.googleusercontent.com https://*.fbcdn.net https://*.instagram.com https://*.cdninstagram.com https://*.tiktok.com https://*.tiktokcdn.com https://*.byteoversea.com https://*.ibyteimg.com https://*.cloudfunctions.net https://*.run.app https://www.googletagmanager.com https://www.google-analytics.com https://*.doubleclick.net https://googleads.g.doubleclick.net; connect-src 'self' https://apis.google.com https://www.google.com https://*.googleapis.com https://fairdrawapp.firebaseapp.com https://fairdraw-admin.firebaseapp.com https://fairdrawapp.web.app https://*.firebaseio.com wss://*.firebaseio.com https://api.revenuecat.com https://api.nowpayments.io https://*.cloudfunctions.net https://*.run.app https://fonts.googleapis.com https://fonts.gstatic.com https://flagcdn.com https://*.firebasestorage.googleapis.com https://firebasestorage.googleapis.com https://*.googleusercontent.com https://*.fbcdn.net https://*.instagram.com https://*.cdninstagram.com https://*.tiktok.com https://*.tiktokcdn.com https://*.byteoversea.com https://*.ibyteimg.com https://www.googletagmanager.com https://www.google-analytics.com https://*.google-analytics.com https://ad.doubleclick.net https://googleads.g.doubleclick.net https://www.googleadservices.com; frame-src 'self' https://www.google.com https://fairdrawapp.firebaseapp.com https://fairdraw-admin.firebaseapp.com https://www.googletagmanager.com; frame-ancestors 'none'; object-src 'none';");
    // Inyectar HTML estático pre-renderizado para crawlers de SEO y buscadores
    const preRenderedHtml = getPreRenderedHtml(lang);
    html = html.replace(/<div id="root">[\s\S]*?<\/div>\s*<script type="module"/i, `<div id="root">${preRenderedHtml}</div>\n    <script type="module"`);

    res.set('X-Frame-Options', 'DENY');
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'no-referrer');
    res.set('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
    res.set('Cache-Control', 'public, max-age=600, s-maxage=600');
    return res.status(200).send(html);
  } catch (err) {
    console.error('[renderLandingPage] Error:', err.message || err);
    return res.status(500).send('<h1>Error interno cargando la página principal</h1>');
  }
};

function getPreRenderedHtml(lang) {
  const data = {
    es: {
      h1: 'Elegí el ganador de tu sorteo en Instagram y TikTok con IA',
      p1: 'FairDraw es la herramienta definitiva de sorteos y comment picker. Extrae de forma transparente hasta 50,000 comentarios de publicaciones de Instagram y TikTok de forma segura y sin contraseñas, y selecciona ganadores usando Inteligencia Artificial.',
      features_title: 'Características Principales',
      f1: 'Extracción de comentarios segura sin credenciales ni contraseñas',
      f2: 'Filtrado inteligente avanzado de menciones (@), palabras clave y comentarios únicos',
      f3: 'Elegir ganadores de forma aleatoria (Comment Picker tradicional)',
      f4: 'Selección inteligente de ganadores basada en el contenido utilizando Inteligencia Artificial (Gemini AI)',
      f5: 'Certificado de sorteo oficial y verificable públicamente en tiempo real',
      how_it_works_title: '¿Cómo funciona?',
      step1: '1. Copia la URL de tu publicación de Instagram o TikTok.',
      step2: '2. Pega la URL en FairDraw y sincroniza los comentarios.',
      step3: '3. Elige al ganador de forma aleatoria o introduce tu criterio para la Inteligencia Artificial.',
      step4: '4. Genera y comparte el certificado del sorteo con tu audiencia.',
      faq_title: 'Preguntas Frecuentes',
      q1: '¿Es seguro utilizar FairDraw?',
      a1: 'Sí, es 100% seguro. Solo accedemos a publicaciones y comentarios públicos por URL. Jamás te pediremos contraseñas o datos de inicio de sesión de tus cuentas de Instagram o TikTok.',
      q2: '¿Cómo funciona el sorteo con Inteligencia Artificial?',
      a2: 'La Inteligencia Artificial (Gemini de Google) analiza el contenido semántico de todos los comentarios sincronizados. Puedes pedirle que seleccione el comentario más original, gracioso o el que mejor responda a una pregunta del post.',
      pricing_title: 'Tiers de Suscripción y Paquetes de Créditos',
      p_sub1: 'Plan Basic (Rookie) — 2 💎 al mes. Ideal para pequeños creadores de contenido.',
      p_sub2: 'Plan Influencer (Player) — 6 💎 al mes. Para sorteos recurrentes hasta 2,000 comentarios.',
      p_sub3: 'Plan Viral (Pro) — 15 💎 al mes. Incluye soporte rápido y hasta 5,000 comentarios.',
      p_sub4: 'Plan Elite (Star) — 40 💎 al mes. Para sorteos grandes hasta 15,000 comentarios.',
      p_sub5: 'Plan Legend — 100 💎 al mes. Soporte VIP y hasta 50,000 comentarios.',
      footer_brand: 'FairDraw (también buscado como Fair Draw o Fair Draw App) es la herramienta de comment picker definitiva para hacer sorteos justos en Instagram y TikTok.',
    },
    en: {
      h1: 'Pick your Instagram & TikTok giveaway winner with AI',
      p1: 'FairDraw is the ultimate giveaway and comment picker tool. Transparently extract up to 50,000 comments from Instagram and TikTok posts securely without passwords, and select winners using Artificial Intelligence.',
      features_title: 'Core Features',
      f1: 'Secure comment extraction without credentials or login details',
      f2: 'Advanced smart filtering for @mentions, keywords, and unique comments',
      f3: 'Select winners randomly (traditional Comment Picker)',
      f4: 'Smart content-based winner selection using Artificial Intelligence (Gemini AI)',
      f5: 'Official giveaway certificate publicly verifiable in real time',
      how_it_works_title: 'How does it work?',
      step1: '1. Copy the URL of your Instagram or TikTok post.',
      step2: '2. Paste the URL into FairDraw and sync comments.',
      step3: '3. Pick a winner randomly or input your criteria for the AI.',
      step4: '4. Generate and share the official draw certificate with your audience.',
      faq_title: 'Frequently Asked Questions',
      q1: 'Is it safe to use FairDraw?',
      a1: 'Yes, it is 100% safe. We only access public posts and comments via URL. We will never ask for passwords or login details for your Instagram or TikTok accounts.',
      q2: 'How does the AI-powered draw work?',
      a2: 'The AI (Google Gemini) analyzes the semantic content of all synced comments. You can ask it to select the most original, funny, or the comment that best answers a question in the post.',
      pricing_title: 'Subscription Tiers and Credit Packages',
      p_sub1: 'Basic Plan (Rookie) — 2 💎/month. Ideal for small content creators.',
      p_sub2: 'Influencer Plan (Player) — 6 💎/month. For recurring draws up to 2,000 comments.',
      p_sub3: 'Viral Plan (Pro) — 15 💎/month. Includes fast support and up to 5,000 comments.',
      p_sub4: 'Elite Plan (Star) — 40 💎/month. For large draws up to 15,000 comments.',
      p_sub5: 'Legend Plan — 100 💎/month. VIP support and up to 50,000 comments.',
      footer_brand: 'FairDraw (also searched as Fair Draw or Fair Draw App) is the ultimate comment picker and giveaway tool for Instagram and TikTok.',
    },
    pt: {
      h1: 'Escolha o vencedor do seu sorteio no Instagram e TikTok com IA',
      p1: 'FairDraw é a ferramenta definitiva para sorteios e comment picker. Extraia de forma transparente até 50.000 comentários de postagens do Instagram e TikTok de forma segura e sem senhas, e selecione os vencedores usando Inteligência Artificial.',
      features_title: 'Recursos Principais',
      f1: 'Extração segura de comentários sem credenciais ou senhas',
      f2: 'Filtragem inteligente avançada de menções (@), palavras-chave e comentários únicos',
      f3: 'Escolha os vencedores de forma aleatória (Comment Picker tradicional)',
      f4: 'Seleção inteligente de vencedores baseada em conteúdo usando Inteligência Artificial (Gemini AI)',
      f5: 'Certificado de sorteio oficial e verificável publicamente em tempo real',
      how_it_works_title: 'Como funciona?',
      step1: '1. Copie o URL da sua postagem do Instagram ou TikTok.',
      step2: '2. Cole o URL no FairDraw e sincronize os comentários.',
      step3: '3. Escolha o vencedor aleatoriamente ou insira seus critérios para a Inteligência Artificial.',
      step4: '4. Gere e compartilhe o certificado de sorteio oficial com seu público.',
      faq_title: 'Perguntas Frequentes',
      q1: 'É seguro usar o FairDraw?',
      a1: 'Sim, é 100% seguro. Só acessamos postagens e comentários públicos via URL. Nunca pediremos senhas ou dados de login das suas contas do Instagram ou TikTok.',
      q2: 'Como funciona o sorteio com Inteligência Artificial?',
      a2: 'A Inteligência Artificial (Gemini do Google) analisa o conteúdo semântico de todos os comentários sincronizados. Você pode pedir que ela selecione o comentário mais original, engraçado ou o que melhor responda a uma pergunta do post.',
      pricing_title: 'Tiers de Assinatura e Pacotes de Créditos',
      p_sub1: 'Plano Básico (Rookie) — 2 💎 por mês. Ideal para pequenos criadores de conteúdo.',
      p_sub2: 'Plano Influenciador (Player) — 6 💎 por mês. Para sorteios recorrentes até 2.000 comentários.',
      p_sub3: 'Plano Viral (Pro) — 15 💎 por mês. Inclui suporte rápido e até 5.000 comentários.',
      p_sub4: 'Plano Elite (Star) — 40 💎 por mês. Para sorteios grandes até 15.000 comentários.',
      p_sub5: 'Plano Lenda — 100 💎 por mês. Suporte VIP e até 50.000 comentários.',
      footer_brand: 'FairDraw (também buscado como Fair Draw ou Fair Draw App) é a ferramenta de comment picker definitiva para sorteios no Instagram e TikTok.',
    },
    ru: {
      h1: 'Выберите победителя вашего розыгрыша в Instagram и TikTok с помощью ИИ',
      p1: 'FairDraw — это совершенный инструмент для розыгрышей в социальных сетях. Прозрачно собирайте до 50 000 комментариев из постов Instagram и TikTok безопасно и без ввода паролей, и определяйте победителей с помощью искусственного интеллекта.',
      features_title: 'Основные возможности',
      f1: 'Безопасный сбор комментариев без ввода паролей и личных данных',
      f2: 'Расширенная умная фильтрация упоминаний (@), ключевых слов и уникальных комментариев',
      f3: 'Выбор победителей случайным образом (традиционный рандомайзер)',
      f4: 'Умный выбор победителя на основе анализа текста с помощью искусственного интеллекта (Gemini AI)',
      f5: 'Официальный сертификат розыгрыша, проверяемый в режиме реального времени',
      how_it_works_title: 'Как это работает?',
      step1: '1. Скопируйте ссылку на ваш пост в Instagram или TikTok.',
      step2: '2. Вставьте ссылку в FairDraw и синхронизируйте комментарии.',
      step3: '3. Выберите победителя случайным образом или задайте критерии для ИИ.',
      step4: '4. Создайте официальный сертификат и поделитесь результатом с аудиторией.',
      faq_title: 'Часто задаваемые вопросы',
      q1: 'Безопасно ли использовать FairDraw?',
      a1: 'Да, это на 100% безопасно. Мы запрашиваем только публичные данные через URL. Мы никогда не попросим пароли от ваших аккаунтов Instagram или TikTok.',
      q2: 'Как работает выбор победителя искусственным интеллектом?',
      a2: 'ИИ (Gemini от Google) анализирует текстовое содержание всех загруженных комментариев. Вы можете дать задание выбрать самый оригинальный, смешной или точный ответ на ваш вопрос.',
      pricing_title: 'Тарифные планы и пакеты кредитов',
      p_sub1: 'Базовый тариф (Rookie) — 2 💎 в месяц. Подходит для начинающих блогеров.',
      p_sub2: 'Тариф Influencer (Player) — 6 💎 в месяц. Для регулярных розыгрышей до 2 000 комментариев.',
      p_sub3: 'Тариф Viral (Pro) — 15 💎 в месяц. Быстрая поддержка и розыгрыши до 5 000 комментариев.',
      p_sub4: 'Тариф Elite (Star) — 40 💎 в месяц. Для больших розыгрышей до 15 000 комментариев.',
      p_sub5: 'Тариф Legend — 100 💎 в месяц. VIP поддержка и лимит до 50 000 комментариев.',
      footer_brand: 'FairDraw (также ищут как Fair Draw или Fair Draw App) — это лучший выбор победителя и рандомайзер для Инстаграм и ТикТок.',
    },
    ar: {
      h1: 'اختر الفائز في سحبك على إنستغرام وتيك توك بالذكاء الاصطناعي',
      p1: 'FairDraw هو الأداة النهائية لإجراء السحوبات واختيار الفائزين من التعليقات. استخرج تعليقات تصل إلى 50,000 تعليق من منشورات إنستغرام وتيك توك بكل أمان وشفافية ودون الحاجة لكلمات مرور، وحدد الفائزين باستخدام الذكاء الاصطناعي.',
      features_title: 'الميزات الرئيسية',
      f1: 'استخراج تعليقات آمن دون الحاجة لكلمات مرور أو تسجيل دخول',
      f2: 'تصفية ذكية متقدمة للمنشن (@)، الكلمات المفتاحية، والتعليقات الفريدة',
      f3: 'اختيار الفائز عشوائياً (منتقي التعليقات التقليدي)',
      f4: 'اختيار ذكي للفائز بناءً على جودة التعليق باستخدام الذكاء الاصطناعي (Gemini AI)',
      f5: 'شهادة سحب رسمية قابلة للتحقق والنشاط في الوقت الفعلي',
      how_it_works_title: 'كيف يعمل؟',
      step1: '1. انسخ رابط منشورك على إنستغرام أو تيك توك.',
      step2: '2. الصق الرابط في FairDraw وقم بمزامنة التعليقات.',
      step3: '3. اختر الفائز عشوائياً أو حدد معايير الذكاء الاصطناعي.',
      step4: '4. أنشئ وشارك شهادة السحب الرسمية مع جمهورك.',
      faq_title: 'الأسئلة الشائعة',
      q1: 'هل استخدام FairDraw آمن؟',
      a1: 'نعم، آمن بنسبة 100%. نحن نصل فقط إلى المنشورات والتعليقات العامة من خلال الرابط. لن نطلب منك أبداً كلمات مرور أو بيانات حسابك.',
      q2: 'كيف يعمل السحب بالذكاء الاصطناعي؟',
      a2: 'يقوم الذكاء الاصطناعي (Gemini من Google) بتحليل محتوى جميع التعليقات بشكل ذكي. يمكنك أن تطلب منه اختيار التعليق الأكثر تميزاً، أو الأطرف، أو الأكثر إجابة على سؤال المنشور.',
      pricing_title: 'خطط الاشتراك وباقات الرصيد',
      p_sub1: 'الخطة الأساسية (Rookie) — 2 💎 شهرياً. مثالية لصناع المحتوى الصغار.',
      p_sub2: 'خطة المؤثرين (Player) — 6 💎 شهرياً. للسحوبات المتكررة حتى 2,000 تعليق.',
      p_sub3: 'الخطة الفيروسية (Pro) — 15 💎 شهرياً. تشمل الدعم السريع وحتى 5,000 تعليق.',
      p_sub4: 'خطة النخبة (Star) — 40 💎 شهرياً. للسحوبات الكبيرة حتى 15,000 تعليق.',
      p_sub5: 'الخطة الأسطورية (Legend) — 100 💎 شهرياً. دعم VIP وحتى 50,000 تعليق.',
      footer_brand: 'FairDraw (المعروف أيضاً باسم Fair Draw أو Fair Draw App) هو أداة سحب التعليقات واختيار الفائزين المثالية لإنستغرام وتيك توك.',
    }
  };

  const t = data[lang] || data.es;

  return `
    <header style="padding: 20px; text-align: center; border-bottom: 1px solid rgba(255,255,255,0.05); background: #000;">
      <div style="font-size: 24px; font-weight: 900; color: #22c55e;">♣ FairDraw</div>
    </header>
    <main style="max-width: 800px; margin: 40px auto; padding: 20px; font-family: system-ui, sans-serif; line-height: 1.6; color: #e6edf3;">
      <section style="text-align: center; margin-bottom: 50px;">
        <h1 style="font-size: 2.8rem; font-weight: 900; color: #fff; letter-spacing: -0.03em; margin-bottom: 20px; line-height: 1.2;">${t.h1}</h1>
        <p style="font-size: 1.2rem; color: #8b949e; max-width: 650px; margin: 0 auto;">${t.p1}</p>
      </section>

      <section style="margin-bottom: 40px; background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.05); padding: 30px; border-radius: 16px;">
        <h2 style="font-size: 1.8rem; font-weight: 800; color: #fff; margin-bottom: 20px;">${t.features_title}</h2>
        <ul style="list-style: none; padding: 0; margin: 0; display: grid; gap: 15px;">
          <li style="display: flex; gap: 10px; align-items: flex-start;"><span style="color: #22c55e;">✔</span> <strong>${t.f1}</strong></li>
          <li style="display: flex; gap: 10px; align-items: flex-start;"><span style="color: #22c55e;">✔</span> <strong>${t.f2}</strong></li>
          <li style="display: flex; gap: 10px; align-items: flex-start;"><span style="color: #22c55e;">✔</span> <strong>${t.f3}</strong></li>
          <li style="display: flex; gap: 10px; align-items: flex-start;"><span style="color: #22c55e;">✔</span> <strong>${t.f4}</strong></li>
          <li style="display: flex; gap: 10px; align-items: flex-start;"><span style="color: #22c55e;">✔</span> <strong>${t.f5}</strong></li>
        </ul>
      </section>

      <section style="margin-bottom: 40px;">
        <h2 style="font-size: 1.8rem; font-weight: 800; color: #fff; margin-bottom: 20px;">${t.how_it_works_title}</h2>
        <div style="display: grid; gap: 12px;">
          <p><strong>${t.step1}</strong></p>
          <p><strong>${t.step2}</strong></p>
          <p><strong>${t.step3}</strong></p>
          <p><strong>${t.step4}</strong></p>
        </div>
      </section>

      <section style="margin-bottom: 40px; background: rgba(34,197,94,0.03); border: 1px solid rgba(34,197,94,0.1); padding: 30px; border-radius: 16px;">
        <h2 style="font-size: 1.8rem; font-weight: 800; color: #22c55e; margin-bottom: 20px;">${t.pricing_title}</h2>
        <div style="display: grid; gap: 15px;">
          <p>💎 <strong>${t.p_sub1}</strong></p>
          <p>💎 <strong>${t.p_sub2}</strong></p>
          <p>💎 <strong>${t.p_sub3}</strong></p>
          <p>💎 <strong>${t.p_sub4}</strong></p>
          <p>💎 <strong>${t.p_sub5}</strong></p>
        </div>
      </section>

      <section style="margin-bottom: 40px;">
        <h2 style="font-size: 1.8rem; font-weight: 800; color: #fff; margin-bottom: 25px;">${t.faq_title}</h2>
        <div style="display: grid; gap: 20px;">
          <div>
            <h3 style="font-size: 1.2rem; color: #fff; margin-bottom: 8px;">❓ ${t.q1}</h3>
            <p style="color: #8b949e; margin: 0;">${t.a1}</p>
          </div>
          <div>
            <h3 style="font-size: 1.2rem; color: #fff; margin-bottom: 8px;">❓ ${t.q2}</h3>
            <p style="color: #8b949e; margin: 0;">${t.a2}</p>
          </div>
        </div>
      </section>
    </main>
    <footer style="padding: 40px 20px; text-align: center; font-size: 12px; color: #8b949e; border-top: 1px solid rgba(255,255,255,0.05); background: #000;">
      <p style="margin-bottom: 10px; max-width: 600px; margin-left: auto; margin-right: auto; line-height: 1.5;">${t.footer_brand}</p>
      <p>&copy; 2026 FairDraw. All rights reserved.</p>
    </footer>
  `;
}

function convertMarkdownToHtml(markdown) {
  let escaped = escapeXml(markdown);
  // Replace headers
  escaped = escaped.replace(/^### (.*?)$/gm, '<h3>$1</h3>');
  escaped = escaped.replace(/^## (.*?)$/gm, '<h2>$1</h2>');
  escaped = escaped.replace(/^# (.*?)$/gm, '<h1>$1</h1>');
  
  // Replace bold
  escaped = escaped.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
  // Replace italics
  escaped = escaped.replace(/\*(.*?)\*/g, '<em>$1</em>');
  
  // Replace links: [text](url) -> <a href="url">text</a>
  escaped = escaped.replace(/\[(.*?)\]\((.*?)\)/g, (match, text, href) => {
    if (href.startsWith('http://') || href.startsWith('https://') || href.startsWith('/') || href.startsWith('?')) {
      return `<a href="${href}" style="color: #22c55e; text-decoration: underline;">${text}</a>`;
    }
    return text;
  });

  // Paragraph and lists parser
  const lines = escaped.split('\n');
  let inList = false;
  let parsedLines = [];

  for (let line of lines) {
    let trimmed = line.trim();
    if (trimmed.startsWith('- ')) {
      if (!inList) {
        inList = true;
        parsedLines.push('<ul style="margin: 15px 0; padding-left: 20px;">');
      }
      parsedLines.push(`<li style="margin-bottom: 8px;">${trimmed.substring(2)}</li>`);
    } else {
      if (inList) {
        inList = false;
        parsedLines.push('</ul>');
      }
      parsedLines.push(line);
    }
  }
  if (inList) {
    parsedLines.push('</ul>');
  }

  // Group into paragraphs by double newlines
  const text = parsedLines.join('\n');
  const blocks = text.split(/\n\n+/);
  return blocks.map(block => {
    const trimmed = block.trim();
    if (!trimmed) return '';
    if (trimmed.startsWith('<h') || trimmed.startsWith('<ul') || trimmed.startsWith('<ol') || trimmed.startsWith('<blockquote') || trimmed.startsWith('<pre')) {
      return trimmed;
    }
    return `<p style="margin-bottom: 20px; line-height: 1.7;">${trimmed}</p>`;
  }).filter(Boolean).join('\n');
}



function getPreRenderedBlogPostHtml(postData, lang) {
  const title = postData.title || '';
  const summary = postData.summary || '';
  const content = postData.content || '';
  const imageUrl = postData.imageUrl || '';
  const imageAlt = postData.imageAlt || '';

  // Proxy the markdown images too
  let parsedContent = convertMarkdownToHtml(content);
  parsedContent = parsedContent.replace(/<img([^>]+)src="([^">]+)"([^>]*)>/gi, (match, p1, src, p2) => {
    if (!match.includes('loading=')) {
      p1 = p1 + ' loading="lazy" ';
    }
    return `<img${p1}src="${src}"${p2}>`;
  });

  return `
    <header style="padding: 20px; text-align: center; border-bottom: 1px solid rgba(255,255,255,0.05); background: #000;">
      <div style="font-size: 24px; font-weight: 900; color: #22c55e;"><a href="/" style="color: #22c55e; text-decoration: none;">♣ FairDraw</a></div>
    </header>
    <main style="max-width: 800px; margin: 40px auto; padding: 20px; font-family: system-ui, sans-serif; line-height: 1.6; color: #e6edf3;">
      <article>
        <h1 style="font-size: 2.8rem; font-weight: 900; color: #fff; letter-spacing: -0.03em; margin-bottom: 20px; line-height: 1.2;">${escapeXml(title)}</h1>
        ${imageUrl ? `<img src="${escapeXml(imageUrl)}" alt="${escapeXml(imageAlt)}" style="width: 100%; max-height: 400px; object-fit: cover; border-radius: 12px; margin-bottom: 30px;" />` : ''}
        ${summary ? `<p style="font-size: 1.2rem; color: #8b949e; margin-bottom: 40px; font-style: italic;">${escapeXml(summary)}</p>` : ''}
        <div style="font-size: 1.1rem; color: #e6edf3;">
          ${parsedContent}
        </div>
      </article>
    </main>
    <footer style="padding: 40px 20px; text-align: center; font-size: 12px; color: #8b949e; border-top: 1px solid rgba(255,255,255,0.05); background: #000;">
      <p style="margin-bottom: 10px; max-width: 600px; margin-left: auto; margin-right: auto; line-height: 1.5;">${lang === 'es' ? 'FairDraw (también buscado como Fair Draw o Fair Draw App) es la herramienta de comment picker definitiva para hacer sorteos justos en Instagram y TikTok.' : lang === 'pt' ? 'FairDraw (também buscado como Fair Draw ou Fair Draw App) é a ferramenta de comment picker definitiva para sorteios no Instagram e TikTok.' : lang === 'ru' ? 'FairDraw (также ищут как Fair Draw или Fair Draw App) — это лучший выбор победителя и рандомайзер для Инстаграм и ТикТок.' : lang === 'ar' ? 'FairDraw (المعروف أيضاً باسم Fair Draw أو Fair Draw App) هو أداة سحب التعليقات واختيار الفائزين المثالية لإنستغرام وتيك توك.' : 'FairDraw (also searched as Fair Draw or Fair Draw App) is the ultimate comment picker and giveaway tool for Instagram and TikTok.'}</p>
      <p>&copy; 2026 FairDraw. All rights reserved.</p>
    </footer>
  `;
}

module.exports = {
  uploadFlyer,
  renderCert,
  finalizeTerms,
  translateBlogPost,
  renderBlogPost,
  renderSitemap,
  gdprAutoPurge,
  sitemap,
  renderLandingPage
};
