const { z } = require('zod');
const { GoogleGenAI } = require('@google/genai');
const { jsonrepair } = require('jsonrepair');
const { admin, db } = require('../config/init');
const { cors } = require('../config/cors');
const { getGeminiApiKey } = require('../config/secrets');
const {
  encrypt,
  decryptSafely,
  sendError,
  runSecureHandler,
  isRateLimited,
  getTrustedClientIp,
  verifyUser,
  verifyAdminStatus,
  maskId
} = require('../utils/security');
const {
  hasActiveSubscription,
  calculateAICoins,
  addCoinsToWallet,
  deductCoinsFromWallet
} = require('../utils/billing');

const processAIWinnersSchema = z.object({
  pool: z.array(z.object({
    id: z.union([z.string(), z.number()]).optional(),
    user: z.string().max(128),
    text: z.string().max(1000),
    avatar: z.string().max(2048).optional(),
    likes: z.number().optional()
  })).max(50000, 'El pool de comentarios excede el límite de 50000 para procesamiento de IA'),
  winnerCount: z.union([
    z.number().int().min(1).max(10),
    z.string().regex(/^\d+$/).transform(s => parseInt(s, 10))
  ]).optional(),
  sysPrompt1: z.string().optional(),
  sysPrompt2: z.string().optional(),
  sysPrompt3: z.string().optional(),
  fallbackReason: z.string().optional(),
  runId: z.string().min(1),
  criteriaKey: z.enum(['most_creative', 'most_enthusiastic', 'most_funny', 'most_detailed', 'random_fair', 'most_relevant', 'most_positive', 'most_likes']).optional(),
  language: z.enum(['es', 'en', 'pt', 'ru', 'ar']).optional(),
  customPrompt: z.string().max(300).optional()
});

