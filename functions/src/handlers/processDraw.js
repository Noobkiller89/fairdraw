const { admin, db } = require('../config/init');
const axios = require('axios');
const { FieldValue } = admin.firestore;
const { instagramStrategy, tiktokStrategy } = require('../scrapers/strategies');
const { calculateStandardCoins, addCoinsToWallet, deductCoinsFromWallet } = require('../utils/billing');

exports.processDraw = async (event) => {
  const drawId = event.params ? event.params.drawId : event.id; // Handles both onCreated and manual invocations
  const snap = event.data ? event.data : await db.collection('sorteos').doc(drawId).get();
  
  // If this is an update, event.data has .after
  const docData = snap.after ? snap.after.data() : snap.data();
  if (!docData) return;

  // Concurrency Protection: Ignore updates if status didn't change
  if (snap.before && snap.after) {
    const beforeData = snap.before.data();
    if (beforeData && beforeData.status === docData.status && beforeData.status === 'running') {
      console.log(`[processDraw] Ignorando actualización puramente de progreso para ${drawId}`);
      return;
    }
  }

  // We only process if status is 'running' and it's assigned to rapidapi
  if (docData.status !== 'running' || docData.extractor !== 'rapidapi') return;

  const docRef = db.collection('sorteos').doc(drawId);
  const startTime = Date.now();
  const TIME_LIMIT = 8 * 60 * 1000; // 8 minutes to avoid Cloud Function 9m timeout

  let next_cursor = null;
  let extractedCount = 0;
  let batch = db.batch();
  let batchCount = 0;

  try {
    const { secretsPromise } = require('../config/secrets');
    await secretsPromise;

    const urlEncrypted = docData.url;
    const { decryptSafely } = require('../utils/security');
    const url = decryptSafely(urlEncrypted);
    
    if (!url) {
      throw new Error("No se pudo descifrar la URL");
    }

    const platform = docData.platform || 'instagram';
    const strategy = platform === 'tiktok' ? tiktokStrategy : instagramStrategy;

    next_cursor = docData.next_cursor || null;
    extractedCount = docData.extractedCount || 0;
    const maxCommentsLimit = 150000;

    // Marcar que esta instancia está viva (usado por cleanupStuckRuns para detectar sorteos atascados)
    await docRef.update({ lastProgressAt: FieldValue.serverTimestamp() });
    
    let hasNextPage = true;
    let iterations = 0;
    let currentKeyIndex = 0;
    let consecutive429s = 0;

    let seenCursors = new Set();
    let seenCommentIds = new Set();

    while (hasNextPage && extractedCount < maxCommentsLimit) {
      if (docData.enforce300Limit && extractedCount >= 300) {
        console.warn(`[processDraw] Sorteo ${drawId} superó los 300 comentarios gratis. Deteniendo extracción.`);
        throw new Error('EXCEEDS_FREE_LIMIT');
      }

      // Check if user cancelled
      if (iterations % 5 === 0) {
        const currentDoc = await docRef.get();
        if (currentDoc.data().status !== 'running') {
          console.log(`[processDraw] Sorteo ${drawId} abortado/cancelado externamente.`);
          return;
        }
      }

      let apiConfig;
      try {
        apiConfig = await strategy.getApiConfig(url, next_cursor, currentKeyIndex);
      } catch (err) {
        console.error(`[processDraw] Error en getApiConfig: ${err.message}`);
        throw err;
      }
      
      const { apiUrl, headers, keysCount } = apiConfig;
      
      let data;
      try {
        const response = await axios.get(apiUrl, {
          headers,
          timeout: 10000
        });
        
        data = response.data;
        if (!data) {
           const err = new Error("No data in response");
           err.response = { status: 502 }; // Forzar reintento
           throw err;
        }
        
        strategy.validateResponse(data);
        
      } catch (err) {
        const status = err.response ? err.response.status : null;
        
        // Reintentar en TODO error excepto 404 (Post no encontrado) o 401 (Nuestra API key inválida)
        if (status !== 404 && status !== 401) {
          consecutive429s++;
          console.warn(`[processDraw] Error HTTP ${status || 'Network'} en la llave ${currentKeyIndex % keysCount}. Consecutivos: ${consecutive429s}`);
          
          if (status === 429) {
            currentKeyIndex++; // Rotamos la llave solo si es Rate Limit
          }
          
          // Reintentamos varias veces antes de pausar
          if (consecutive429s < keysCount * 4) {
            console.warn(`[processDraw] Reintentando petición fallida en 5 segundos...`);
            await new Promise(r => setTimeout(r, 5000));
            continue;
          } else {
            // En vez de dormir 60 segundos (facturación inactiva), pausamos el sorteo.
            // El usuario verá "Sorteo en Pausa" y puede reanudar en unos minutos desde donde quedó.
            console.warn(`[processDraw] Demasiados errores consecutivos (${status}). Pausando para evitar facturación inactiva.`);
            if (batchCount > 0) {
              await batch.commit().catch(e => console.error('[processDraw] Error en commit al pausar:', e));
            }
            await docRef.update({
              status: 'partially_scraped',
              error: 'La API alcanzó su límite de solicitudes. Tu progreso está guardado. Vuelve a intentarlo en unos minutos.',
              extractedCount,
              next_cursor,
              lastProgressAt: FieldValue.serverTimestamp()
            });
            return; // Apagar el servidor. Costo $0 mientras espera.
          }
        }
        
        throw err; // Solo arrojar error si es un error fatal y definitivo (ej. 404, 401)
      }

      consecutive429s = 0; // Reset on success

      const { comments, hasNextPage: parsedHasNextPage, next_cursor: parsedNextCursor, estimatedRemaining } = strategy.parseResponse(data);
      let newCommentsThisPage = 0;

      for (const comment of comments) {
        if (seenCommentIds.has(comment.id)) continue;
        seenCommentIds.add(comment.id);
        newCommentsThisPage++;

        const commentDoc = docRef.collection('comments').doc(comment.id);
        batch.set(commentDoc, comment);
        
        batchCount++;
        extractedCount++;

        if (batchCount === 450) {
          await batch.commit();
          batch = db.batch();
          batchCount = 0;
          
          // Update progress + heartbeat para que cleanupStuckRuns sepa que este sorteo avanza
          await docRef.update({
            extractedCount,
            estimatedComments: extractedCount + estimatedRemaining,
            lastProgressAt: FieldValue.serverTimestamp()
          });
        }
      }

      hasNextPage = parsedHasNextPage;
      next_cursor = parsedNextCursor;
      
      // INSTANT PAYWALL CHECK: Si desde la primera página detectamos que el post tiene más de 300 comentarios, cortamos inmediatamente
      if (docData.enforce300Limit && estimatedRemaining > 300) {
         console.warn(`[processDraw] Sorteo ${drawId} detectado con >300 comentarios en la página 1. Abortando con paywall.`);
         // Guardamos los comentarios recolectados hasta ahora y lanzamos el error
         if (batchCount > 0) {
           await batch.commit();
         }
         throw new Error('EXCEEDS_FREE_LIMIT');
      }

      // Failsafe contra bucles infinitos y terminación prematura
      if (newCommentsThisPage === 0) {
        console.warn(`[processDraw] API devolvió 0 comentarios nuevos en esta página. Forzando fin para evitar bucle.`);
        hasNextPage = false;
      } else if (hasNextPage && !next_cursor) {
        console.warn(`[processDraw] API indicó que hay más páginas pero no dio cursor. Forzando fin.`);
        hasNextPage = false;
      } else if (hasNextPage && next_cursor && seenCursors.has(next_cursor)) {
        console.warn(`[processDraw] API devolvió el MISMO cursor repetido (${next_cursor}). Forzando fin para evitar bucle infinito.`);
        hasNextPage = false;
      } else if (next_cursor) {
        seenCursors.add(next_cursor);
      }
      iterations++;
      
      // Add a small delay to avoid triggering RapidAPI's rate limit (40 req/min for Pro plan)
      await new Promise(r => setTimeout(r, 1500));

      // Auto-Resume logic for large draws to avoid Cloud Function 9m timeout
      if (Date.now() - startTime > TIME_LIMIT) {
        console.log(`[processDraw] TIME_LIMIT alcanzado para ${drawId}. Auto-reanudando...`);
        
        // Commit any pending batch
        if (batchCount > 0) {
          await batch.commit();
          batchCount = 0;
        }

        // Trick to spawn a fresh instance via onDrawUpdated
        await docRef.update({
          status: 'auto_resuming',
          next_cursor,
          extractedCount,
          lastProgressAt: FieldValue.serverTimestamp()
        });
        
        // This will trigger onDrawUpdated because status changed!
        await docRef.update({
          status: 'running'
        });
        
        return; // Exit current function gracefully
      }
    }

    if (batchCount > 0) {
      await batch.commit();
    }

    // Ajuste del costo real en diamantes para usuarios sin suscripción
    // (paidWithDiamonds === true): al terminar conocemos el total real de comentarios.
    if (docData.paidWithDiamonds) {
      const uid = docData.uid;
      const realCost = calculateStandardCoins(extractedCount);
      const reservedCost = docData.costInCoins || 1; // el 1 diamante deducido al inicio
      const diff = realCost - reservedCost;

      try {
        if (diff > 0) {
          // El sorteo fue más grande de lo esperado: deducir el extra
          await deductCoinsFromWallet(uid, diff, false);
          console.log(`[processDraw] Deducidos ${diff} diamantes extra (costo real: ${realCost}, reservado: ${reservedCost}) para uid=${uid}`);
        } else if (diff < 0) {
          // El sorteo fue más pequeño: reembolsar la diferencia
          await addCoinsToWallet(uid, Math.abs(diff));
          console.log(`[processDraw] Reembolsados ${Math.abs(diff)} diamantes (costo real: ${realCost}, reservado: ${reservedCost}) para uid=${uid}`);
        }
        // Actualizar costInCoins en el documento con el valor real
        await docRef.update({ costInCoins: realCost });
      } catch (billingErr) {
        console.error(`[processDraw] Error ajustando costo en diamantes para ${drawId}:`, billingErr.message);
        // No fallamos el sorteo por un error de billing; el sorteo ya terminó correctamente
      }
    }

    // Finished
    await docRef.update({
      status: 'succeeded',
      extractedCount,
      totalComments: extractedCount,
      estimatedComments: extractedCount,
      finishedAt: FieldValue.serverTimestamp()
    });
    console.log(`[processDraw] Sorteo ${drawId} finalizado con ${extractedCount} comentarios.`);

  } catch (error) {
    let errorMessage = error.message;
    if (error.response) {
      console.error(`[processDraw] Axios Error Data:`, error.response.data);
      console.error(`[processDraw] Axios Error Headers:`, error.response.headers);
      errorMessage = `${error.message} - ${JSON.stringify(error.response.data)}`;
    }
    console.error(`[processDraw] Error procesando sorteo ${drawId}:`, errorMessage);

    if (batchCount > 0) {
      await batch.commit().catch(e => console.error('Error committing partial batch in catch block:', e));
    }

    if (error.response && (error.response.status === 400 || error.response.status === 404)) {
      // Posteo borrado o privado: Devolvemos error fatal para que se reembolse el diamante
      await docRef.update({
        status: 'failed',
        error: "El posteo que quieres usar es privado o fue eliminado. Por favor selecciona otro posteo o hazlo público."
      });
    } else {
      // Abolición del status 'failed' para errores de conexión/APIs
      // TODO: Guardamos progreso y pausamos para que pueda reanudar gratis
      await docRef.update({
        status: 'partially_scraped',
        error: errorMessage,
        extractedCount,
        next_cursor
      });
    }
  }
};
