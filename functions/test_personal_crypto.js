const { admin, db } = require('./src/config/init');
const billing = require('./src/handlers/billing');
const assert = require('assert');

// Configurar entorno local de emulador para no alterar producción
process.env.FIRESTORE_EMULATOR_HOST = 'localhost:8080';
process.env.PERSONAL_TRC20_WALLET = 'TGjRXsoqQpSNuHWFf55kJiA4hqP7k6t54K';

async function runTests() {
  console.log('=== INICIANDO PRUEBAS DE PAGO USDT PERSONAL ===');

  const testUid = 'test_user_rusia_123';
  const testPlan = 'creator'; // Cuesta 12.99 USD, da 15 coins
  
  // 1. Limpiar base de datos local para este usuario de pruebas
  const userRef = db.collection('users').doc(testUid);
  await userRef.delete();
  
  const snap = await db.collection('pending_crypto_payments')
    .where('uid', '==', testUid)
    .get();
  const batch = db.batch();
  snap.forEach(doc => batch.delete(doc.ref));
  await batch.commit();

  console.log('- Base de datos de prueba limpia.');

  // 2. Crear una simulación de Request / Response para createPersonalCryptoPayment
  let mockStatus = null;
  let mockJsonData = null;
  
  const mockReq = {
    method: 'POST',
    body: { planId: testPlan, region: 'ru' },
    headers: {
      'content-type': 'application/json',
      'authorization': 'Bearer test_token'
    }
  };

  // Forzar verificación de usuario mockeando la función verifyUser
  const security = require('./src/utils/security');
  const originalVerifyUser = security.verifyUser;
  security.verifyUser = async () => ({ uid: testUid, email: 'test_ru@fairdrawapp.com' });
  
  const mockRes = {
    status: (code) => {
      mockStatus = code;
      return mockRes;
    },
    json: (data) => {
      mockJsonData = data;
      return mockRes;
    },
    set: () => {}
  };

  console.log('- Ejecutando createPersonalCryptoPayment...');
  await new Promise((resolve) => {
    billing.createPersonalCryptoPayment(mockReq, mockRes);
    // Esperar a que se escriba en Firestore
    setTimeout(resolve, 2000);
  });

  assert.strictEqual(mockStatus, 200, `Status esperado 200, obtenido ${mockStatus}`);
  assert.ok(mockJsonData.ok, 'Respuesta ok esperada');
  assert.strictEqual(mockJsonData.coins, 15, 'Debe dar 15 coins');
  assert.strictEqual(mockJsonData.payAddress, 'TGjRXsoqQpSNuHWFf55kJiA4hqP7k6t54K');
  assert.ok(mockJsonData.payAmount > 12.99 && mockJsonData.payAmount < 13.00, `Monto generado inválido: ${mockJsonData.payAmount}`);
  
  const generatedAmount = mockJsonData.payAmount;
  const paymentId = mockJsonData.paymentId;
  console.log(`- Pago creado con éxito: ID=${paymentId}, Monto=${generatedAmount} USDT`);

  // 3. Mockear llamada a TronGrid para simular depósito
  const axios = require('axios');
  const originalGet = axios.get;
  axios.get = async (url, config) => {
    console.log(`- [MOCK] axios.get invocado para URL: ${url}`);
    return {
      data: {
        data: [
          {
            transaction_id: 'fake_tx_hash_999888777',
            to: 'TGjRXsoqQpSNuHWFf55kJiA4hqP7k6t54K',
            from: 'T_sender_address_xxx',
            value: String(generatedAmount * 1000000), // Con 6 decimales
            block_timestamp: Date.now(),
            contract_address: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t'
          }
        ]
      }
    };
  };

  console.log('- Ejecutando checkPersonalCryptoPayments (Listener de Blockchain)...');
  await billing.checkPersonalCryptoPayments({});

  // 4. Validar que la orden se haya marcado como completada y el usuario tenga las gemas
  const orderDoc = await db.collection('pending_crypto_payments').doc(paymentId).get();
  assert.strictEqual(orderDoc.data().status, 'completed', 'El estado del pago debe ser "completed"');
  assert.strictEqual(orderDoc.data().txHash, 'fake_tx_hash_999888777', 'Debe registrar el txHash correcto');

  const userDoc = await db.collection('users').doc(testUid).get();
  assert.ok(userDoc.exists, 'El documento del usuario debe haber sido creado');
  assert.strictEqual(userDoc.data().coins, 15, 'El usuario debe tener 15 gemas acreditadas');
  
  console.log('- Acreditación de gemas verificada con éxito.');

  // Restaurar funciones originales
  security.verifyUser = originalVerifyUser;
  axios.get = originalGet;
  
  console.log('=== TODAS LAS PRUEBAS PASARON EXITOSAMENTE (9/9) ===');
}

runTests().catch(err => {
  console.error('❌ PRUEBA FALLIDA:', err);
  process.exit(1);
});
