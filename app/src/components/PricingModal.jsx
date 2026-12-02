import React, { useState } from 'react';
import { X, Zap, Check, Loader2, Copy } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { useTranslation } from '../i18n.jsx';
import { secureFetch } from '../firebase.js';

const CF_BASE = import.meta.env.VITE_CF_BASE
  || 'https://us-central1-fairdrawapp.cloudfunctions.net';

// Precios por región — deben coincidir 100% con REGIONAL_PRICING en Cloud Functions
const PRICING = {
  es: {
    currency: 'USD', symbol: '$',
    subscriptions: { rookie: 3.00, player: 10.00, pro_sub: 25.00, star: 50.00, legend: 79.00 },
    recharges: { oneshot: 1.99, starter: 4.99, creator: 12.99, pro: 22.99, agency: 39.99 }
  },
  en: {
    currency: 'USD', symbol: '$',
    subscriptions: { rookie: 3.00, player: 10.00, pro_sub: 25.00, star: 50.00, legend: 79.00 },
    recharges: { oneshot: 1.99, starter: 6.99, creator: 17.99, pro: 34.99, agency: 59.99 }
  },
  pt: {
    currency: 'USD', symbol: '$',
    subscriptions: { rookie: 3.00, player: 10.00, pro_sub: 25.00, star: 50.00, legend: 79.00 },
    recharges: { oneshot: 1.99, starter: 4.99, creator: 12.99, pro: 22.99, agency: 39.99 }
  },
  ru: {
    currency: 'USD', symbol: '$',
    subscriptions: { rookie: 3.00, player: 10.00, pro_sub: 25.00, star: 50.00, legend: 79.00 },
    recharges: { oneshot: 1.99, starter: 6.99, creator: 17.99, pro: 34.99, agency: 59.99 }
  },
  ar: {
    currency: 'USD', symbol: '$',
    subscriptions: { rookie: 3.00, player: 10.00, pro_sub: 25.00, star: 50.00, legend: 79.00 },
    recharges: { oneshot: 1.99, starter: 6.99, creator: 17.99, pro: 34.99, agency: 59.99 }
  },
};

const SUBSCRIPTIONS = {
  rookie: { coins: 2, limit: '300', popular: false },
  player: { coins: 6, limit: '2k', popular: false },
  pro_sub: { coins: 15, limit: '5k', popular: true },
  star: { coins: 40, limit: '15k', popular: false },
  legend: { coins: 100, limit: '50k', popular: false }
};

const RECHARGES = {
  oneshot: { coins: 2, popular: false },
  starter: { coins: 5, popular: false },
  creator: { coins: 15, popular: true },
  pro: { coins: 30, popular: false },
  agency: { coins: 60, popular: false }
};

const LABELS = {
  rookie: 'Basic', player: 'Influencer', pro_sub: 'Viral', star: 'Elite', legend: 'Legend',
  oneshot: 'OneShot', starter: 'Starter', creator: 'Creator', pro: 'Pro Pack', agency: 'Agency'
};

// Mapeo de planId del frontend → identifier del paquete en RevenueCat
const RC_PACKAGE_MAP = {
  // Suscripciones
  rookie:  'Plan_Basic',
  player:  'Plan_Influencer',
  pro_sub: 'Plan_Viral',
  star:    'Plan_Elite',
  legend:  'Plan_Legend',
  // Packs (one-time)
  oneshot: 'OneShot_Pack',
  starter: 'Starter_Pack',
  creator: 'Creator_Pack',
  pro:     'Pro_Pack',
  agency:  'Agency_Pack',
  // Worldwide variants
  starter_ww: 'Starter_Pack_Worldwide',
  creator_ww: 'Creator_Pack_Worldwide',
  pro_ww:     'Pro_Pack_Worldwide',
  agency_ww:  'Agency_Pack_Worldwide',
};

// Regiones con precios internacionales (más caros)
const WW_REGIONS = ['en', 'ru', 'ar'];
// Packs de recarga que tienen variante _ww (oneshot NO tiene)
const WW_RECHARGES = ['starter', 'creator', 'pro', 'agency'];