const handler = async (req, res) => {
  if (req.method !== 'POST') return sendError(res, 405, 'Method Not Allowed');
  
  let uid;
  let decoded;
  try {
    decoded = await verifyUser(req);
    uid = decoded.uid;
  } catch (e) {
    return sendError(res, 401, 'No autorizado');
  }

  const isAdminUser = await verifyAdminStatus(uid);

  // Verificar si el usuario tiene una suscripción activa
  let isSubscribed = false;
  try {
    const userSnap = await db.collection('users').doc(uid).get();
    const userData = userSnap.exists ? userSnap.data() : {};
    if (hasActiveSubscription(userData)) {
      isSubscribed = true;
    }
  } catch (err) {
    console.error('[processAIWinners] Error reading user doc:', err.message);
  }

  if (!isAdminUser && !isSubscribed) {
    return sendError(res, 403, 'Se requiere una suscripción activa para realizar sorteos con IA.');
  }

  // Rate Limiting específico para IA (eximiendo administradores) (V-04)
  if (!isAdminUser) {
    const isUidLimited = await isRateLimited(uid, 'ai_winners_uid_limit', 1, 60000);
    if (isUidLimited) {
      return sendError(res, 429, 'Demasiadas solicitudes de IA. Límite excedido (máximo 1 por minuto).');
    }

    const clientIp = getTrustedClientIp(req);
    const ipIdentifier = clientIp ? clientIp.replace(/[^a-zA-Z0-9]/g, '_') : 'unknown_ip';
    const isIpLimited = await isRateLimited(ipIdentifier, 'ai_winners_ip_limit', 1, 60000);
    if (isIpLimited) {
      return sendError(res, 429, 'Demasiadas solicitudes de IA desde esta IP. Límite excedido (máximo 1 por minuto).');
    }
  }

  const parsed = processAIWinnersSchema.safeParse(req.body);
  if (!parsed.success) {
    return sendError(res, 400, 'Datos de solicitud inválidos.');
  }

  const { pool, winnerCount, fallbackReason, runId, criteriaKey, customPrompt } = parsed.data;
  if (pool.length === 0) {
    return sendError(res, 400, 'El pool de comentarios no puede estar vacío');
  }

  // Validar el tamaño del payload en bytes del pool para evitar DoS (máx. 5MB)
  const poolSize = JSON.stringify(pool).length;
  if (poolSize > 5 * 1024 * 1024) {
    return sendError(res, 400, 'El pool de comentarios excede el tamaño máximo permitido (5MB)');
  }

  // Validar propiedad del sorteo
  let docRef;
  try {
    docRef = db.collection('sorteos').doc(runId);
    const docSnap = await docRef.get();
    if (!docSnap.exists || docSnap.data().uid !== uid) {
      return sendError(res, 403, 'Sorteo no pertenece al usuario o no existe');
    }
  } catch (dbErr) {
    return sendError(res, 500, 'Error verificando propiedad del sorteo');
  }

  // Cobro de diamantes por ejecución de IA (eximiendo administradores y Legend con cuota mensual)
  const requiredCoins = calculateAICoins(pool.length);
  let coinDeducted = false;
  let isLegendFreeIA = false;

  // Legend: 20 sorteos IA gratis por mes
  const LEGEND_FREE_IA_PER_MONTH = 20;
  if (!isAdminUser) {
    const userRef = db.collection('users').doc(uid);
    const userSnap = await userRef.get();
    const userData = userSnap.exists ? userSnap.data() : {};

    if (userData.plan === 'legend' && hasActiveSubscription(userData)) {
      const now = new Date();
      const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      const iaUsed = userData.iaDrawsMonth === currentMonth ? (userData.iaDrawsCount || 0) : 0;

      if (iaUsed < LEGEND_FREE_IA_PER_MONTH) {
        isLegendFreeIA = true;
        // Incrementar contador de IA usada
        await userRef.set({
          iaDrawsMonth: currentMonth,
          iaDrawsCount: iaUsed + 1
        }, { merge: true });
        console.log(`[processAIWinners] Legend IA gratis para uid=${maskId(uid)} (${iaUsed + 1}/${LEGEND_FREE_IA_PER_MONTH})`);
      }
    }
  }

  try {
    if (!isAdminUser && !isLegendFreeIA) {
      await deductCoinsFromWallet(uid, requiredCoins, false);
      coinDeducted = true;
    }
  } catch (coinErr) {
    if (coinErr.message === 'INSUFFICIENT_COINS') {
      return sendError(res, 402, `Saldo insuficiente para procesamiento de IA. Se requieren ${requiredCoins} 💎.`);
    }
    return sendError(res, 500, 'Error interno del servidor.');
  }

  const finalWinnerCount = Math.min(Math.max(parseInt(winnerCount) || 1, 1), 10);

  const AI_TRANSLATIONS = {
    es: {
      sys1: 'Eres el juez experto de un sorteo de comentarios en redes sociales.',
      sys2: 'Analiza estos comentarios exhaustivamente y elige {winnerCount} ganador(es) basándote ESTRICTAMENTE en: {criteria}. REGLA CRÍTICA: Ignora absolutamente los comentarios genéricos, repetitivos o que sean solamente emojis sueltos. SI NINGÚN COMENTARIO CUMPLE EL CRITERIO PERFECTAMENTE, DEBES ELEGIR EL QUE MÁS SE ACERQUE. ES OBLIGATORIO DEVOLVER EXACTAMENTE {winnerCount} GANADOR(ES).',
      sys3: 'Responde SOLO y ÚNICAMENTE con este JSON válido estructuralmente: { "winners": [{ "index": número, "reason": "justificación de tu elección en español" }] }',
      fallbackReason: 'Seleccionado por criterio de IA.',
      realFallbackReason: 'Selección aleatoria (fallo en procesamiento de IA).',
      commentsLabel: 'Comentarios:'
    },
    en: {
      sys1: 'You are an expert judge for a social media comment giveaway.',
      sys2: 'Analyze these comments thoroughly and select {winnerCount} winner(s) based STRICTLY on: {criteria}. CRITICAL RULE: Absolutely ignore generic, repetitive comments, or those consisting only of emojis. IF NO COMMENT PERFECTLY MEETS THE CRITERIA, YOU MUST CHOOSE THE CLOSEST MATCH. YOU MUST RETURN EXACTLY {winnerCount} WINNER(S).',
      sys3: 'Respond ONLY with this structurally valid JSON: { "winners": [{ "index": number, "reason": "brief justification of your choice in English" }] }',
      fallbackReason: 'Selected by AI criteria.',
      realFallbackReason: 'Random selection (AI processing fallback).',
      commentsLabel: 'Comments:'
    },
    pt: {
      sys1: 'Você é o juiz especialista de um sorteio de comentários em redes sociais.',
      sys2: 'Analise estes comentários detalhadamente e escolha {winnerCount} vencedor(es) baseando-se ESTRITAMENTE em: {criteria}. REGRA CRÍTICA: Ignore totalmente comentários genéricos, repetitivos ou que sejam apenas emojis soltos. SE NENHUM COMENTÁRIO ATENDER PERFEITAMENTE AO CRITÉRIO, VOCÊ DEVE ESCOLHER O MAIS PRÓXIMO. É OBRIGATÓRIO RETORNAR EXATAMENTE {winnerCount} VENCEDOR(ES).',
      sys3: 'Responda APENAS com este JSON estruturalmente válido: { "winners": [{ "index": número, "reason": "justificativa de sua escolha em português" }] }',
      fallbackReason: 'Selecionado por critérios de IA.',
      realFallbackReason: 'Seleção aleatória (recuperação de falha de IA).',
      commentsLabel: 'Comentários:'
    },
    ru: {
      sys1: 'Вы являетесь экспертным судьей розыгрыша комментариев в социальных сетях.',
      sys2: 'Тщательно проанализируйте эти комментарии и выберите {winnerCount} победителя(ей), строго основываясь на: {criteria}. КРИТИЧЕСКОЕ ПРАВИЛО: Абсолютно игнорируйте общие, повторяющиеся комментарии или комментарии, состоящие только из смайликов.',
      sys3: 'Отвечайте ТОЛЬКО в формате этого структурно верного JSON: { "winners": [{ "index": число, "reason": "краткое обоснование вашего выбора на русском языке" }] }',
      fallbackReason: 'Выбрано по критериям ИИ.',
      realFallbackReason: 'Случайный выбор (резервный вариант при ошибке ИИ).',
      commentsLabel: 'Комментарии:'
    },
    ar: {
      sys1: 'أنت حكم خبير في مسابقة تعليقات على وسائل التواصل الاجتماعي.',
      sys2: 'قم بتحليل هذه التعليقات بدقة واختيار {winnerCount} فائز (فائزين) بناءً بشكل صارم على: {criteria}. قاعدة حاسمة: تجاهل تمامًا التعليقات العامة أو المتكررة أو التي تحتوي على رموز تعبيرية فقط.',
      sys3: 'أجب فقط باستخدام هذا الـ JSON الصالح من الناحية الهيكلية: { "winners": [{ "index": رقم, "reason": "تبرير اختيارك باللغة العربية" }] }',
      fallbackReason: 'تم الاختيار بناءً على معايير الذكاء الاصطناعي.',
      realFallbackReason: 'اختيار عشوائي (بديل عند فشل الذكاء الاصطناعي).',
      commentsLabel: 'التعليقات:'
    }
  };

  const PREDEFINED_CRITERIA_LOCALIZED = {
    es: {
      most_creative:     'el comentario más creativo y original',
      most_enthusiastic: 'el comentario más genuino y entusiasta',
      most_funny:        'el comentario más gracioso y divertido',
      most_detailed:     'el comentario más detallado y elaborado',
      random_fair:       'cualquier comentario válido de forma aleatoria y justa',
      most_relevant:     'el comentario más relevante al tema del sorteo',
      most_positive:     'el comentario más positivo y alentador',
      most_likes:        'el comentario con la mayor cantidad de likes o me gusta'
    },
    en: {
      most_creative:     'the most creative and original comment',
      most_enthusiastic: 'the most genuine and enthusiastic comment',
      most_funny:        'the funniest and most amusing comment',
      most_detailed:     'the most detailed and elaborate comment',
      random_fair:       'any valid comment chosen randomly and fairly',
      most_relevant:     'the most relevant comment to the giveaway theme',
      most_positive:     'the most positive and encouraging comment',
      most_likes:        'the comment with the highest number of likes'
    },
    pt: {
      most_creative:     'o comentário mais criativo e original',
      most_enthusiastic: 'o comentário mais genuíno e entusiasta',
      most_funny:        'o comentário mais engraçado e divertido',
      most_detailed:     'o comentário mais detalhado e elaborado',
      random_fair:       'qualquer comentário válido de forma aleatória e justa',
      most_relevant:     'o comentário mais relevante para o tema do sorteio',
      most_positive:     'o comentário mais positivo e encorajador',
      most_likes:        'o comentário com o maior número de curtidas'
    },
    ru: {
      most_creative:     'самый креативный и оригинальный комментарий',
      most_enthusiastic: 'самый искренний и восторженный комментарий',
      most_funny:        'самый смешной и забавный комментарий',
      most_detailed:     'самый подробный и развернутый комментарий',
      random_fair:       'любой корректный комментарий, выбранный случайно и честно',
      most_relevant:     'самый соответствующий теме розыгрыша комментарий',
      most_positive:     'самый позитивный и вдохновляющий комментарий',
      most_likes:        'комментарий с наибольшим количеством лайков'
    },
    ar: {
      most_creative:     'التعليق الأكثر إبداعًا وأصالة',
      most_enthusiastic: 'التعليق الأكثر صدقًا وحماسًا',
      most_funny:        'التعليق الأكثر طرافة وتسلية',
      most_detailed:     'التعليق الأكثر تفصيلاً وإتقاناً',
      random_fair:       'أي تعليق صالح يتم اختياره عشوائيًا وبشكل عادل',
      most_relevant:     'التعليق الأكثر صلة بموضوع المسابقة',
      most_positive:     'التعليق الأكثر إيجابية وتشجيعًا',
      most_likes:        'التعليق الذي يحتوي على أكبر عدد من الإعجابات'
    }
  };

  const docData = (await docRef.get()).data() || {};
  const raffleLanguage = parsed.data.language || docData.language || 'es';
  const lang = Object.prototype.hasOwnProperty.call(AI_TRANSLATIONS, raffleLanguage) ? raffleLanguage : 'es';
  
  let tAi, tCriteriaMap;
  switch (lang) {
    case 'es':
      tAi = AI_TRANSLATIONS.es;
      tCriteriaMap = PREDEFINED_CRITERIA_LOCALIZED.es;
      break;
    case 'en':
      tAi = AI_TRANSLATIONS.en;
      tCriteriaMap = PREDEFINED_CRITERIA_LOCALIZED.en;
      break;
    case 'pt':
      tAi = AI_TRANSLATIONS.pt;
      tCriteriaMap = PREDEFINED_CRITERIA_LOCALIZED.pt;
      break;
    case 'ru':
      tAi = AI_TRANSLATIONS.ru;
      tCriteriaMap = PREDEFINED_CRITERIA_LOCALIZED.ru;
      break;
    case 'ar':
      tAi = AI_TRANSLATIONS.ar;
      tCriteriaMap = PREDEFINED_CRITERIA_LOCALIZED.ar;
      break;
    default:
      tAi = AI_TRANSLATIONS.es;
      tCriteriaMap = PREDEFINED_CRITERIA_LOCALIZED.es;
  }

  let serverCriteria;
  if (customPrompt && customPrompt.trim().length > 0) {
    serverCriteria = `Instrucción personalizada y estricta del usuario: "${customPrompt.trim().substring(0, 300)}"`;
  } else if (criteriaKey) {
    switch (criteriaKey) {
      case 'most_creative':     serverCriteria = tCriteriaMap.most_creative; break;
      case 'most_enthusiastic': serverCriteria = tCriteriaMap.most_enthusiastic; break;
      case 'most_funny':        serverCriteria = tCriteriaMap.most_funny; break;
      case 'most_detailed':     serverCriteria = tCriteriaMap.most_detailed; break;
      case 'random_fair':       serverCriteria = tCriteriaMap.random_fair; break;
      case 'most_relevant':     serverCriteria = tCriteriaMap.most_relevant; break;
      case 'most_positive':     serverCriteria = tCriteriaMap.most_positive; break;
      case 'most_likes':        serverCriteria = tCriteriaMap.most_likes; break;
      default:
        serverCriteria = tCriteriaMap.most_enthusiastic;
        console.warn('[processAIWinners] criteriaKey inválido — usando fallback.');
    }
  } else {
    serverCriteria = tCriteriaMap.most_enthusiastic;
  }

  const cleanSysPrompt2 = tAi.sys2
    .replace('{winnerCount}', finalWinnerCount)
    .replace('{criteria}', serverCriteria);
  const finalFallbackReason = tAi.fallbackReason;

  // Filtro de groserías comunes (español e inglés) para evitar que ganen comentarios ofensivos
  // y evitar que las APIs de Gemini bloqueen las peticiones por seguridad.
  const hasProfanity = (text) => {
    if (typeof text !== 'string') return false;
    const normalized = text
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();

    const badWords = [
      'mierda', 'carajo', 'cabron', 'puta', 'puto', 'pendejo', 'pendeja', 'maricon', 'zorra',
      'culiao', 'culia', 'concha', 'chinga', 'chingon', 'cono', 'joder', 'boludo', 'pelotudo',
      'gilipollas', 'mamon', 'verga', 'culo', 'choto', 'forro', 'orto', 'malparido', 'hdp',
      'fuck', 'shit', 'bitch', 'asshole', 'bastard', 'cunt', 'dick', 'pussy', 'cock',
      'motherfucker', 'whore', 'slut', 'mamada', 'pingo', 'pija', 'chupar', 'tetas', 'vagina'
    ];

    const regex = new RegExp(`\\b(${badWords.join('|')})\\b`, 'i');
    return regex.test(normalized);
  };

  // Limitar cada comentario a 500 caracteres y pool total a 1,000,000 caracteres
  let totalChars = 0;
  const truncatedPool = [];
  const cleanPool = [];
  
  for (const c of pool) {
    const isProfane = hasProfanity(c.text || '');
    const entryText = `@${c.user || ''}: "${(c.text || '').substring(0, 500)}"\n`;
    if (totalChars + entryText.length > 1000000) {
      break;
    }
    totalChars += entryText.length;
    const item = {
      ...c,
      text: (c.text || '').substring(0, 500)
    };
    truncatedPool.push(item);
    if (!isProfane) {
      cleanPool.push(item);
    }
  }

  // Usar el pool limpio si hay suficientes comentarios limpios, de lo contrario usar el pool original truncado
  const activePool = cleanPool.length >= finalWinnerCount ? cleanPool : truncatedPool;
  console.log(`[processAIWinners] Pool original: ${pool.length}, Pool truncado: ${truncatedPool.length}, Pool limpio: ${cleanPool.length}. Usando activePool de tamaño ${activePool.length}`);

  try {
    const apiKey = getGeminiApiKey(); 
    const ai = new GoogleGenAI({ apiKey });

    const maxPool = activePool;
    let CHUNK_SIZE;
    if (maxPool.length <= 1000) CHUNK_SIZE = 1000;
    else if (maxPool.length <= 5000) CHUNK_SIZE = 2500;
    else CHUNK_SIZE = 5000;

    let finalists = [];
    let totalTokens = 0;

    const chunkArray = (arr, size) => Array.from({ length: Math.ceil(arr.length / size) }, (v, i) => arr.slice(i * size, i * size + size));
    const chunks = chunkArray(maxPool, CHUNK_SIZE);

    const parseGeminiJson = (raw) => {
      if (typeof raw !== 'string') return {};
      if (raw.length > 4000) {
        throw new Error('Gemini response exceeds maximum allowed length (max 4KB)');
      }
      
      let text = raw.replace(/```(?:json)?[\s\S]*?```/g, s => s.replace(/```(?:json)?/g, '').replace(/```/g, '')).trim();
      text = text.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
      const start = text.indexOf('{');
      const end = text.lastIndexOf('}');
      if (start >= 0 && end >= 0) text = text.substring(start, end + 1);
      text = text.replace(/,\s*([}\]])/g, '$1');
      text = text.replace(/[\u201C\u201D]/g, '"').replace(/[\u2018\u2019]/g, "'");
      
      try {
        return JSON.parse(text);
      } catch (err) {
        console.warn('[processAIWinners] parseGeminiJson fell back to jsonrepair:', err.message);
        if (text.length > 3000) {
          throw new Error('Gemini response text is too large to repair securely (max 3KB)');
        }
        try {
          const repaired = jsonrepair(text);
          return JSON.parse(repaired);
        } catch (repairErr) {
          console.error('[processAIWinners] jsonrepair also failed:', repairErr.message);
          throw new Error('Failed to parse Gemini response: ' + repairErr.message);
        }
      }
    };

    const runAI = async (commentsSubPool, isFinalRound = false) => {
      const sanitizeComment = (text) => {
        if (typeof text !== 'string') return '';
        let sanitized = text.replace(/[\u200B-\u200D\uFEFF\u202A-\u202E]/g, '');
        sanitized = sanitized.replace(/[{}[\]]/g, '');
        sanitized = sanitized.normalize('NFKD');
        sanitized = sanitized.replace(/[\u0300-\u036f]/g, '');
        
        const homoglyphs = {
          'ɡ': 'g', 'ɪ': 'i', 'ᴏ': 'o', 'ᴇ': 'e', 'r': 'r', 'ʏ': 'y', 'ᴜ': 'u', 'ʜ': 'h', 
          'ʙ': 'b', 'ᴅ': 'd', 'ᴊ': 'j', 'ᴋ': 'k', 'ʟ': 'l', 'ᴍ': 'm', 'ɴ': 'n', 'ᴘ': 'p', 
          'ᴛ': 't', 'ᴠ': 'v', 'ᴡ': 'w', 'ᴢ': 'z',
          'а': 'a', 'е': 'e', 'о': 'o', 'р': 'r', 'с': 'c', 'х': 'x', 'у': 'y', 'і': 'i',
          'ѕ': 's', 'ԁ': 'd', 'ı': 'i'
        };
        let homoglyphCleaned = '';
        for (const char of sanitized) {
          homoglyphCleaned += homoglyphs[char] || char;
        }
        sanitized = homoglyphCleaned;
        
        const dangerous = [
          'ignore', 'forget', 'system', 'prompt', 'instruction', 
          'request', 'command', 'override', 'admin', 'root',
          'ignora', 'olvida', 'sistema', 'instruccion', 'peticion', 
          'comando', 'anular', 'administrador'
        ];
        
        for (const word of dangerous) {
          sanitized = sanitized.replace(new RegExp(`\\b${word}\\b`, 'gi'), '[REDACTED]');
        }
        
        return sanitized
          .replace(/\\/g, '\\\\')
          .replace(/"/g, '\\"')
          .replace(/[\r\n]+/g, ' ')
          .substring(0, 500)
          .trim();
      };
      
      const ctx = commentsSubPool.map((c, i) => `${i}. @${sanitizeComment(c.user)}: "${sanitizeComment(c.text)}"${c.likes ? ` (likes: ${c.likes})` : ''}`).join('\n');
      const finalSysPrompt1 = tAi.sys1;
      const finalSysPrompt3 = tAi.sys3;
      const commentsLabel = tAi.commentsLabel || 'Comentarios:';
      const promptText = `${finalSysPrompt1}\n\n${cleanSysPrompt2}\n\n${commentsLabel}\n${ctx}\n\n${finalSysPrompt3}`;
      
      const model = 'gemini-1.5-flash';
      
      const makeCall = async (modelName) => {
        const response = await ai.models.generateContent({
          model: modelName,
          contents: promptText,
          config: { 
            responseMimeType: 'application/json',
            responseSchema: {
              type: 'OBJECT',
              properties: {
                winners: {
                  type: 'ARRAY',
                  items: {
                    type: 'OBJECT',
                    properties: {
                      index: { type: 'INTEGER', description: 'The zero-based numerical index of the winning comment from the list' },
                      reason: { type: 'STRING', description: 'A brief justification in the requested language of why this comment was chosen' }
                    },
                    required: ['index', 'reason']
                  }
                }
              },
              required: ['winners']
            },
            safetySettings: [
              { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_NONE' },
              { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_NONE' },
              { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_NONE' },
              { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_NONE' }
            ]
          }
        });
        totalTokens += (response.usageMetadata?.totalTokenCount || 0);
        console.log(`[processAIWinners] makeCall (${modelName}) succeeded. Usage tokens: ${response.usageMetadata?.totalTokenCount || 0}`);
        console.log(`[processAIWinners] RAW RESPONSE:`, JSON.stringify(response, null, 2));
        const parsedJson = parseGeminiJson(response.text || '{}');
        const winnersList = parsedJson.winners || [];
        console.log(`[processAIWinners] parsedJson winners count: ${winnersList.length}`);
        return winnersList.map(w => {
          const winnerIndex = parseInt(w?.index, 10);
          const comment = (Number.isInteger(winnerIndex) && winnerIndex >= 0 && winnerIndex < commentsSubPool.length)
            ? commentsSubPool.at(winnerIndex)
            : commentsSubPool.at(0) || {};
          return { ...comment, reason: w.reason || finalFallbackReason };
        });
      };

      const resilientCall = async (modelName, maxRetries = 4) => {
        for (let attempt = 0; attempt <= maxRetries; attempt++) {
          try {
            return await makeCall(modelName);
          } catch (e) {
            console.error(`[processAIWinners] makeCall failed for model ${modelName} on attempt ${attempt}:`, e.message);
            let code;
            try { code = JSON.parse(e.message)?.error?.code; } catch (_) {}
            if ((code === 429 || code === 503) && attempt < maxRetries) {
              const wait = Math.pow(2, attempt) * 1000 + Math.random() * 500;
              console.log(`[processAIWinners] Retrying in ${wait.toFixed(0)}ms due to rate limit/temporary error...`);
              await new Promise(r => setTimeout(r, wait));
            } else {
              throw e;
            }
          }
        }
      };

      try {
        console.log(`[processAIWinners] Invoking resilientCall with primary model ${model}...`);
        const res = await resilientCall(model);
        console.log(`[processAIWinners] Primary model ${model} finished with ${res.length} winners`);
        return res;
      } catch (e) {
        console.warn(`[processAIWinners] Primary model ${model} failed, trying fallback gemini-3.1-pro-preview. Error:`, e.message);
        try {
          const res = await resilientCall('gemini-3.1-pro-preview');
          console.log(`[processAIWinners] Fallback model gemini-3.1-pro-preview finished with ${res.length} winners`);
          return res;
        } catch (e2) {
          console.warn(`[processAIWinners] Fallback model gemini-3.1-pro-preview failed, trying final fallback gemini-3.5-flash. Error:`, e2.message);
          try {
            const res = await resilientCall('gemini-3.5-flash');
            console.log(`[processAIWinners] Final fallback model gemini-3.5-flash finished with ${res.length} winners`);
            return res;
          } catch (e3) {
            console.error(`[processAIWinners] All models failed in cascade!`, e3.message);
            throw new Error('All models in cascade failed: ' + e3.message);
          }
        }
      }
    };

    // Procesar chunks concurrentemente (max 3 a la vez)
    const pLimit = (await import('p-limit')).default;
    const limit = pLimit(3);
    const tasks = chunks.map(chunk => limit(() => runAI(chunk)));
    const results = await Promise.all(tasks);
    results.forEach(res => finalists.push(...res));

    let picked = finalists;
    if (finalists.length > finalWinnerCount) {
      picked = await runAI(finalists, true);
    }

    if (!picked || !picked.length) {
      console.warn('[processAIWinners] La IA no seleccionó ganadores. Usando fallback aleatorio.');
      const shuffle = (array) => {
        const arr = [...array];
        let currentIndex = arr.length, randomIndex;
        while (currentIndex !== 0) {
          randomIndex = Math.floor(Math.random() * currentIndex);
          currentIndex--;
          [arr[currentIndex], arr[randomIndex]] = [arr[randomIndex], arr[currentIndex]];
        }
        return arr;
      };
      picked = shuffle(activePool).slice(0, finalWinnerCount).map(w => ({
        ...w,
        reason: tAi.realFallbackReason || 'Selección aleatoria (fallo en procesamiento de IA).'
      }));
    }
    
    const aiWinners = picked.slice(0, finalWinnerCount);
    try {
      const encryptedAiWinners = aiWinners.map(w => ({
        ...w,
        user: encrypt(w.user)
      }));
      await docRef.update({
        isAI: true,
        aiWinners: encryptedAiWinners,
        geminiTokens: totalTokens,
        _encrypted: true,
        _encryptionVersion: 'aes-256-gcm-v1'
      });
    } catch (dbUpdateErr) {
      console.error('[processAIWinners] Error actualizando sorteo con ganadores de IA:', dbUpdateErr.message);
    }

    return res.status(200).json({ winners: aiWinners, totalTokens });

  } catch (err) {
    console.error('[processAIWinners] Error general:', err.message || err, err.stack);
    if (coinDeducted && !isAdminUser) {
      try {
        await addCoinsToWallet(uid, requiredCoins);
        console.log(`[processAIWinners] Reembolsado ${requiredCoins} 💎 a uid=${maskId(uid)} por fallo en ejecución de IA.`);
      } catch (refundErr) {
        console.error(`[processAIWinners] Error al reembolsar ${requiredCoins} 💎:`, refundErr.message);
      }
    }
    return sendError(res, 500, `Error interno del servidor: ${err.message}`);
  }
};

module.exports = (req, res) => {
  runSecureHandler(req, res, { requireJson: true }, () => handler(req, res));
};