const PLAN_LOGOS = {
  rookie: '/images/packs/PLANBASIC.png',
  player: '/images/packs/PLANINFLUENCER.png',
  pro_sub: '/images/packs/PLANVIRAL.png',
  star: '/images/packs/PLANELITE.png',
  legend: '/images/packs/PLANLEGEND.png',
  oneshot: '/images/packs/OneShotPack.png',
  starter: '/images/packs/StartePack.png',
  creator: '/images/packs/CreatorPack.png',
  pro: '/images/packs/ProPack.png',
  agency: '/images/packs/AgencyPack.png'
};

const PLAN_DETAILS = {
  es: {
    rookie: ['30 sorteos al mes', 'Hasta 300 comentarios', '2 💎 al mes de regalo', 'Filtros básicos'],
    player: ['30 sorteos al mes', 'Hasta 2,000 comentarios', '6 💎 al mes de regalo', 'Filtros de hashtags'],
    pro_sub: ['30 sorteos al mes', 'Hasta 5,000 comentarios', '15 💎 al mes de regalo', 'Filtros avanzados', 'Soporte rápido'],
    star: ['30 sorteos al mes', 'Hasta 15,000 comentarios', '40 💎 al mes de regalo', 'Soporte prioritario'],
    legend: ['30 sorteos al mes', 'Hasta 50,000 comentarios', '100 💎 al mes de regalo', 'Soporte VIP 24/7']
  },
  en: {
    rookie: ['30 draws per month', 'Up to 300 comments', '2 💎 gift monthly', 'Basic filters'],
    player: ['30 draws per month', 'Up to 2,000 comments', '6 💎 gift monthly', 'Hashtag filters'],
    pro_sub: ['30 draws per month', 'Up to 5,000 comments', '15 💎 gift monthly', 'Advanced filters', 'Fast support'],
    star: ['30 draws per month', 'Up to 15,000 comments', '40 💎 gift monthly', 'Priority support'],
    legend: ['30 draws per month', 'Up to 50,000 comments', '100 💎 gift monthly', 'VIP Support 24/7']
  },
  pt: {
    rookie: ['30 sorteios por mês', 'Até 300 comentários', '2 💎 de presente por mês', 'Filtros básicos'],
    player: ['30 sorteios por mês', 'Até 2,000 comentários', '6 💎 de presente por mês', 'Filtros de hashtag'],
    pro_sub: ['30 sorteios por mês', 'Até 5,000 comentários', '15 💎 de presente por mês', 'Filtros avançados', 'Suporte rápido'],
    star: ['30 sorteios por mês', 'Até 15,000 comentários', '40 💎 de presente por mês', 'Suporte prioritário'],
    legend: ['30 sorteios por mês', 'Até 50,000 comentários', '100 💎 de presente por mês', 'Suporte VIP 24/7']
  },
  ru: {
    rookie: ['30 розыгрышей в месяц', 'До 300 комментариев', '2 💎 в месяц в подарок', 'Базовые фильтры'],
    player: ['30 розыгрышей в месяц', 'До 2 000 комментариев', '6 💎 в месяц в подарок', 'Фильтры хэштегов'],
    pro_sub: ['30 розыгрышей в месяц', 'До 5 000 комментариев', '15 💎 в месяц в подарок', 'Расширенные фильтры', 'Быстрая поддержка'],
    star: ['30 розыгрышей в месяц', 'До 15 000 комментариев', '40 💎 в месяц в подарок', 'Приоритетная поддержка'],
    legend: ['30 розыгрышей в месяц', 'До 50 000 комментариев', '100 💎 в месяц в подарок', 'VIP поддержка 24/7']
  },
  ar: {
    rookie: ['30 سحب في الشهر', 'حتى 300 تعليق', '2 💎 هدية شهرياً', 'تصفية أساسية'],
    player: ['30 سحب في الشهر', 'حتى 2,000 تعليق', '6 💎 هدية شهرياً', 'تصفية الوسوم'],
    pro_sub: ['30 سحب في الشهر', 'حتى 5,000 تعليق', '15 💎 هدية شهرياً', 'تصفية متقدمة', 'دعم سريع'],
    star: ['30 سحب في الشهر', 'حتى 15,000 تعليق', '40 💎 هدية شهرياً', 'دعم ذو أولوية'],
    legend: ['30 سحب في الشهر', 'حتى 50,000 تعليق', '100 💎 هدية شهرياً', 'دعم VIP 24/7']
  }
};

const DISCOUNTS = {
  oneshot: 0,
  starter: 0,
  creator: 14,
  pro: 24,
  agency: 34
};

// ─── Determinación estricta de región ─────────────────────────────────────────
function getRegion(userMode) {
  // 1: Respetar bloqueo regional mapeado por la BD (Evita que users cambien idioma para alterar precios)
  if (userMode) return userMode;
  // 2: Fallback temporal o para DEMO usando browser lang
  const lang = (navigator.language || 'es').split('-')[0].toLowerCase();
  return ['es','en','pt','ru','ar'].includes(lang) ? lang : 'es';
}

// ── QR de USDT ────────────────────────────────────────────────────────────────
function CryptoQR({ payAddress, payAmount, expiresAt, coins, onClose, t }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard.writeText(payAddress).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };
  const deadline = expiresAt ? new Date(expiresAt).toLocaleTimeString() : null;

  return (
    <div style={{
      textAlign: 'center', display: 'flex', flexDirection: 'column',
      alignItems: 'center', gap: 16, padding: 8,
    }}>
      <div style={{
        background: '#fff', borderRadius: 12, padding: 12, display: 'inline-block',
      }}>
        {/* QR via goqr.me público — no requiere API key */}
        <img
          src={`https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(payAddress)}`}
          alt="QR USDT"
          style={{ width: 180, height: 180, display: 'block' }}
        />
      </div>

      <div style={{ background: 'rgba(255,255,255,0.05)', borderRadius: 10, padding: '10px 16px', width: '100%' }}>
        <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.4)', marginBottom: 4 }}>{t('pricing.qr.network')}</div>
        <div style={{ fontFamily: 'monospace', fontSize: 12, color: '#e6edf3', wordBreak: 'break-all' }}>
          {payAddress}
        </div>
        <button
          onClick={copy}
          style={{
            marginTop: 8, background: copied ? 'rgba(34,197,94,0.15)' : 'rgba(255,255,255,0.07)',
            border: '1px solid rgba(255,255,255,0.12)', borderRadius: 6,
            color: copied ? '#4ade80' : '#e6edf3', fontSize: 11, padding: '4px 12px', cursor: 'pointer',
            display: 'flex', alignItems: 'center', gap: 5, margin: '8px auto 0',
          }}
        >
          {copied ? <><Check size={12} /> {t('pricing.qr.copied')}</> : <><Copy size={12} /> {t('pricing.qr.copy')}</>}
        </button>
      </div>

      <div style={{ display: 'flex', gap: 20 }}>
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.35)' }}>{t('pricing.qr.amount')}</div>
          <div style={{ fontSize: 18, fontWeight: 900, color: '#69c9d0' }}>{payAmount} USDT</div>
        </div>
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.35)' }}>{t('pricing.qr.receive')}</div>
          <div style={{ fontSize: 18, fontWeight: 900, color: '#4ade80' }}>{coins} 💎</div>
        </div>
      </div>

      {deadline && (
        <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.3)' }}>
          ⏱ {deadline}
        </div>
      )}

      <button
        onClick={onClose}
        style={{
          background: 'none', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8,
          color: 'rgba(255,255,255,0.4)', padding: '7px 20px', cursor: 'pointer', fontSize: 12,
        }}
      >
        {t('pricing.qr.close')}
      </button>
    </div>
  );
}

// ── Componente principal ──────────────────────────────────────────────────────
export default function PricingModal({ onClose, user }) {
  const { t, lang } = useTranslation();
  const isNative = Capacitor.isNativePlatform();
  const region   = getRegion(user?.region);
  const pricing  = PRICING[region] || PRICING.es;
  const [loading, setLoading]   = useState(null);   // planId que está cargando
  const [error,   setError]     = useState('');
  const [cryptoData, setCryptoData] = useState(null); // datos QR del invoice cripto
  const [activeTab, setActiveTab] = useState('subscriptions');

  // ── GTM: view_item_list al abrir modal de precios ─────────────────────────
  React.useEffect(() => {
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({
      event: 'view_item_list',
      ecommerce: {
        item_list_name: 'Pricing Modal',
        items: Object.entries(pricing.recharges).map(([id, price]) => ({
          item_id: id, item_name: LABELS[id] || id, price, currency: pricing.currency,
          item_category: 'recharge'
        })).concat(Object.entries(pricing.subscriptions).map(([id, price]) => ({
          item_id: id, item_name: LABELS[id] || id, price, currency: pricing.currency,
          item_category: 'subscription'
        })))
      }
    });
  }, []); // Solo al montar

  // ── Pago con tarjeta (Stripe vía RevenueCat Web SDK) ─────────────────────────
  const handleStripe = async (planId) => {
    setLoading(`card_${planId}`);
    setError('');
    try {
      if (!rcOfferings) {
        throw new Error(t('pricing.revcat_error') || 'Error cargando productos. Intenta de nuevo.');
      }
      // Usar SKU _ww para regiones internacionales en packs de recarga
      let effectivePlanId = planId;
      if (WW_REGIONS.includes(region) && WW_RECHARGES.includes(planId)) {
        effectivePlanId = planId + '_ww';
      }
      const rcIdentifier = RC_PACKAGE_MAP[effectivePlanId] || effectivePlanId;
      const targetPackage = rcOfferings.find(pkg => pkg.identifier === rcIdentifier);
      if (!targetPackage) {
        throw new Error(`Producto "${planId}" (${rcIdentifier}) no encontrado en RevenueCat.`);
      }
      const rcWeb = window.__rcWeb;
      if (!rcWeb) {
        throw new Error('RevenueCat no inicializado. Recarga la página.');
      }
      // GTM: begin_checkout
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push({ ecommerce: null }); // Clear previous ecommerce
      window.dataLayer.push({
        event: 'begin_checkout',
        ecommerce: {
          currency: pricing.currency,
          value: pricing.recharges[planId] || pricing.subscriptions[planId] || 0,
          items: [{
            item_id: effectivePlanId,
            item_name: LABELS[planId] || planId,
            price: pricing.recharges[planId] || pricing.subscriptions[planId] || 0,
            currency: pricing.currency, quantity: 1
          }]
        }
      });
      const { customerInfo } = await rcWeb.purchase({ rcPackage: targetPackage });
      if (customerInfo) {
        // GTM: purchase
        window.dataLayer = window.dataLayer || [];
        window.dataLayer.push({ ecommerce: null }); // Clear previous ecommerce
        window.dataLayer.push({
          event: 'purchase',
          ecommerce: {
            currency: pricing.currency,
            value: pricing.recharges[planId] || pricing.subscriptions[planId] || 0,
            items: [{
              item_id: effectivePlanId,
              item_name: LABELS[planId] || planId,
              price: pricing.recharges[planId] || pricing.subscriptions[planId] || 0,
              currency: pricing.currency, quantity: 1
            }]
          }
        });
        setError(t('pricing.success') || '¡Compra exitosa! Tus diamantes fueron acreditados.');
      }
    } catch (e) {
      if (e.errorCode === 'PurchaseCancelledError') return; // Usuario canceló
      setError(e.message || t('pricing.blaze_error'));
    } finally {
      setLoading(null);
    }
  };

  // ── Pago con USDT (NowPayments) ─────────────────────────────────────────────
  const handleCrypto = async (planId) => {
    setLoading(`crypto_${planId}`);
    setError('');
    try {
      const resp = await secureFetch(`${CF_BASE}/createCryptoPayment`, {
        method: 'POST',
        body: JSON.stringify({ planId, region, userId: user?.uid }),
      });
      if (!resp.ok) {
        const data = await resp.json().catch(() => ({}));
        throw new Error(data.error || `Error ${resp.status}`);
      }
      const data = await resp.json();
      setCryptoData({ ...data, planId });
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(null);
    }
  };

  // ── Pago con USDT Directo Personal (Rusia Aislado) ─────────────────────────
  const handlePersonalCrypto = async (planId) => {
    setLoading(`crypto_${planId}`);
    setError('');
    try {
      const resp = await secureFetch(`${CF_BASE}/createPersonalCryptoPayment`, {
        method: 'POST',
        body: JSON.stringify({ planId, region, userId: user?.uid }),
      });
      if (!resp.ok) {
        const data = await resp.json().catch(() => ({}));
        throw new Error(data.error || `Error ${resp.status}`);
      }
      const data = await resp.json();
      setCryptoData({ ...data, planId, isPersonal: true });
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(null);
    }
  };

  const [rcOfferings, setRcOfferings] = useState(null);

  // Cargar paquetes de RevenueCat (Native via Capacitor, Web via purchases-js)
  React.useEffect(() => {
    if (isNative) {
      import('@revenuecat/purchases-capacitor').then(({ Purchases }) => {
        Purchases.getOfferings().then((offerings) => {
          if (offerings.current && offerings.current.availablePackages.length !== 0) {
            setRcOfferings(offerings.current.availablePackages);
          }
        }).catch(e => console.error('RC Offerings Error:', e));
      });
    } else if (user && !user.isGuest) {
      const rcWebKey = import.meta.env.VITE_REVENUECAT_WEB_KEY;
      if (rcWebKey) {
        import('@revenuecat/purchases-js').then(({ Purchases }) => {
          const rcWeb = window.__rcWeb || Purchases.configure(rcWebKey, user.uid);
          window.__rcWeb = rcWeb;
          rcWeb.getOfferings().then((offerings) => {
            if (offerings.current && offerings.current.availablePackages.length !== 0) {
              setRcOfferings(offerings.current.availablePackages);
            }
          }).catch(e => console.error('[RC Web] Offerings Error:', e));
        }).catch(e => console.error('[RC Web] Import Error:', e));
      }
    }
  }, [isNative, user]);

  // ── Pago con Google Play (Android Nativo - RevenueCat) ──────────────────────
  const handleGooglePlay = async (planId) => {
    setLoading(`gplay_${planId}`);
    setError('');
    try {
      if (!isNative) throw new Error(t('pricing.android_only') || "Añadido solo para compilar en Android.");
      const { Purchases } = await import('@revenuecat/purchases-capacitor');
      
      // Si RevenueCat no está inicializado o no hay paquetes, lanza advertencia CEO
      if (!rcOfferings) {
        throw new Error(t('pricing.revcat_error'));
      }

      // Buscar el package equivalente al planId
      const targetPackage = rcOfferings.find(pkg => pkg.identifier === planId);
      if (!targetPackage) {
        throw new Error(`SKU faltante. Crea el producto "${planId}" en Google Play Console > In-App Products.`);
      }

      const { customerInfo } = await Purchases.purchasePackage({ aPackage: targetPackage });
      if (customerInfo) {
        // La compra nativa fue exitosa. Firebase Webhook se encarga del DB aut.
        setError(t('pricing.success'));
      }
    } catch (e) {
      if (e.code === 'PURCHASE_CANCELLED') return; // Usuario canceló normal
      setError(e.message || t('pricing.google_play_error') || "Error procesando el pago en Google Play");
    } finally {
      setLoading(null);
    }
  };

  return (
    <div
      style={{
        position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        zIndex: 1000, padding: 16, backdropFilter: 'blur(8px)',
      }}
      onClick={e => e.target === e.currentTarget && onClose()}
    >
      <div style={{
        background: '#0d1117', border: '1px solid rgba(255,255,255,0.08)',
        borderRadius: 20, width: '100%', maxWidth: cryptoData ? 420 : 1000,
        maxHeight: '90vh', overflow: 'auto', padding: 28, position: 'relative',
        boxShadow: '0 32px 80px rgba(0,0,0,0.6)',
        animation: 'zoomIn 0.22s cubic-bezier(.34,1.56,.64,1) both',
      }}>
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24 }}>
          <div>
            <h2 style={{ fontSize: 22, fontWeight: 900, color: '#fff', letterSpacing: '-0.02em' }}>
              💎 {t('pricing.title')}
            </h2>
            <p style={{ fontSize: 13, color: 'rgba(255,255,255,0.4)', marginTop: 4 }}>
              {t('pricing.subtitle')}
            </p>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.4)', cursor: 'pointer', padding: 4 }}>
            <X size={20} />
          </button>
        </div>

        {cryptoData ? (
          // ── Vista de QR USDT
          <>
            <div style={{ fontSize: 14, color: 'rgba(255,255,255,0.6)', textAlign: 'center', marginBottom: 16 }}>
              {t('pricing.qr.title')}
            </div>
            {cryptoData.isPersonal && (
              <div style={{
                background: 'rgba(59,130,246,0.1)', border: '1px solid rgba(59,130,246,0.2)',
                borderRadius: 8, padding: '10px 14px', marginBottom: 16,
                fontSize: 12, color: '#93c5fd', textAlign: 'center', lineHeight: 1.3
              }}>
                {lang === 'ru' 
                  ? 'Пожалуйста, отправьте точную сумму на указанный адрес в сети TRON (TRC-20). Оплата будет зачислена автоматически.'
                  : 'Por favor, envía la cantidad exacta a la dirección de la red TRON (TRC-20). El saldo se acreditará automáticamente.'}
              </div>
            )}
            <CryptoQR
              payAddress={cryptoData.payAddress}
              payAmount={cryptoData.payAmount}
              expiresAt={cryptoData.expiresAt}
              coins={SUBSCRIPTIONS[cryptoData.planId]?.coins || RECHARGES[cryptoData.planId]?.coins || 0}
              onClose={() => setCryptoData(null)}
              t={t}
            />
          </>
        ) : (
          // ── Vista de planes
          <>
            {error && (
              <div style={{
                background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.2)',
                borderRadius: 8, padding: '10px 14px', marginBottom: 16,
                fontSize: 12, color: '#f87171',
              }}>
                {error}
              </div>
            )}

            {/* Tabs */}
            <div style={{
              display: 'flex', gap: 8, marginBottom: 20,
              background: 'rgba(255,255,255,0.03)', borderRadius: 10, padding: 4
            }}>
              <button
                onClick={() => setActiveTab('subscriptions')}
                style={{
                  flex: 1, padding: '10px 14px', borderRadius: 8,
                  background: activeTab === 'subscriptions' ? '#22c55e' : 'none',
                  border: 'none', color: '#fff', fontWeight: 600, fontSize: 13,
                  cursor: 'pointer', transition: 'all 0.2s'
                }}
              >
                {t('pricing.tab.subscriptions')}
              </button>
              <button
                onClick={() => setActiveTab('recharges')}
                style={{
                  flex: 1, padding: '10px 14px', borderRadius: 8,
                  background: activeTab === 'recharges' ? '#22c55e' : 'none',
                  border: 'none', color: '#fff', fontWeight: 600, fontSize: 13,
                  cursor: 'pointer', transition: 'all 0.2s'
                }}
              >
                {t('pricing.tab.recharges')}
              </button>
            </div>

            <div className="pricing-grid">
              {Object.entries(activeTab === 'subscriptions' ? SUBSCRIPTIONS : RECHARGES).map(([planId, planInfo]) => {
                const coins = planInfo.coins;
                const price = activeTab === 'subscriptions' ? pricing.subscriptions[planId] : pricing.recharges[planId];
                const isPopular = planInfo.popular;
                const perSorteo = (price / coins).toFixed(2);
                const loadCard  = loading === `card_${planId}`;
                const loadCrypto = loading === `crypto_${planId}`;

                return (
                  <div
                    key={planId}
                    className="pricing-card"
                    style={{
                      background: isPopular
                        ? 'linear-gradient(135deg,rgba(34,197,94,0.12),rgba(34,197,94,0.04))'
                        : 'rgba(255,255,255,0.03)',
                      border: `1px solid ${isPopular ? 'rgba(34,197,94,0.3)' : 'rgba(255,255,255,0.07)'}`,
                      borderRadius: 14, padding: '18px 16px',
                      display: 'flex', flexDirection: 'column', gap: 12,
                      position: 'relative',
                    }}
                  >
                    {isPopular && (
                      <div style={{
                        position: 'absolute', top: -10, left: '50%', transform: 'translateX(-50%)',
                        background: 'linear-gradient(90deg,#22c55e,#16a34a)',
                        color: '#fff', fontSize: 9, fontWeight: 800, padding: '3px 10px',
                        borderRadius: 99, letterSpacing: '.06em', textTransform: 'uppercase',
                        whiteSpace: 'nowrap',
                        zIndex: 2,
                      }}>
                        {t('pricing.popular')}
                      </div>
                    )}

                    {activeTab === 'recharges' && DISCOUNTS[planId] > 0 && (
                      <div style={{
                        position: 'absolute', top: 10, right: 10,
                        background: 'rgba(239, 68, 68, 0.15)',
                        border: '1px solid rgba(239, 68, 68, 0.3)',
                        color: '#ef4444', fontSize: 10, fontWeight: 700, padding: '2px 6px',
                        borderRadius: 6,
                        zIndex: 2,
                      }}>
                        -{DISCOUNTS[planId]}%
                      </div>
                    )}

                    {/* Logo/Image Asset */}
                    <div style={{ display: 'flex', justifyContent: 'center', margin: '4px 0 12px 0' }}>
                      <img 
                        src={PLAN_LOGOS[planId]} 
                        alt={LABELS[planId]} 
                        style={{ height: 80, objectFit: 'contain', display: 'block' }} 
                      />
                    </div>

                    {/* Plan name + coins */}
                    <div>
                      <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.5)', fontWeight: 600 }}>
                        {t(`pricing.${planId}.title`) || LABELS[planId]}
                      </div>
                      <div style={{ fontSize: 26, fontWeight: 900, color: '#fff', lineHeight: 1.1, marginTop: 2 }}>
                        {coins} <span style={{ fontSize: 16 }}>💎</span>
                      </div>
                      {activeTab === 'subscriptions' ? (
                        <div style={{ fontSize: 11, color: '#a78bfa', fontWeight: 600, marginTop: 4 }}>
                          {t('pricing.post_limit').replace('{limit}', planInfo.limit)}
                        </div>
                      ) : (
                        <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.3)', marginTop: 2 }}>
                          {pricing.symbol}{perSorteo} {pricing.currency} {t('pricing.per_draw')}
                        </div>
                      )}
                    </div>

                    {/* Price */}
                    <div style={{ fontSize: 22, fontWeight: 900, color: isPopular ? '#4ade80' : '#e6edf3' }}>
                      {pricing.symbol}{price}
                      <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.4)', fontWeight: 400 }}>
                        {activeTab === 'subscriptions' ? `/${t('pricing.mo')}` : ` ${pricing.currency}`}
                      </span>
                    </div>

                    {/* Specs list for subscriptions */}
                    {activeTab === 'subscriptions' && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, margin: '8px 0' }}>
                        {(PLAN_DETAILS[lang]?.[planId] || PLAN_DETAILS.es[planId] || []).map((spec, idx) => (
                          <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <Check size={12} style={{ color: '#22c55e', flexShrink: 0 }} />
                            <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.7)', lineHeight: 1.2 }}>
                              {spec}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Botones/Actions pushed to the bottom */}
                    <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {isNative ? (
                        <button
                          onClick={() => handleGooglePlay(planId)}
                          disabled={!!loading}
                          style={{
                            background: isPopular
                              ? 'linear-gradient(135deg,#3b82f6,#2563eb)'
                              : 'linear-gradient(135deg,rgba(255,255,255,0.1),rgba(255,255,255,0.02))',
                            border: isPopular ? 'none' : '1px solid rgba(255,255,255,0.12)', 
                            borderRadius: 10,
                            color: '#fff', fontWeight: 600, fontSize: 13,
                            padding: '10px 0', cursor: loading ? 'not-allowed' : 'pointer',
                            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                            opacity: loading && loading !== `gplay_${planId}` ? 0.4 : 1,
                            transition: 'all 0.2s ease',
                            backdropFilter: 'blur(8px)',
                            boxShadow: isPopular ? '0 8px 16px rgba(59,130,246,0.2)' : 'none',
                          }}
                        >
                          {loading === `gplay_${planId}`
                            ? <><Loader2 size={13} style={{ animation: 'spin 1s linear infinite' }} /> {t('pricing.btn.loading')}</>
                            : <><Zap size={13} /> {t('pricing.btn.inapp')}</>
                          }
                        </button>
                      ) : (
                        <>
                          {/* Botón tarjeta web */}
                          {region !== 'ru' && (
                            <button
                              onClick={() => handleStripe(planId)}
                              disabled={!!loading}
                              style={{
                                background: isPopular
                                  ? 'linear-gradient(135deg,#22c55e,#16a34a)'
                                  : 'rgba(255,255,255,0.08)',
                                border: 'none', borderRadius: 8,
                                color: '#fff', fontWeight: 700, fontSize: 12,
                                padding: '8px 0', cursor: loading ? 'not-allowed' : 'pointer',
                                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5,
                                opacity: loading && !loadCard ? 0.4 : 1,
                                transition: 'opacity 0.2s',
                              }}
                            >
                              {loadCard
                                ? <><Loader2 size={13} style={{ animation: 'spin 1s linear infinite' }} /> {t('pricing.btn.loading')}</>
                                : <><Zap size={13} /> {t('pricing.btn.card')}</>
                              }
                            </button>
                          )}

                          {/* Botón USDT web */}
                          <button
                            onClick={() => handlePersonalCrypto(planId)}
                            disabled={!!loading}
                            style={{
                              background: 'rgba(105,201,208,0.08)',
                              border: '1px solid rgba(105,201,208,0.2)',
                              borderRadius: 8, color: '#69c9d0',
                              fontWeight: 600, fontSize: 11,
                              padding: '6px 0', cursor: loading ? 'not-allowed' : 'pointer',
                              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5,
                              opacity: loading && !loadCrypto ? 0.4 : 1,
                              transition: 'opacity 0.2s',
                            }}
                          >
                            {loadCrypto
                              ? <><Loader2 size={12} style={{ animation: 'spin 1s linear infinite' }} /> {t('pricing.btn.loading')}</>
                              : <>₮ {t('pricing.btn.crypto')}</>
                            }
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Footer */}
            <div style={{
              marginTop: 20, padding: '12px 16px',
              background: 'rgba(255,255,255,0.02)', borderRadius: 10,
              display: 'flex', gap: 20, flexWrap: 'wrap', justifyContent: 'center',
            }}>
              {isNative ? [
                t('pricing.feature.inapp'),
                t('pricing.feature.no_expire'),
                t('pricing.feature.no_sub'),
              ].map(item => (
                <span key={item} style={{ fontSize: 11, color: 'rgba(255,255,255,0.3)' }}>{item}</span>
              )) : [
                t('pricing.feature.no_expire'),
                t('pricing.feature.no_sub'),
              ].map(item => (
                <span key={item} style={{ fontSize: 11, color: 'rgba(255,255,255,0.3)' }}>{item}</span>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
