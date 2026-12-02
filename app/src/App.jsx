import React, { useState, useEffect, useCallback, useRef } from 'react';
import WinnerCard from './components/WinnerCard';
import DOMPurify from 'dompurify';
import { CinematicDrawEngine } from './components/CinematicDrawEngine';
import DrawTestModal from './components/DrawTestModal.jsx';
import { ParticleBackground, MatrixSpin, SlotMachineSpin, GlassSpin, SportsSpin, NeonSpin, GoldSpin } from './components/ThemeEngines';
import {
  Instagram, Music, LogOut, Loader2, Zap, CheckCircle2,
  ArrowRight, ExternalLink, AlertTriangle, Sparkles, Settings,
  BrainCircuit, RefreshCcw, ChevronDown, X, Copy, Check, Clock,
  Users, MessageSquare, Shuffle, Trophy, Info, Image, Facebook, Twitter, BookOpen, Video, Play, Crown
} from 'lucide-react';
import PricingModal from './components/PricingModal.jsx';
import { useTranslation } from './i18n.jsx';
import { GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { doc, getDoc, setDoc, query, collection, where, getDocs, limit } from 'firebase/firestore';
import { db, auth, secureFetch } from './firebase.js';
import { Share } from '@capacitor/share';
import { Capacitor } from '@capacitor/core';
import CertificateRoute from './CertificateRoute.jsx';
import { PrivacyPolicy, TermsOfService } from './components/LegalPages.jsx';
import SEOLandingPage from './components/LandingPage.jsx';
import { playPulse, playHighTechBeep, playCasinoTick } from './audioFX.js';
import TermsModal from './components/TermsModal.jsx';
import SettingsModal from './components/SettingsModal.jsx';
import LanguageSelectorDropdown from './components/LanguageSelectorDropdown.jsx';
import BlogView from './components/BlogView.jsx';




// ─── Cloud Functions URL ──────────────────────────────────────────────────────
// En desarrollo local: usa el emulador de Firebase Functions
// En producción: URL real del proyecto Firebase
const CF_BASE = import.meta.env.VITE_CF_BASE
  || 'https://us-central1-fairdrawapp.cloudfunctions.net';

// Unused legacy encryption helper removed to satisfy security audit (V-01)

function detectPlatform(url) {
  if (/(instagram\.com|instagr\.am)\/(p|reel|reels|tv)\//i.test(url)) return 'instagram';
  if (/(tiktok\.com\/@.+\/video\/|vt\.tiktok\.com\/|vm\.tiktok\.com\/|tiktok\.com\/t\/)/i.test(url)) return 'tiktok';
  return null;
}

// [9] Validación de URL compartida desde Android SEND intent
// Previene XSS si una app maliciosa envía URLs arbitrarias al WebView.
const ALLOWED_SHARE_DOMAINS = ['instagram.com', 'tiktok.com', 'instagr.am', 'vm.tiktok.com', 'vt.tiktok.com'];
function isValidShareUrl(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    return ALLOWED_SHARE_DOMAINS.some(d => host === d || host.endsWith('.' + d));
  } catch { return false; }
}

function calculateAICoins(totalComments) {
  if (!totalComments || totalComments <= 2000) return 1;
  if (totalComments <= 5000) return 4;
  if (totalComments <= 15000) return 8;
  if (totalComments <= 30000) return 15;
  if (totalComments <= 50000) return 22;
  const extraAbove50k = totalComments - 50000;
  const blocks = Math.ceil(extraAbove50k / 10000);
  return 22 + (blocks * 8);
}

function hasActiveSubscription(u) {
  if (!u) return false;
  const plan = u.plan;
  if (!plan || plan === 'none') return false;
  const plans = ['rookie', 'player', 'pro_sub', 'star', 'legend'];
  if (!plans.includes(plan)) return false;
  
  if (u.planExpiresAt) {
    const expires = u.planExpiresAt.toMillis ? u.planExpiresAt.toMillis() : new Date(u.planExpiresAt).getTime();
    if (expires < Date.now()) return false;
  }
  return true;
}

function getPlanCommentLimit(plan) {
  switch (plan) {
    case 'rookie': return 300;
    case 'player': return 2000;
    case 'pro_sub': return 5000;
    case 'star': return 15000;
    case 'legend': return 50000;
    default: return 0;
  }
}

function calculateExtraCoins(totalComments) {
  if (!totalComments || totalComments <= 2000) return 0;
  if (totalComments <= 5000) return 2;
  if (totalComments <= 15000) return 5;
  if (totalComments <= 30000) return 9;
  if (totalComments <= 50000) return 14;
  const extraAbove50k = totalComments - 50000;
  const blocks = Math.ceil(extraAbove50k / 10000);
  return 14 + (blocks * 5);
}

function getStandardCost(user, totalComments) {
  if (user?.isAdmin) return 0;
  const isSubscribed = hasActiveSubscription(user);
  if (isSubscribed && totalComments <= getPlanCommentLimit(user.plan)) {
    return 0;
  }
  return 1 + calculateExtraCoins(totalComments);
}

const renderSafeTranslation = (text) => {
  if (!text) return '';
  const regex = /(<strong>.*?<\/strong>|<code>.*?<\/code>)/g;
  const parts = text.split(regex);
  return parts.map((part, idx) => {
    if (part.startsWith('<strong>') && part.endsWith('</strong>')) {
      return <strong key={idx}>{part.slice(8, -9)}</strong>;
    }
    if (part.startsWith('<code>') && part.endsWith('</code>')) {
      return <code key={idx}>{part.slice(6, -7)}</code>;
    }
    return part;
  });
};


// ─── scrapeComments — llama al Cloud Function (token seguro en el servidor) ───
async function scrapeComments(url, platform, firebaseIdToken, onProgress = () => {}, language = 'es', force = false, existingRunId = null) {
  let runId = existingRunId;

  if (!runId) {
    console.log(`[CF] Iniciando extracción vía Cloud Function para: ${url} (force: ${force})`);

    // 1. Pedir al Cloud Function que inicie el run en Apify (token nunca sale al frontend)
    const startResp = await secureFetch(`${CF_BASE}/extractComments`, {
      method: 'POST',
      body: JSON.stringify({ url, language, force }),
    });

    if (!startResp.ok) {
      const errBody = await startResp.json().catch(() => ({}));
      if (startResp.status === 409) {
        const err = new Error('already_running');
        err.activeRunId = errBody.activeRunId;
        throw err;
      }
      if (startResp.status === 503) throw new Error('NO_SESSIONS_AVAILABLE');
      if (startResp.status === 402) throw new Error('INSUFFICIENT_COINS');
      if (startResp.status === 401) throw new Error('no_token');
      if (startResp.status === 403) throw new Error('NO_SUBSCRIPTION');
      throw new Error(`Cloud Function error ${startResp.status}: ${errBody.error || startResp.statusText}`);
    }

    const startData = await startResp.json();
    runId = startData.runId;
  }

  if (!runId) throw new Error('Cloud Function no retornó runId');
  console.log(`[CF] Re-acoplándose o iniciando run: ${runId}`);

  // 2. Polling de estado — Mediante Cloud Function proxy para mayor seguridad (evita 403 de Apify)
  let status   = 'RUNNING';
  let attempts = 0;
  while (status === 'RUNNING' || status === 'READY' || status === 'CREATED') {
    await new Promise(r => setTimeout(r, 4000));
    const poll = await secureFetch(`${CF_BASE}/checkApifyStatus`, {
      method: 'POST',
      body: JSON.stringify({ runId })
    });
    const body = await poll.json();

    // Check for pending user confirmation
    if (body?.dbStatus === 'pending_confirmation') {
      return {
        status: 'PENDING_CONFIRMATION',
        runId,
        totalComments: body.totalComments,
        estimatedComments: body.estimatedComments,
        requiredCoins: body.requiredCoins,
        extraCoins: body.extraCoins
      };
    }

    if (body?.dbError === 'insufficient_coins' || (body?.dbStatus === 'failed' && body?.dbError === 'insufficient_coins')) {
      throw new Error('INSUFFICIENT_COINS');
    }

    if (body?.dbError === 'massive_draw_detected' || (body?.dbStatus === 'failed' && body?.dbError === 'massive_draw_detected')) {
      throw new Error('MASSIVE_DRAW_DETECTED');
    }

    if (body?.dbStatus === 'failed') {
      throw new Error(`ApifyFailed:${runId}:failed`);
    }

    status = body?.data?.status || 'FAILED';
    const count = body?.extractedCount || body?.data?.stats?.itemCount || 0;
    const estTotal = body?.totalComments || body?.estimatedComments || 0;
    onProgress(count, estTotal);
    if (++attempts > 600) throw new Error('Tiempo de espera agotado (>40 min)');
  }

  if (status !== 'SUCCEEDED') {
    throw new Error(`ApifyFailed:${runId}:${status}`);
  }

  // 3. Obtener resultados vía Cloud Function (el token Apify nunca sale al frontend)
  const resultsResp = await secureFetch(`${CF_BASE}/getResults`, {
    method: 'POST',
    body: JSON.stringify({ runId }),
  });

  if (!resultsResp.ok) {
    const errBody = await resultsResp.json().catch(() => ({}));
    if (errBody.error === 'empty' || (errBody.error && errBody.error.includes('No se encontraron'))) throw new Error('empty');
    throw new Error(`getResults error ${resultsResp.status}: ${errBody.error || resultsResp.statusText}`);
  }

  const resultData = await resultsResp.json();
  const comments = resultData.comments;
  const creatorName = resultData.creatorName;
  const urlFromDb = resultData.url;
  if (!comments?.length) throw new Error('empty');

  return { comments, runId, creatorName, url: urlFromDb };
}


// Mock data removed - Premium only

// ─── UI Primitives ───────────────────────────────────────────────────────────
const Logo = ({ size = 32 }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
    <img
      src="/favicon.png"
      alt="FairDraw"
      style={{ width: size, height: size, objectFit: 'contain' }}
    />
    <span style={{ fontWeight: 900, fontSize: size * 0.65, letterSpacing: '-0.03em', color: '#fff', fontStyle: 'italic', textTransform: 'uppercase' }}>
      FairDraw
    </span>
  </div>
);

const Pill = ({ children, color = '#22c55e' }) => (
  <span style={{ background: color + '22', color, border: `1px solid ${color}44`, padding: '2px 10px', borderRadius: 99, fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
    {children}
  </span>
);

const Btn = ({ onClick, disabled, children, variant = 'primary', style: s = {} }) => {
  const base = { display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '13px 24px', borderRadius: 14, fontWeight: 800, fontSize: 14, border: 'none', cursor: disabled ? 'not-allowed' : 'pointer', transition: 'all 0.2s', opacity: disabled ? 0.5 : 1, ...s };
  const variants = {
    primary: { background: '#22c55e', color: '#000' },
    secondary: { background: 'rgba(255,255,255,0.08)', color: '#fff', border: '1px solid rgba(255,255,255,0.12)' },
    ghost: { background: 'transparent', color: 'rgba(255,255,255,0.5)', padding: '8px 12px' },
    danger: { background: 'rgba(239,68,68,0.15)', color: '#f87171', border: '1px solid rgba(239,68,68,0.3)' },
  };
  let variantStyle;
  switch (variant) {
    case 'primary': variantStyle = variants.primary; break;
    case 'secondary': variantStyle = variants.secondary; break;
    case 'ghost': variantStyle = variants.ghost; break;
    case 'danger': variantStyle = variants.danger; break;
    default: variantStyle = variants.primary;
  }
  return <button onClick={disabled ? undefined : onClick} style={{ ...base, ...variantStyle }}>{children}</button>;
};

const Card = ({ children, style: s = {} }) => (
  <div style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 20, padding: 24, ...s }}>
    {children}
  </div>
);


// ─── Landing Page ─────────────────────────────────────────────────────────────
const LandingPage = ({ onGoogleLogin, isLoading }) => {
  const { t, setLang, lang } = useTranslation();

  return (
  <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
    {/* Nav */}
    <nav className="landing-nav" style={{ padding: '20px 40px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
      <Logo size={52} />
      <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
        <select 
          value={lang} 
          onChange={e => setLang(e.target.value)}
          style={{ background: 'transparent', border: 'none', color: 'rgba(255,255,255,0.4)', outline: 'none', cursor: 'pointer', fontSize: 13, marginRight: 8 }}>
          <option value="es" style={{ background: '#111' }}>ES</option>
          <option value="en" style={{ background: '#111' }}>EN</option>
          <option value="pt" style={{ background: '#111' }}>PT</option>
          <option value="ru" style={{ background: '#111' }}>RU</option>
          <option value="ar" style={{ background: '#111' }}>AR</option>
        </select>
      </div>
    </nav>

    {/* Hero */}
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '80px 24px', textAlign: 'center' }}>
      <Pill color="#fbbf24">PRO</Pill>
      <h1 className="hero-title" style={{ fontSize: 'clamp(2.5rem, 6vw, 4.5rem)', fontWeight: 900, color: '#fff', letterSpacing: '-0.04em', lineHeight: 1.1, marginTop: 24, marginBottom: 20 }}>
        {t('landing.title')} {' '}
        <span style={{ background: 'linear-gradient(135deg, #4ade80, #22d3ee)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
          {t('landing.platforms')}
        </span>
      </h1>
      <p className="hero-subtitle" style={{ color: 'rgba(255,255,255,0.55)', fontSize: 'clamp(1rem, 2vw, 1.2rem)', maxWidth: 520, lineHeight: 1.7, marginBottom: 40 }}>
        {t('landing.subtitle')}
      </p>

      {/* CTA */}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', justifyContent: 'center' }}>
        <Btn onClick={onGoogleLogin} disabled={isLoading} style={{ fontSize: 16, padding: '16px 32px' }}>
          {isLoading ? <Loader2 size={18} className="spin" /> : <><span>🚀</span> {t('nav.login')}</>}
        </Btn>
      </div>

      {/* How it works */}
      <div style={{ display: 'flex', gap: 16, marginTop: 80, flexWrap: 'wrap', justifyContent: 'center', maxWidth: 800, width: '100%' }}>
        {[
          { icon: '🔗', title: t('landing.step1.title'), desc: t('landing.step1.desc') },
          { icon: '💬', title: t('landing.step2.title'), desc: t('landing.step2.desc') },
          { icon: '🎰', title: t('landing.step3.title'), desc: t('landing.step3.desc') },
        ].map((s, i) => (
          <div key={i} style={{ flex: '1 1 200px', background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 20, padding: 24, textAlign: 'left' }}>
            <div style={{ fontSize: 32, marginBottom: 12 }}>{s.icon}</div>
            <h3 style={{ color: '#fff', fontWeight: 800, fontSize: 16, marginBottom: 6 }}>{s.title}</h3>
            <p style={{ color: 'rgba(255,255,255,0.5)', fontSize: 13, lineHeight: 1.5 }}>{s.desc}</p>
          </div>
        ))}
      </div>

      <p style={{ color: 'rgba(255,255,255,0.2)', fontSize: 11, marginTop: 48, display: 'flex', gap: 12, alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap' }}>
        <span>{t('landing.footer')}</span>
        <span>•</span>
        <a href="/?page=privacy" style={{ color: 'rgba(255,255,255,0.4)', textDecoration: 'none' }}>{t('nav.privacy')}</a>
        <span>•</span>
        <a href="/?page=terms" style={{ color: 'rgba(255,255,255,0.4)', textDecoration: 'none' }}>{t('nav.terms')}</a>
        <span>•</span>
        <a 
          href="mailto:dev@fairdrawapp.com" 
          onClick={(e) => {
            navigator.clipboard.writeText('dev@fairdrawapp.com').catch(() => {});
            alert(t('support.copied') || 'Support email (dev@fairdrawapp.com) copied to clipboard!');
          }}
          style={{ color: 'rgba(255,255,255,0.4)', textDecoration: 'none' }}
        >
          {t('nav.support')}
        </a>
      </p>
    </div>

    {/* CTA Nativa para Web */}
    {!window.Capacitor?.isNativePlatform() && (
      <a href="https://play.google.com/store/apps/details?id=com.fairdrawapp.app" target="_blank" rel="noreferrer" style={{ position: 'fixed', bottom: 0, left: 0, right: 0, background: '#22c55e', color: '#000', padding: 14, textAlign: 'center', fontWeight: 800, textDecoration: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, zIndex: 50, boxShadow: '0 -10px 40px rgba(34,197,94,0.2)' }}>
        Aplicación Oficial Disponible en Google Play <ArrowRight size={18} />
      </a>
    )}
  </div>
  );
};

const statusTranslations = {
  completed: { es: 'Completado', en: 'Completed', pt: 'Concluído', ru: 'Завершено', ar: 'مكتمل' },
  pending_confirmation: { es: 'Pendiente', en: 'Pending', pt: 'Pendente', ru: 'В ожидании', ar: 'معلق' },
  running: { es: 'Procesando', en: 'Processing', pt: 'Processando', ru: 'В процессе', ar: 'جاري المعالجة' },
  failed: { es: 'Fallido', en: 'Failed', pt: 'Falhou', ru: 'Ошибка', ar: 'فشل' },
  refunded: { es: 'Reembolsado', en: 'Refunded', pt: 'Reembolsado', ru: 'Возвращено', ar: 'مسترد' }
};

const statusStyles = {
  completed: { bg: 'rgba(34,197,94,0.12)', color: '#4ade80' },
  refunded: { bg: 'rgba(245,158,11,0.12)', color: '#fbbf24' },
  pending_confirmation: { bg: 'rgba(56,189,248,0.12)', color: '#38bdf8' },
  running: { bg: 'rgba(45,212,240,0.12)', color: '#2dd4f0' },
  failed: { bg: 'rgba(239,68,68,0.12)', color: '#f87171' }
};

const HistoryScreen = ({ user, onBack }) => {
  const { t, lang } = useTranslation();
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    secureFetch(`${CF_BASE}/getUserSorteos?limit=50`)
      .then(resp => {
        if (!resp.ok) throw new Error(`HTTP error ${resp.status}`);
        return resp.json();
      })
      .then(data => {
        if (!active) return;
        setHistory(data.sorteos || []);
        setLoading(false);
      })
      .catch(err => {
        console.error('[HistoryScreen] Error fetching history:', err);
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [user.uid]);

  const getStatusLabel = (status) => {
    const currentLang = lang || 'es';
    const cleanStatus = status || 'running';
    return statusTranslations[cleanStatus]?.[currentLang] || statusTranslations[cleanStatus]?.en || cleanStatus;
  };

  const getStatusStyle = (status) => {
    const cleanStatus = status || 'running';
    return statusStyles[cleanStatus] || { bg: 'rgba(255,255,255,0.08)', color: 'rgba(255,255,255,0.5)' };
  };

  const formatHistoryDate = (dateVal) => {
    if (!dateVal) return t('history.pending') || 'Pendiente';
    
    // Si es un Timestamp de Firestore (tiene toDate)
    if (typeof dateVal.toDate === 'function') {
      try {
        return dateVal.toDate().toLocaleDateString();
      } catch (e) {
        console.warn('Error calling toDate on startedAt:', e);
      }
    }
    
    // Si es un objeto Timestamp con .seconds o ._seconds
    if (typeof dateVal === 'object' && dateVal !== null) {
      const seconds = dateVal.seconds !== undefined ? dateVal.seconds : dateVal._seconds;
      if (seconds !== undefined) {
        return new Date(seconds * 1000).toLocaleDateString();
      }
    }
    
    // Si es un string o un número (timestamp en ms)
    const d = new Date(dateVal);
    if (!isNaN(d.getTime())) {
      return d.toLocaleDateString();
    }
    
    // Fallback seguro en caso de cualquier error
    return t('history.pending') || 'Pendiente';
  };

  return (
    <div style={{ maxWidth: 640, margin: '0 auto', padding: '60px 24px 100px 24px', width: '100%', boxSizing: 'border-box' }}>
      <button onClick={onBack} style={{ background: 'none', border: 'none', color: '#4ade80', display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', marginBottom: 24, fontSize: 14, fontWeight: 700 }}><ArrowRight style={{ transform: 'rotate(180deg)' }} size={16} /> {t('nav.back') || 'Volver'}</button>
      <h2 style={{ color: '#fff', fontWeight: 900, fontSize: 28, marginBottom: 24 }}>{t('history.title')}</h2>
      
      {loading ? (
        <div style={{ padding: 40, textAlign: 'center' }}><Loader2 size={30} color="#22c55e" className="spin" style={{ margin: '0 auto' }} /></div>
      ) : history.length === 0 ? (
        <p style={{ color: 'rgba(255,255,255,0.4)', textAlign: 'center', marginTop: 40 }}>{t('history.empty')}</p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {history.map((item, idx) => {
            const date = formatHistoryDate(item.startedAt);
            const Icon = item.platform === 'instagram' ? Instagram : Music;
            const color = item.platform === 'instagram' ? '#e1306c' : '#2dd4f0';
            const badgeStyle = getStatusStyle(item.status);
            return (
              <div 
                key={item.id} 
                className="premium-card hover-scale reveal-anim"
                style={{ 
                  animationDelay: `${idx * 0.05}s`,
                  padding: '16px 20px', 
                  display: 'flex', 
                  alignItems: 'center', 
                  gap: 16,
                  background: 'rgba(255, 255, 255, 0.03)',
                  width: '100%',
                  maxWidth: '100%',
                  boxSizing: 'border-box',
                  overflow: 'hidden'
                }}
              >
                <div style={{ 
                  width: 40, 
                  height: 40, 
                  borderRadius: '50%', 
                  background: `${color}15`, 
                  color: color, 
                  display: 'flex', 
                  alignItems: 'center', 
                  justifyContent: 'center', 
                  flexShrink: 0
                }}>
                  <Icon size={18} />
                </div>
                <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, width: '100%' }}>
                    <p style={{ color: '#fff', fontWeight: 800, fontSize: 15, wordBreak: 'break-word', flex: 1, minWidth: 0, margin: 0 }}>
                      {item.winners && item.winners.length > 0 
                        ? item.winners.map(w => typeof w === 'string' ? `@${w}` : `@${w.user || w.username || 'unknown'}`).join(', ') 
                        : (item.winnerUsername ? `@${item.winnerUsername}` : <span style={{ opacity: 0.4 }}>{t('history.no_winner')}</span>)}
                    </p>
                    <span style={{ 
                      fontSize: 10, 
                      fontWeight: 800, 
                      textTransform: 'uppercase', 
                      padding: '3px 8px', 
                      borderRadius: 6,
                      background: badgeStyle.bg,
                      color: badgeStyle.color,
                      flexShrink: 0
                    }}>
                      {getStatusLabel(item.status)}
                    </span>
                  </div>
                  
                  <a 
                    href={item.certUrl ? `https://fairdrawapp.web.app/cert/${item.id}` : item.url} 
                    target="_blank" 
                    rel="noreferrer" 
                    style={{ 
                      color: '#38bdf8', 
                      fontSize: 12, 
                      whiteSpace: 'nowrap', 
                      overflow: 'hidden', 
                      textOverflow: 'ellipsis', 
                      textDecoration: 'none',
                      display: 'block',
                      maxWidth: '100%'
                    }}
                  >
                    {item.certUrl ? t('history.view_cert') : (item.url ? item.url.split('?')[0] : '')}
                  </a>
                  
                  <p style={{ color: 'rgba(255,255,255,0.3)', fontSize: 11, marginTop: 2, margin: 0 }}>{date}</p>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  );
};

const LOCAL_AI_TIPS = {
  es: [
    "Usa criterios claros en tu sorteo con IA para que el motor pueda identificar de forma precisa el mejor comentario.",
    "¿Quieres aumentar la interacción? Prueba a pedir respuestas creativas y sortear con IA.",
    "Los sorteos con IA analizan el sentimiento y la originalidad del comentario, premiando a tus seguidores más dedicados.",
    "Puedes combinar filtros de palabras clave y menciones antes de elegir al ganador con la IA de FairDraw.",
    "¡Anuncia la fecha y hora del sorteo con antelación para maximizar el número de participantes activos!",
    "Los sorteos con preguntas abiertas generan un 150% más de comentarios valiosos en tus posts.",
    "Usa la IA de FairDraw para detectar cuentas sospechosas de spam o bots automáticamente.",
    "La transparencia es clave: comparte el enlace de tu certificado de validez de FairDraw con tu comunidad.",
    "¿Sabías que los sorteos los fines de semana suelen recibir hasta un 30% más de participación?",
    "Para sorteos rápidos de opinión, utiliza nuestro filtro de hashtags específicos.",
    "Anima a tus seguidores a etiquetar a amigos con intereses similares para un crecimiento orgánico.",
    "Premia la originalidad: nuestra IA puntúa más alto los comentarios detallados y genuinos.",
    "Evita sorteos demasiado complejos; cuantas más sencillas las reglas, mayor será la conversión.",
    "Utiliza el panel de historial para descargar las listas completas de participantes en formato Excel o CSV.",
    "Los sorteos de colaboración con otras marcas duplican el alcance de tu marca en menos de 48 horas.",
    "Configura un tiempo de cuenta regresiva emocionante en la pantalla de sorteo para enganchar a tu audiencia en vivo.",
    "Los comentarios con emojis también son analizados por la IA de FairDraw para medir el entusiasmo de tus fans.",
    "Nuestra IA ayuda a filtrar ganadores duplicados de manera estricta para garantizar que el juego sea justo.",
    "Mantén informada a tu audiencia subiendo historias sobre el proceso de selección de ganadores.",
    "Combina múltiples posts en un solo sorteo si tienes campañas de promoción cruzada activas."
  ],
  en: [
    "Use clear criteria in your AI giveaway so the engine can accurately identify the best comment.",
    "Want to boost engagement? Try asking for creative responses and drawing with AI.",
    "AI giveaways analyze comment sentiment and originality, rewarding your most dedicated followers.",
    "You can combine keyword and mention filters before choosing the winner with FairDraw AI.",
    "Announce the giveaway date and time in advance to maximize active participants!",
    "Giveaways with open-ended questions generate 150% more valuable comments on your posts.",
    "Use FairDraw AI to detect suspicious spam or bot accounts automatically.",
    "Transparency is key: share your FairDraw validity certificate link with your community.",
    "Did you know weekend giveaways tend to receive up to 30% more participation?",
    "For quick opinion giveaways, use our specific hashtag filter.",
    "Encourage your followers to tag friends with similar interests for organic growth.",
    "Reward originality: our AI scores detailed and genuine comments higher.",
    "Avoid overly complex giveaways; the simpler the rules, the higher the conversion.",
    "Use the history panel to download complete participant lists in Excel or CSV format.",
    "Collab giveaways with other brands double your brand reach in under 48 hours.",
    "Set an exciting countdown duration on the raffle screen to engage your audience live.",
    "Comments with emojis are also analyzed by FairDraw AI to measure your fans' enthusiasm.",
    "Our AI helps filter duplicate winners strictly to ensure the game is fair.",
    "Keep your audience informed by posting stories about the winner selection process.",
    "Combine multiple posts in a single giveaway if you have active cross-promotion campaigns."
  ],
  pt: [
    "Use critérios claros no seu sorteio com IA para que o motor identifique com precisão o melhor comentário.",
    "Quer aumentar o engajamento? Experimente pedir respostas criativas e sortear com IA.",
    "Sorteios com IA analisam o sentimento e a originalidade do comentário, premiando seus seguidores mais dedicados.",
    "Você pode combinar filtros de palavras-chave e menções antes de escolher o vencedor com a IA do FairDraw.",
    "Anuncie a data e hora do sorteio com antecedência para maximizar os participantes ativos!",
    "Sorteios com perguntas abertas geram 150% mais comentários valiosos em seus posts.",
    "Use a IA do FairDraw para detectar contas suspeitas de spam ou bots automaticamente.",
    "Transparência é a chave: compartilhe o link do seu certificado de validade do FairDraw com sua comunidade.",
    "Você sabia que sorteios nos fins de semana costumam receber até 30% mais de participação?",
    "Para sorteios de opinião rápidos, use nosso filtro de hashtag específico.",
    "Incentive seus seguidores a marcar amigos com interesses semelhantes para um crescimento orgânico.",
    "Premie a originalidade: nossa IA pontua mais alto os comentários detalhados e genuínos.",
    "Evite sorteios complexos; quanto mais simples as regras, maior será a conversão.",
    "Use o painel de histórico para baixar listas de participantes em formato Excel ou CSV.",
    "Sorteios de colaboração com outras marcas dobram o alcance de sua marca em menos de 48 horas.",
    "Configure uma contagem regressiva emocionante na tela do sorteio para engajar sua audiência ao vivo.",
    "Comentários com emojis também são analisados pela IA do FairDraw para medir o entusiasmo dos fãs.",
    "Nossa IA ajuda a filtrar vencedores duplicados estritamente para garantir que o jogo seja justo.",
    "Mantenha seu público informado postando stories sobre o processo de seleção de vencedores.",
    "Combine vários posts em um único sorteio se tiver campanhas de promoção cruzada ativas."
  ],
  ru: [
    "Используйте четкие критерии в розыгрыше с ИИ, чтобы мотор мог точно определить лучший комментарий.",
    "Хотите повысить вовлеченность? Попробуйте попросить творческие ответы и разыграть их с помощью ИИ.",
    "Розыгрыши с ИИ анализируют настроение и оригинальность комментариев, награждая ваших самых преданных подписчиков.",
    "Вы можете комбинировать фильтры ключевых слов и упоминаний перед выбором победителя с помощью ИИ FairDraw.",
    "Объявляйте дату и время розыгрыша заранее, чтобы максимизировать количество активных участников!",
    "Розыгрыши с открытыми вопросами привлекают на 150% больше ценных комментариев к вашим постам.",
    "Используйте ИИ FairDraw для автоматического обнаружения спама или подозрительных бот-аккаунтов.",
    "Прозрачность имеет решающее значение: поделитесь ссылкой на сертификат валидности FairDraw со своей аудиторией.",
    "Знаете ли вы, что розыгрыши по выходным обычно привлекают до 30% больше участников?",
    "Для быстрых тематических розыгрышей используйте наш специальный фильтр хэштегов.",
    "Предложите подписчикам отмечать друзей с похожими интересами для органического роста.",
    "Поощряйте оригинальность: наш ИИ оценивает подробные и искренние комментарии выше.",
    "Избегайте слишком сложных розыгрышей; чем проще правила, тем выше конверсия.",
    "Используйте панель истории для загрузки полных списков участников в формате Excel или CSV.",
    "Совместные розыгрыши с другими брендами удваивают охват вашего бренда менее чем за 48 часов.",
    "Настройте захватывающий обратный отсчет на экране розыгрыша, чтобы удержать внимание живой аудитории.",
    "Комментарии со смайликами также анализируются ИИ FairDraw для оценки вовлеченности подписчиков.",
    "Наш ИИ помогает строго фильтовать дубликаты участников, гарантируя честность игры.",
    "Держите аудиторию в курсе, публикуя истории о процессе выбора победителя.",
    "Объединяйте несколько постов в один розыгрыш, если у вас активны совместные промо-кампании."
  ],
  ar: [
    "استخدم معايير واضحة في سحب الذكاء الاصطناعي لكي يتمكن المحرك من تحديد أفضل تعليق بدقة.",
    "هل تريد زيادة التفاعل؟ جرب طلب إجابات إبداعية وإجراء السحب بالذكاء الاصطناعي.",
    "تحلل سحوبات الذكاء الاصطناعي مشاعر التعليق وأصالته، مما يكافئ متابعيك الأكثر تفانياً.",
    "يمكنك دمج فلاتر الكلمات المفتاحية والإشارات قبل اختيار الفائز باستخدام الذكاء الاصطناعي.",
    "أعلن عن تاريخ ووقت السحب مسبقاً لزيادة عدد المشاركين النشطين إلى أقصى حد!",
    "تولد السحوبات ذات الأسئلة المفتوحة تعليقات قيمة أكثر بنسبة 150% على منشوراتك.",
    "استخدم ذكاء FairDraw الاصطناعي لاكتشاف الحسابات العشوائية أو البوتات المشبوهة تلقائياً.",
    "الشفافية هي المفتاح: شارك رابط شهادة صلاحية FairDraw مع مجتمعك.",
    "هل تعلم أن السحوبات في عطلة نهاية الأسبوع تتلقى عادة مشاركة أكبر بنسبة تصل إلى 30%؟",
    "بالنسبة لسحوبات الآراء السريعة، استخدم فلتر الهاشتاج المخصص لدينا.",
    "شجع متابعيك على الإشارة إلى أصدقاء لديهم اهتمامات مشابهة لتحقيق نمو طبيعي.",
    "كافئ الأصالة: يسجل ذكاؤنا الاصطناعي التعليقات المفصلة والحقيقية بنقاط أعلى.",
    "تجنب السحوبات المعقدة للغاية؛ فكلما كانت القواعد أبسط، زاد معدل التحويل.",
    "استخدم لوحة السجل لتنزيل قوائم المشاركين الكاملة بتنسيق Excel أو CSV.",
    "تضاعف سحوبات التعاون مع العلامات التجارية الأخرى مدى وصول علامتك التجارية في أقل من 48 ساعة.",
    "قم بتعيين مدة تنازلية مثيرة على شاشة السحب لجذب جمهورك مباشرة.",
    "يتم أيضاً تحليل التعليقات التي تحتوي على رموز تعبيرية بواسطة ذكاء FairDraw لقياس حماس معجبيك.",
    "يساعد ذكاؤنا الاصطناعي في تصفية الفائزين المكررين بصرامة لضمان عدالة اللعبة.",
    "أبقِ جمهورك على اطلاع بنشر قصص حول عملية اختيار الفائزين.",
    "اجمع بين منشورات متعددة في سحب واحد إذا كان لديك حملات ترويجية مشتركة نشطة."
  ]
};

const URLInputScreen = ({ user, onBack, onExtract, initialUrl = '', onNavigateBlog, onOpenTestModal }) => {
    const { t, lang } = useTranslation();
    const [url, setUrl] = useState(initialUrl);
    const [selectedRange, setSelectedRange] = useState('30k'); // Default to 15k-30k (Ej: 20k)

    useEffect(() => {
        if (initialUrl) {
            setUrl(initialUrl);
        }
    }, [initialUrl]);

    const [platform, setPlatform] = useState(null);
    const [stats, setStats] = useState({ draws: '...', comments: '...', time: '...' });
    const [latestPosts, setLatestPosts] = useState([]);
    const [activeTip, setActiveTip] = useState('');

    useEffect(() => {
        const detect = (val) => {
            const low = val.toLowerCase();
            if (low.includes('instagram.com')) return 'instagram';
            if (low.includes('tiktok.com')) return 'tiktok';
            return null;
        };
        setPlatform(detect(url));
    }, [url]);

    useEffect(() => {
        if (!user?.uid) {
            setStats({ draws: 0, comments: 0, time: 0 });
            return;
        }
        secureFetch(`${CF_BASE}/getUserSorteos`)
            .then(resp => {
                if (!resp.ok) throw new Error(`HTTP error ${resp.status}`);
                return resp.json();
            })
            .then(data => {
                const list = data.sorteos || [];
                const draws = list.length;
                let totalComments = 0;
                list.forEach(item => { totalComments += (item.totalComments || 0); });
                setStats({
                    draws: draws,
                    comments: totalComments.toLocaleString(),
                    time: (draws * 15) + ' min' 
                });
            })
            .catch((e) => {
                console.warn("Stats fetch failed:", e);
                setStats({ draws: '0', comments: '0', time: '0' });
            });
    }, [user?.uid]);

    useEffect(() => {
        let isMounted = true;
        async function fetchLatestPosts() {
            try {
                const blogRef = collection(db, 'blog');
                const q = query(
                    blogRef,
                    where('language', '==', lang),
                    where('status', '==', 'published'),
                    limit(20)
                );
                const querySnap = await getDocs(q);
                if (isMounted) {
                    let fetched = querySnap.docs.map(d => ({ id: d.id, ...d.data() }));
                    
                    // Fallback to Spanish if no posts found in the requested language
                    if (fetched.length === 0 && lang !== 'es') {
                        const qFallback = query(
                            blogRef,
                            where('language', '==', 'es'),
                            where('status', '==', 'published'),
                            limit(20)
                        );
                        const fallbackSnap = await getDocs(qFallback);
                        fetched = fallbackSnap.docs.map(d => ({ id: d.id, ...d.data() }));
                    }

                    // Client-side sort by createdAt desc
                    fetched.sort((a, b) => {
                        const dateA = a.createdAt?.toDate ? a.createdAt.toDate() : new Date(a.createdAt || 0);
                        const dateB = b.createdAt?.toDate ? b.createdAt.toDate() : new Date(b.createdAt || 0);
                        return dateB - dateA;
                    });
                    setLatestPosts(fetched.slice(0, 3));
                }
            } catch (err) {
                console.warn('Error fetching latest blog posts:', err);
            }
        }
        fetchLatestPosts();
        return () => { isMounted = false; };
    }, [lang]);

    useEffect(() => {
        const tips = LOCAL_AI_TIPS[lang] || LOCAL_AI_TIPS.es;
        const randomTip = tips[Math.floor(Math.random() * tips.length)];
        setActiveTip(randomTip);
    }, [lang]);

    const handlePaste = async () => {
        try {
            const text = await navigator.clipboard.readText();
            if (text.includes('http')) setUrl(text);
        } catch (e) { console.warn("Clipboard access denied"); }
    };


    return (
        <div className="reveal-anim" style={{ minHeight: '90vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '40px 24px' }}>
            
            <div style={{ maxWidth: 1100, width: '100%' }}>
                {/* Header / Welcome */}
                <div style={{ marginBottom: 60, textAlign: 'center' }}>
                    <h2 style={{ fontSize: 'clamp(2rem, 5vw, 3.5rem)', fontWeight: 900, color: '#fff', marginBottom: 12, letterSpacing: '-0.04em' }}>
                        {t('dash.welcome').replace('{name}', user.name?.split(' ')?.[0] || 'Premium User')}
                    </h2>
                    <p style={{ color: 'rgba(255,255,255,0.4)', fontSize: 18, maxWidth: 600, margin: '0 auto' }}>
                        {t('dash.cta.desc')}
                    </p>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 380px), 1fr))', gap: 32, alignItems: 'stretch', marginBottom: 60 }}>
                    
                    {/* Main Input Card */}
                    <div className="premium-card glass-morphism url-input-card" style={{ position: 'relative', overflow: 'hidden', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
                        <div style={{ position: 'absolute', top: -20, right: -20, opacity: 0.05 }}>
                            <Sparkles size={200} color="#22c55e" />
                        </div>
                        
                        <h3 style={{ fontSize: 24, fontWeight: 900, color: '#fff', marginBottom: 32, display: 'flex', alignItems: 'center', gap: 12 }}>
                            < ArrowRight size={24} color="#22c55e" /> {t('dash.cta.title')}
                        </h3>
                        
                        <div className="reveal-anim" style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 12,
                            background: 'rgba(34, 197, 94, 0.08)',
                            border: '1px solid rgba(34, 197, 94, 0.25)',
                            borderRadius: 16,
                            padding: '12px 16px',
                            marginBottom: 24,
                            textAlign: 'start'
                        }}>
                            <span style={{ fontSize: 20 }}>💎</span>
                            <p style={{ color: 'rgba(255,255,255,0.9)', fontSize: 13, lineHeight: 1.5, margin: 0, fontWeight: 500 }}>
                                {t('url.cost_info')}
                            </p>
                        </div>
                        
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
                            <div style={{ position: 'relative' }}>
                                <input
                                    type="text"
                                    value={url}
                                    onChange={(e) => setUrl(e.target.value)}
                                    placeholder="https://..."
                                    style={{ width: '100%', background: 'rgba(0,0,0,0.3)', border: '2px solid rgba(255,255,255,0.1)', padding: platform ? '20px 56px 20px 24px' : '20px 24px', fontSize: 16, borderRadius: 20, color: '#fff', outline: 'none', boxSizing: 'border-box' }}
                                />
                                {platform && (
                                    <div style={{ position: 'absolute', right: 24, top: '50%', transform: 'translateY(-50%)', display: 'flex', gap: 10, alignItems: 'center' }}>
                                        {platform === 'instagram' ? <Instagram size={22} color="#e1306c" /> : <Music size={22} color="#2dd4f0" />}
                                    </div>
                                )}
                            </div>

                            {/* Dynamic Cost Estimator Widget */}
                            {(() => {
                                const ranges = [
                                    { id: '300', label: '< 300', planKey: 'estimator.plan.rookie', std: 1, ai: 1 },
                                    { id: '2k', label: '300 - 2k', planKey: 'estimator.plan.player', std: 1, ai: 1 },
                                    { id: '5k', label: '2k - 5k', planKey: 'estimator.plan.pro', std: 3, ai: 4 },
                                    { id: '15k', label: '5k - 15k', planKey: 'estimator.plan.star', std: 6, ai: 8 },
                                    { id: '30k', label: '15k - 30k', planKey: 'estimator.plan.legend', std: 10, ai: 15 },
                                    { id: '50k', label: '30k - 50k', planKey: 'estimator.plan.legend', std: 15, ai: 22 },
                                    { id: 'over50k', label: '> 50k', planKey: 'estimator.plan.none', std: 15, ai: 22 }
                                ];
                                const currentRange = ranges.find(r => r.id === selectedRange) || ranges[4];
                                const isNone = currentRange.planKey === 'estimator.plan.none';
                                return (
                                    <div className="reveal-anim" style={{
                                        width: '100%',
                                        background: 'linear-gradient(135deg, rgba(255, 255, 255, 0.03) 0%, rgba(255, 255, 255, 0.01) 100%)',
                                        backdropFilter: 'blur(16px)',
                                        WebkitBackdropFilter: 'blur(16px)',
                                        border: '1px solid rgba(255, 255, 255, 0.07)',
                                        borderRadius: 24,
                                        padding: '24px',
                                        textAlign: 'left',
                                        display: 'flex',
                                        flexDirection: 'column',
                                        gap: 20,
                                        boxSizing: 'border-box',
                                        boxShadow: '0 20px 40px rgba(0, 0, 0, 0.4), inset 0 1px 0 rgba(255, 255, 255, 0.05)',
                                        position: 'relative',
                                        overflow: 'hidden',
                                        marginTop: 4,
                                        marginBottom: 4
                                    }}>
                                        {/* Glow effect on the background */}
                                        <div style={{
                                            position: 'absolute',
                                            width: '120px',
                                            height: '120px',
                                            background: isNone ? 'rgba(239, 68, 68, 0.08)' : 'rgba(34, 197, 94, 0.05)',
                                            filter: 'blur(50px)',
                                            top: '-30px',
                                            right: '-30px',
                                            borderRadius: '50%',
                                            pointerEvents: 'none'
                                        }} />

                                        {/* Header */}
                                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                                                <div style={{
                                                    background: 'linear-gradient(135deg, #22c55e 0%, #10b981 100%)',
                                                    borderRadius: 10,
                                                    width: 28,
                                                    height: 28,
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    justifyContent: 'center',
                                                    boxShadow: '0 4px 12px rgba(34, 197, 94, 0.2)'
                                                }}>
                                                    <span style={{ fontSize: 13, filter: 'drop-shadow(0 1px 2px rgba(0,0,0,0.3))' }}>📊</span>
                                                </div>
                                                <span style={{ fontSize: 13, fontWeight: 800, color: 'rgba(255,255,255,0.9)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                                                    {t('estimator.title') || 'Calculadora de Sorteos'}
                                                </span>
                                            </div>
                                            
                                            <span style={{
                                                fontSize: 9,
                                                fontWeight: 800,
                                                background: 'rgba(255, 255, 255, 0.05)',
                                                color: 'rgba(255, 255, 255, 0.5)',
                                                padding: '3px 8px',
                                                borderRadius: 20,
                                                border: '1px solid rgba(255, 255, 255, 0.08)',
                                                textTransform: 'uppercase',
                                                letterSpacing: '0.05em'
                                            }}>
                                                API v2
                                            </span>
                                        </div>

                                        {/* Range Pills Selector */}
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                                            <span style={{ fontSize: 10, fontWeight: 700, color: 'rgba(255, 255, 255, 0.4)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 2 }}>
                                                {lang === 'es' ? 'Selecciona tamaño del sorteo:' : 'Select giveaway size:'}
                                            </span>
                                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(85px, 1fr))', gap: 8 }}>
                                                {ranges.map((r) => {
                                                    const isSelected = selectedRange === r.id;
                                                    return (
                                                        <button
                                                            key={r.id}
                                                            type="button"
                                                            onClick={() => setSelectedRange(r.id)}
                                                            style={{
                                                                padding: '8px 4px',
                                                                borderRadius: 12,
                                                                fontSize: 11,
                                                                fontWeight: 800,
                                                                border: isSelected 
                                                                    ? '1px solid rgba(34, 197, 94, 0.4)' 
                                                                    : '1px solid rgba(255, 255, 255, 0.05)',
                                                                background: isSelected 
                                                                    ? 'linear-gradient(135deg, rgba(34, 197, 94, 0.15) 0%, rgba(16, 185, 129, 0.06) 100%)' 
                                                                    : 'rgba(255, 255, 255, 0.02)',
                                                                color: isSelected ? '#4ade80' : 'rgba(255, 255, 255, 0.5)',
                                                                cursor: 'pointer',
                                                                boxShadow: isSelected ? '0 4px 15px rgba(34, 197, 94, 0.1)' : 'none',
                                                                transform: isSelected ? 'scale(1.02)' : 'none',
                                                                transition: 'all 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
                                                                textAlign: 'center'
                                                            }}
                                                        >
                                                            {r.label}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>

                                        {/* Cost Display Cards */}
                                        {selectedRange === 'over50k' ? (
                                            <div style={{
                                                background: 'linear-gradient(135deg, rgba(239, 68, 68, 0.08) 0%, rgba(239, 68, 68, 0.02) 100%)',
                                                border: '1px solid rgba(239, 68, 68, 0.3)',
                                                borderRadius: 16,
                                                padding: '24px 20px',
                                                textAlign: 'center',
                                                color: '#fca5a5',
                                                fontWeight: 700,
                                                fontSize: 13,
                                                lineHeight: 1.6,
                                                width: '100%',
                                                boxSizing: 'border-box',
                                                boxShadow: '0 8px 20px rgba(239, 68, 68, 0.05)',
                                                display: 'flex',
                                                flexDirection: 'column',
                                                alignItems: 'center',
                                                justifyContent: 'center',
                                                gap: 8
                                            }}>
                                                <span style={{ fontSize: 24 }}>🏢</span>
                                                <span>
                                                    {t('estimator.over50k_msg') || 'Sorteo Masivo Detectado. Para extraer más de 50,000 comentarios, el costo es de X diamantes por cada 10,000 comentarios adicionales.'}
                                                </span>
                                            </div>
                                        ) : (
                                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 12, marginTop: 4 }}>
                                                {/* Standard Cost */}
                                                <div style={{
                                                    background: isNone 
                                                        ? 'linear-gradient(135deg, rgba(239, 68, 68, 0.04) 0%, rgba(239, 68, 68, 0.01) 100%)'
                                                        : 'linear-gradient(135deg, rgba(34, 197, 94, 0.05) 0%, rgba(16, 185, 129, 0.01) 100%)',
                                                    border: isNone 
                                                        ? '1px solid rgba(239, 68, 68, 0.15)' 
                                                        : '1px solid rgba(34, 197, 94, 0.15)',
                                                    borderRadius: 16,
                                                    padding: '16px 14px',
                                                    textAlign: 'center',
                                                    display: 'flex',
                                                    flexDirection: 'column',
                                                    justifyContent: 'space-between',
                                                    minHeight: '135px',
                                                    boxSizing: 'border-box',
                                                    boxShadow: isNone ? 'none' : '0 8px 20px rgba(34, 197, 94, 0.03)'
                                                }}>
                                                    <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.4)', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 6 }}>
                                                        {t('estimator.standard') || 'Sorteo Estándar'}
                                                    </div>
                                                    <div style={{ 
                                                        fontSize: 20, 
                                                        fontWeight: 900, 
                                                        color: isNone ? '#fca5a5' : '#4ade80', 
                                                        letterSpacing: '-0.02em', 
                                                        textShadow: isNone ? 'none' : '0 0 10px rgba(74, 222, 128, 0.2)' 
                                                    }}>
                                                        {isNone ? t('estimator.standard.only_coins') : (t('estimator.free') || 'INCLUIDO 🌟')}
                                                    </div>
                                                    <div style={{ display: 'flex', flexDirection: 'column', gap: 2, marginTop: 8 }}>
                                                        {!isNone && (
                                                            <>
                                                                <span style={{ fontSize: 10, fontWeight: 800, color: '#e6edf3' }}>
                                                                    {t(currentRange.planKey)}
                                                                </span>
                                                                <span style={{ fontSize: 9, color: 'rgba(255,255,255,0.35)', fontStyle: 'italic', fontWeight: 600 }}>
                                                                    {t('estimator.standard.one_daily')}
                                                                </span>
                                                            </>
                                                        )}
                                                        <span style={{ 
                                                            fontSize: 9, 
                                                            fontWeight: 800, 
                                                            color: isNone ? '#ff8787' : '#a8ffb2', 
                                                            background: isNone ? 'rgba(239, 68, 68, 0.08)' : 'rgba(74, 222, 128, 0.08)', 
                                                            border: isNone ? '1px solid rgba(239,68,68,0.1)' : '1px solid rgba(74,222,128,0.1)',
                                                            padding: '3px 8px', 
                                                            borderRadius: 20, 
                                                            alignSelf: 'center', 
                                                            marginTop: 6,
                                                            textTransform: 'uppercase',
                                                            letterSpacing: '0.02em'
                                                        }}>
                                                            {isNone 
                                                                ? t('estimator.standard.cost_label').replace('{count}', currentRange.std)
                                                                : t('estimator.standard.extra_label').replace('{count}', currentRange.std)}
                                                        </span>
                                                    </div>
                                                </div>

                                                {/* AI Cost */}
                                                <div style={{
                                                    background: 'linear-gradient(135deg, rgba(167, 139, 250, 0.06) 0%, rgba(124, 58, 237, 0.02) 100%)',
                                                    border: '1px solid rgba(167, 139, 250, 0.18)',
                                                    borderRadius: 16,
                                                    padding: '16px 14px',
                                                    textAlign: 'center',
                                                    display: 'flex',
                                                    flexDirection: 'column',
                                                    justifyContent: 'space-between',
                                                    minHeight: '135px',
                                                    boxSizing: 'border-box',
                                                    boxShadow: '0 8px 20px rgba(167, 139, 250, 0.03)'
                                                }}>
                                                    <div style={{ fontSize: 10, color: '#c084fc', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 6 }}>
                                                        {t('estimator.ai') || 'Sorteo con IA'}
                                                    </div>
                                                    <div style={{ 
                                                        fontSize: 22, 
                                                        fontWeight: 900, 
                                                        color: '#c084fc',
                                                        textShadow: '0 0 10px rgba(167, 139, 250, 0.2)' 
                                                    }}>
                                                        {currentRange.ai} 💎
                                                    </div>
                                                    <div style={{ display: 'flex', flexDirection: 'column', gap: 3, marginTop: 8 }}>
                                                        <span style={{ fontSize: 10, fontWeight: 800, color: '#c084fc' }}>
                                                            {t('estimator.ai.always_consumes')}
                                                        </span>
                                                        <span style={{ 
                                                            fontSize: 9, 
                                                            color: 'rgba(167, 139, 250, 0.6)', 
                                                            background: 'rgba(167, 139, 250, 0.08)',
                                                            border: '1px solid rgba(167, 139, 250, 0.1)',
                                                            padding: '3px 8px', 
                                                            borderRadius: 20, 
                                                            alignSelf: 'center', 
                                                            marginTop: 4,
                                                            fontWeight: 700,
                                                            textTransform: 'uppercase',
                                                            letterSpacing: '0.02em'
                                                        }}>
                                                            {t('estimator.ai.not_included')}
                                                        </span>
                                                    </div>
                                                </div>
                                            </div>
                                        )}

                                        {/* Footer Separator & Note */}
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 4 }}>
                                            <div style={{ height: '1px', background: 'rgba(255,255,255,0.06)' }} />
                                            <div style={{ fontSize: 10, color: 'rgba(255, 255, 255, 0.35)', lineHeight: 1.5, display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                                                <span style={{ fontSize: 12, filter: 'grayscale(0.3)' }}>💡</span>
                                                <div>
                                                    <strong style={{ color: 'rgba(255,255,255,0.6)' }}>{t('estimator.note_title') || 'Sorteos Estándar Incluidos'}</strong>: {t('estimator.note_desc') || 'Tu suscripción incluye 1 sorteo estándar diario dentro de tu límite de comentarios sin costo de diamantes. Sorteos adicionales o con IA consumen diamantes.'}
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })()}
                            
                            <div className="url-buttons-row" style={{ display: 'flex', gap: 16 }}>
                                <button onClick={handlePaste} className="hover-scale" style={{ flex: 1, background: 'rgba(255,255,255,0.05)', color: '#fff', padding: '18px', borderRadius: 18, fontWeight: 700, fontSize: 15, border: '1px solid rgba(255,255,255,0.1)' }}>
                                    {t('url.paste')}
                                </button>
                                <button 
                                    onClick={() => onExtract(url, platform)}
                                    disabled={!url.includes('http') || !platform}
                                    className="hover-scale pulse-glow"
                                    style={{ 
                                        flex: 2,
                                        background: (url.includes('http') && platform) ? '#22c55e' : 'rgba(255,255,255,0.05)', 
                                        color: (url.includes('http') && platform) ? '#000' : 'rgba(255,255,255,0.2)', 
                                        padding: '18px', borderRadius: 18, fontWeight: 900, fontSize: 16,
                                        border: 'none', cursor: (url.includes('http') && platform) ? 'pointer' : 'not-allowed'
                                    }}>
                                    {t('url.btn')}
                                </button>
                            </div>

                            {/* ⚡ Botón de Prueba Rápida de Animaciones */}
                            <button
                                type="button"
                                onClick={() => onOpenTestModal?.()}
                                className="hover-scale pulse-glow"
                                style={{
                                    width: '100%',
                                    padding: '16px 20px',
                                    borderRadius: 18,
                                    background: 'linear-gradient(135deg, rgba(236,72,153,0.18), rgba(139,92,246,0.22))',
                                    border: '1px solid rgba(236,72,153,0.45)',
                                    color: '#f472b6',
                                    fontWeight: 900,
                                    fontSize: 15,
                                    cursor: 'pointer',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: 10,
                                    boxShadow: '0 4px 20px rgba(236,72,153,0.2)'
                                }}
                            >
                                <Sparkles size={20} color="#f472b6" />
                                <span>⚡ Probar Animaciones de Sorteo (6 Temas + IA + 3D)</span>
                            </button>

                            <div className="reveal-anim" style={{
                                marginTop: 12,
                                background: 'rgba(239, 68, 68, 0.08)',
                                border: '1px solid rgba(239, 68, 68, 0.2)',
                                borderRadius: 16,
                                padding: '12px 16px',
                                display: 'flex',
                                gap: 12,
                                alignItems: 'center',
                                textAlign: 'start'
                            }}>
                                <AlertTriangle size={20} color="#ef4444" style={{ flexShrink: 0 }} />
                                <p style={{ color: 'rgba(255,255,255,0.7)', fontSize: 13, lineHeight: 1.5, margin: 0 }}>
                                    {t('url.consent_warning')}
                                </p>
                            </div>
                        </div>

                        <div style={{ marginTop: 32, display: 'flex', gap: 24, justifyContent: 'center', opacity: 0.5, fontSize: 13, fontWeight: 700 }}>
                            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Instagram size={16} /> Instagram</span>
                            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Music size={16} /> TikTok</span>
                        </div>
                    </div>

                    {/* AI Insights Sidebar */}
                    <div className="premium-card" style={{ padding: 48, border: '1px solid rgba(124,58,237,0.3)', background: 'linear-gradient(135deg, rgba(124,58,237,0.1) 0%, transparent 100%)', display: 'flex', flexDirection: 'column' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 24 }}>
                            <div style={{ background: 'rgba(124,58,237,0.2)', padding: 12, borderRadius: 16 }}>
                                <BrainCircuit size={28} color="#a78bfa" />
                            </div>
                            <h3 style={{ fontSize: 20, fontWeight: 900, color: '#fff' }}>{t('dash.ai_tip.title')}</h3>
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
                            <p style={{ color: 'rgba(255,255,255,0.7)', fontSize: 16, lineHeight: 1.6, fontStyle: 'italic', margin: '0 0 24px 0' }}>
                                "{activeTip}"
                            </p>

                            {/* News/Blog Feed inside the Sidebar card (filling the giant empty space) */}
                            {latestPosts.length > 0 && (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 16, flex: 1, margin: '20px 0 24px 0', borderTop: '1px solid rgba(255,255,255,0.05)', paddingTop: 24 }}>
                                    <h4 style={{ fontSize: 12, fontWeight: 900, color: 'rgba(255,255,255,0.4)', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 8 }}>
                                        <BookOpen size={14} color="#22c55e" />
                                        {t('dash.blog.latest') || 'Últimas Noticias'}
                                    </h4>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                                        {latestPosts.map(post => (
                                            <div 
                                                key={post.id} 
                                                onClick={() => onNavigateBlog?.(post.slug)}
                                                style={{
                                                    display: 'flex',
                                                    gap: 12,
                                                    alignItems: 'center',
                                                    padding: '10px 12px',
                                                    borderRadius: 12,
                                                    background: 'rgba(255,255,255,0.02)',
                                                    border: '1px solid rgba(255,255,255,0.05)',
                                                    cursor: 'pointer',
                                                    textAlign: 'left',
                                                    transition: 'all 0.2s ease',
                                                    overflow: 'hidden'
                                                }}
                                                className="blog-feed-card"
                                            >
                                                {post.imageUrl ? (
                                                    <div style={{ width: 44, height: 44, borderRadius: 8, overflow: 'hidden', flexShrink: 0 }}>
                                                        <img src={post.imageUrl} alt={post.imageAlt || post.title} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                                                    </div>
                                                ) : (
                                                    <div style={{ width: 44, height: 44, borderRadius: 8, background: 'rgba(124,58,237,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                                                        <BookOpen size={14} color="#a78bfa" />
                                                    </div>
                                                )}
                                                <div style={{ display: 'flex', flexDirection: 'column', gap: 3, overflow: 'hidden', flex: 1 }}>
                                                    <h5 style={{ fontSize: 13, fontWeight: 800, color: '#fff', margin: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                                        {post.title}
                                                    </h5>
                                                    <span style={{ fontSize: 10, color: 'rgba(255, 255, 255, 0.4)', display: 'flex', alignItems: 'center', gap: 4 }}>
                                                        <Clock size={10} />
                                                        {post.createdAt?.toDate ? post.createdAt.toDate().toLocaleDateString() : new Date().toLocaleDateString()}
                                                    </span>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>
                        
                        <div style={{ marginTop: 'auto', paddingTop: 24, borderTop: '1px solid rgba(255,255,255,0.05)' }}>
                             <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
                                <Zap size={18} color="#fbbf24" />
                                <span style={{ fontSize: 13, fontWeight: 900, color: 'rgba(255,255,255,0.4)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>{t('dash.ai_status')}</span>
                             </div>
                             <div style={{ display: 'flex', alignItems: 'center', gap: 10, background: 'rgba(34,197,94,0.05)', padding: '12px 20px', borderRadius: 12, border: '1px solid rgba(34,197,94,0.1)' }}>
                                <div style={{ width: 10, height: 10, borderRadius: '50%', background: '#22c55e', boxShadow: '0 0 15px #22c55e' }}></div>
                                <span style={{ color: '#fff', fontSize: 14, fontWeight: 800 }}>{t('dash.ai_online')}</span>
                             </div>
                        </div>
                    </div>

                </div>

                {/* Stats Grid */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 24, marginBottom: 60 }}>
                    <div className="premium-card premium-glow" style={{ padding: 32, background: 'linear-gradient(135deg, rgba(34,197,94,0.1), transparent)', textAlign: 'center' }}>
                        <div style={{ width: 48, height: 48, background: 'rgba(34,197,94,0.2)', borderRadius: 14, display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 20px' }}>
                            <Trophy size={24} color="#22c55e" />
                        </div>
                        <p style={{ fontSize: 13, fontWeight: 900, color: 'rgba(255,255,255,0.4)', textTransform: 'uppercase', marginBottom: 8, letterSpacing: '0.1em' }}>
                            {t('dash.stats.draws')}
                        </p>
                        <p style={{ fontSize: 42, fontWeight: 900, color: '#fff' }}>{stats.draws}</p>
                    </div>
                    <div className="premium-card premium-glow-purple" style={{ padding: 32, background: 'linear-gradient(135deg, rgba(124,58,237,0.1), transparent)', textAlign: 'center' }}>
                        <div style={{ width: 48, height: 48, background: 'rgba(124,58,237,0.2)', borderRadius: 14, display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 20px' }}>
                            <MessageSquare size={24} color="#a78bfa" />
                        </div>
                        <p style={{ fontSize: 13, fontWeight: 900, color: 'rgba(255,255,255,0.4)', textTransform: 'uppercase', marginBottom: 8, letterSpacing: '0.1em' }}>
                            {t('dash.stats.comments')}
                        </p>
                        <p style={{ fontSize: 42, fontWeight: 900, color: '#fff' }}>{stats.comments}</p>
                    </div>
                    <div className="premium-card" style={{ padding: 32, background: 'linear-gradient(135deg, rgba(56,189,248,0.1), transparent)', textAlign: 'center', border: '1px solid rgba(56,189,248,0.2)' }}>
                        <div style={{ width: 48, height: 48, background: 'rgba(56,189,248,0.2)', borderRadius: 14, display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 20px' }}>
                            <Zap size={24} color="#38bdf8" />
                        </div>
                        <p style={{ fontSize: 13, fontWeight: 900, color: 'rgba(255,255,255,0.4)', textTransform: 'uppercase', marginBottom: 8, letterSpacing: '0.1em' }}>
                            {t('dash.stats.saved')}
                        </p>
                        <p style={{ fontSize: 42, fontWeight: 900, color: '#fff' }}>{stats.time}</p>
                    </div>
                </div>
            </div>
        </div>
    );
};

// ─── Extracting Screen ────────────────────────────────────────────────────────
const ExtractingScreen = ({ platform, url, liveCount, totalExpected = 0 }) => {
  const { t } = useTranslation();
  const isIG = platform === 'instagram';
  const accent  = isIG ? '#e1306c' : '#69c9d0';
  const accent2 = isIG ? '#833ab4' : '#010101';
  const gradient = isIG
    ? 'linear-gradient(135deg,#833ab4,#fd1d1d,#fcb045)'
    : 'linear-gradient(135deg,#010101,#2dd4f0,#69c9d0)';

  // 6 orbit dots equally spaced
  const orbitDots = Array.from({ length: 6 }, (_, i) => ({
    angle: i * 60,
    delay: i * 0.18,
    size: i % 2 === 0 ? 7 : 5,
    opacity: i % 2 === 0 ? 1 : 0.55,
  }));

  // Floating particles (comment icons)
  const particles = Array.from({ length: 8 }, (_, i) => ({
    left: 10 + i * 10.5,
    delay: i * 0.45,
    dur: 2.8 + (i % 3) * 0.6,
    size: 10 + (i % 3) * 4,
  }));

  const tips = [
    t('extract.tip.0'),
    t('extract.tip.1'),
    t('extract.tip.2'),
    t('extract.tip.3'),
    t('extract.tip.4'),
  ];
  const [tipIdx, setTipIdx] = React.useState(0);
  React.useEffect(() => {
    const t = setInterval(() => setTipIdx(p => (p + 1) % tips.length), 3200);
    return () => clearInterval(t);
  }, []);

  const progressPercent = totalExpected > 0 
    ? Math.min(100, Math.round((liveCount / totalExpected) * 100)) 
    : Math.min(99, Math.round((liveCount / 500) * 100));

  return (
    <div style={{
      minHeight: '72vh', display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center',
      gap: 0, padding: '40px 24px', position: 'relative', overflow: 'hidden',
    }}>

      {/* Background ambient glow */}
      <div style={{
        position: 'absolute', width: 500, height: 500, borderRadius: '50%',
        background: `radial-gradient(circle, ${accent}18 0%, transparent 70%)`,
        top: '50%', left: '50%', transform: 'translate(-50%,-50%)',
        pointerEvents: 'none',
      }} />

      {/* Floating particles */}
      {particles.map((p, i) => (
        <div key={i} style={{
          position: 'absolute',
          left: `${p.left}%`,
          bottom: '-20px',
          width: p.size,
          height: p.size,
          borderRadius: '50%',
          background: accent,
          opacity: 0,
          animation: `floatParticle ${p.dur}s ${p.delay}s ease-in infinite`,
        }} />
      ))}

      {/* Radar rings */}
      <div style={{ position: 'relative', width: 220, height: 220, marginBottom: 24, flexShrink: 0 }}>
        {/* 3 expanding radar rings */}
        {[0, 0.8, 1.6].map((delay, i) => (
          <div key={i} style={{
            position: 'absolute', inset: 0, borderRadius: '50%',
            border: `1.5px solid ${accent}`,
            animation: `radarPing 2.4s ${delay}s ease-out infinite`,
            opacity: 0,
          }} />
        ))}

        {/* Outer ring (static, subtle) */}
        <div style={{
          position: 'absolute', inset: 14, borderRadius: '50%',
          border: `1px solid ${accent}28`,
        }} />
        <div style={{
          position: 'absolute', inset: 30, borderRadius: '50%',
          border: `1px solid ${accent}18`,
        }} />

        {/* Orbiting dots */}
        {orbitDots.map((dot, i) => {
          const rad = (dot.angle * Math.PI) / 180;
          const r   = 88; // orbit radius
          const x   = 110 + r * Math.cos(rad) - dot.size / 2;
          const y   = 110 + r * Math.sin(rad) - dot.size / 2;
          return (
            <div key={i} style={{
              position: 'absolute',
              left: x, top: y,
              width: dot.size, height: dot.size,
              borderRadius: '50%',
              background: i % 2 === 0 ? accent : '#fff',
              opacity: dot.opacity,
              boxShadow: `0 0 ${dot.size * 2}px ${accent}`,
              animation: `spin ${3 + i * 0.4}s ${dot.delay}s linear infinite`,
              transformOrigin: `${110 - x + dot.size/2}px ${110 - y + dot.size/2}px`,
            }} />
          );
        })}

        {/* Center platform icon */}
        <div style={{
          position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
          <div style={{
            width: 72, height: 72, borderRadius: '50%',
            background: gradient,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            boxShadow: `0 0 40px ${accent}55, 0 0 80px ${accent}22`,
            animation: 'glowPulse 2s ease-in-out infinite',
          }}>
            {isIG
              ? <Instagram size={30} color="#fff" />
              : <Music size={30} color="#fff" />
            }
          </div>
        </div>
      </div>

      {/* Heading */}
      <h2 style={{
        color: '#fff', fontWeight: 900, fontSize: 24, letterSpacing: '-0.02em',
        animation: 'fadeInUp 0.5s ease both',
      }}>
        {isIG ? t('extract.ig') : t('extract.tt')}
      </h2>

      {/* Rotating tip */}
      <p style={{
        color: 'rgba(255,255,255,0.35)', fontSize: 13, marginTop: 8,
        height: 20, transition: 'opacity 0.4s',
        animation: 'fadeInUp 0.5s 0.1s ease both',
      }}>
        {tips.at(tipIdx)}
      </p>

      {/* Live counter & Progress */}
      <div style={{
        marginTop: 24,
        width: '100%',
        maxWidth: 320,
        background: 'rgba(255,255,255,0.03)',
        border: `1px solid ${accent}44`,
        borderRadius: 16, padding: '18px 20px',
        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6,
        transition: 'border-color 0.4s',
        boxShadow: `0 0 24px ${accent}11`,
        animation: 'fadeInUp 0.5s 0.2s ease both',
        boxSizing: 'border-box'
      }}>
        <span style={{
          color: accent, fontWeight: 900, fontSize: 44, lineHeight: 1,
          fontVariantNumeric: 'tabular-nums',
          animation: 'countPop 0.3s ease',
          textShadow: `0 0 20px ${accent}66`,
        }}>
          {liveCount.toLocaleString()}
        </span>
        <span style={{ color: 'rgba(255,255,255,0.45)', fontSize: 12, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.08em' }}>
          {totalExpected > 0 ? (t('extract.comments_of') || 'de ~{count} comentarios').replace('{count}', totalExpected.toLocaleString()) : t('extract.found')}
        </span>
        
        {/* Shimmer progress bar */}
        <div style={{
          marginTop: 12, width: '100%', height: 6, borderRadius: 99,
          background: 'rgba(255,255,255,0.06)', overflow: 'hidden',
        }}>
          <div style={{
            height: '100%', borderRadius: 99,
            background: `linear-gradient(90deg, ${accent2}, ${accent}, ${accent2})`,
            backgroundSize: '200% 100%',
            animation: 'shimmerBar 1.8s linear infinite',
            width: `${progressPercent}%`,
            transition: 'width 0.8s ease',
          }} />
        </div>
        
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'rgba(255,255,255,0.4)', fontSize: 12, marginTop: 8 }}>
          {progressPercent < 100 && (
            <Loader2 className="animate-spin" size={14} style={{ animation: 'spin 1s linear infinite' }} />
          )}
          <span>
            {liveCount === 0 ? t('extract.starting') : (progressPercent >= 100 ? (t('extract.completed') || '¡Completado!') : (t('extract.syncing_percent') || 'Sincronizando ({percent}%)').replace('{percent}', progressPercent))}
          </span>
        </div>
      </div>

      {/* URL chip */}
      <div style={{
        marginTop: 16, fontFamily: 'monospace', fontSize: 11,
        color: 'rgba(255,255,255,0.2)',
        background: 'rgba(255,255,255,0.03)',
        border: '1px solid rgba(255,255,255,0.06)',
        padding: '5px 14px', borderRadius: 8,
        maxWidth: 420, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        animation: 'fadeInUp 0.5s 0.3s ease both',
      }}>
        {url}
      </div>

      {/* Tip at bottom */}
      <p style={{
        marginTop: 14, color: 'rgba(255,255,255,0.2)', fontSize: 12, maxWidth: 360,
        animation: 'fadeInUp 0.5s 0.4s ease both',
        textAlign: 'center',
      }}>
        {t('extract.sub')}
      </p>
    </div>
  );
};

// ─── Raffle Config ────────────────────────────────────────────────────────────
const RaffleConfig = ({ comments, onSpin, onAISpin, onReset, brandLogo, setBrandLogo, theme, setTheme, sponsors, setSponsors, countdownDuration, setCountdownDuration, raffleName, setRaffleName, creatorName, setCreatorName, user, coins, isPublic, setIsPublic }) => {
  const { t, lang } = useTranslation();
  const [winners,    setWinners]    = useState(1);
  const [mode,       setMode]       = useState('random'); // random | ai
  const [aiPrompt,   setAiPrompt]   = useState('');
  const [unique,     setUnique]     = useState(true);
  const [keyword,    setKeyword]    = useState('');
  const [minMentions, setMinMentions] = useState(0);
  const [showFilters, setShowFilters] = useState(false);
  const [showAll,    setShowAll]    = useState(false);

  const displayed = showAll ? comments : comments.slice(0, 8);

  // Cálculo dinámico del pool efectivo según los filtros activos
  const aiPoolSize = (() => {
    let pool = unique ? [...new Map(comments.map(c => [c.user, c])).values()] : [...comments];
    if (keyword && keyword.trim() !== '') {
      const lower = keyword.toLowerCase();
      pool = pool.filter(c => c.text && c.text.toLowerCase().includes(lower));
    }
    if (minMentions > 0) {
      pool = pool.filter(c => {
        const match = c.text?.match(/@[\w.]+/g);
        return match && match.length >= minMentions;
      });
    }
    return pool.length;
  })();
  const aiCost = calculateAICoins(aiPoolSize);

  const handleLogoUpload = (e) => {
    const file = e.target.files?.[0];
    if (file) setBrandLogo(URL.createObjectURL(file));
  };

  return (
    <div style={{ maxWidth: 800, margin: '0 auto', padding: '40px 24px' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 32 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
            <h2 style={{ color: '#fff', fontWeight: 900, fontSize: 24 }}>{t('config.participants')}</h2>
          </div>
          <p style={{ color: 'rgba(255,255,255,0.5)', fontSize: 14 }}>
            <strong style={{ color: '#4ade80', fontSize: 18 }}>{comments.length}</strong> {t('config.comments_found')}
          </p>
        </div>
        <Btn variant="ghost" onClick={onReset} style={{ fontSize: 13 }}>
          <RefreshCcw size={14} /> {t('config.new')}
        </Btn>
      </div>

      <div className="responsive-grid">
        {/* Comments preview */}
        <div>
          <Card style={{ padding: 0, overflow: 'hidden' }}>
            <div style={{ padding: '14px 20px', borderBottom: '1px solid rgba(255,255,255,0.06)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ color: 'rgba(255,255,255,0.6)', fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>{t('config.comments')}</span>
            </div>
            <div className="no-scrollbar" style={{ maxHeight: 400, overflowY: 'auto' }}>
              {displayed.map((c, i) => (
                <div key={c.id} style={{ display: 'flex', gap: 12, padding: '12px 20px', borderBottom: '1px solid rgba(255,255,255,0.04)', alignItems: 'flex-start' }}>
                  <img src={c.avatar} alt={c.user} referrerPolicy="no-referrer" style={{ width: 36, height: 36, borderRadius: '50%', flexShrink: 0 }} onError={e => e.target.src = `https://api.dicebear.com/7.x/avataaars/svg?seed=${c.user}`} />
                  <div style={{ minWidth: 0 }}>
                    <span style={{ color: '#4ade80', fontSize: 12, fontWeight: 700 }}>@{c.user}</span>
                    <p style={{ color: 'rgba(255,255,255,0.7)', fontSize: 13, marginTop: 2, lineHeight: 1.4, wordBreak: 'break-word' }}>{DOMPurify.sanitize(c.text)}</p>
                  </div>
                  {c.likes > 0 && <span style={{ color: 'rgba(255,255,255,0.3)', fontSize: 11, flexShrink: 0 }}>❤️ {c.likes}</span>}
                </div>
              ))}
            </div>
            {comments.length > 8 && (
              <button onClick={() => setShowAll(!showAll)}
                style={{ width: '100%', padding: '12px', background: 'rgba(255,255,255,0.03)', border: 'none', color: 'rgba(255,255,255,0.4)', fontSize: 12, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                <ChevronDown size={14} style={{ transform: showAll ? 'rotate(180deg)' : 'none', transition: '0.2s' }} />
                {showAll ? t('config.show_less') : `${t('config.show_more')} ${comments.length - 8} ${t('config.remaining')}`}
              </button>
            )}
          </Card>
        </div>

        {/* Config panel */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Mode selector */}
          <Card style={{ padding: 0, overflow: 'hidden' }}>
            <div style={{ display: 'flex' }}>
              <button onClick={() => setMode('random')} style={{ flex: 1, padding: '14px', background: mode === 'random' ? 'rgba(34,197,94,0.15)' : 'transparent', border: 'none', borderBottom: mode === 'random' ? '2px solid #22c55e' : '2px solid transparent', color: mode === 'random' ? '#4ade80' : 'rgba(255,255,255,0.4)', fontWeight: 700, fontSize: 13, cursor: 'pointer', transition: '0.2s' }}>
                <Shuffle size={14} style={{ display: 'inline', marginRight: 6 }} />
                {t('config.mode.random')}
              </button>
              <button onClick={() => setMode('ai')} style={{ flex: 1, padding: '14px', background: mode === 'ai' ? 'rgba(167,139,250,0.15)' : 'transparent', border: 'none', borderBottom: mode === 'ai' ? '2px solid #a78bfa' : '2px solid transparent', color: mode === 'ai' ? '#a78bfa' : 'rgba(255,255,255,0.4)', fontWeight: 700, fontSize: 13, cursor: 'pointer', transition: '0.2s' }}>
                <Sparkles size={14} style={{ display: 'inline', marginRight: 6 }} />
                {t('config.mode.ai')}
              </button>
            </div>
            <div style={{ padding: 16 }}>
              {mode === 'random' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <p style={{ color: 'rgba(255,255,255,0.45)', fontSize: 12, lineHeight: 1.5, margin: 0 }}>
                    {t('config.random_desc')}
                  </p>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: 'rgba(34,197,94,0.12)', border: '1px solid rgba(34,197,94,0.2)', padding: '4px 10px', borderRadius: 8, width: 'fit-content', marginTop: 4 }}>
                    <span style={{ fontSize: 11, color: '#4ade80', fontWeight: 700 }}>
                      {user?.isAdmin ? (
                        '💎 ' + (lang === 'es' ? 'Sin costo (Admin)' : lang === 'pt' ? 'Sem custo (Admin)' : lang === 'ru' ? 'Бесплатно (Admin)' : lang === 'ar' ? 'بدون تكلفة (Admin)' : 'Free (Admin)')
                      ) : (
                        getStandardCost(user, comments.length) === 0 ? (
                          '💎 ' + (t('estimator.free') || 'INCLUIDO 🌟')
                        ) : (
                          '💎 ' + (t('config.standard_cost') || 'Costo: {cost} 💎').replace('{cost}', getStandardCost(user, comments.length))
                        )
                      )}
                    </span>
                  </div>
                </div>
              ) : (
                <div>
                  <p style={{ color: 'rgba(255,255,255,0.45)', fontSize: 12, marginBottom: 10 }}>{t('config.ai_desc')}</p>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: 'rgba(167,139,250,0.12)', border: '1px solid rgba(167,139,250,0.2)', padding: '4px 10px', borderRadius: 8, width: 'fit-content', marginTop: 4, marginBottom: 8 }}>
                    <span style={{ fontSize: 11, color: '#a78bfa', fontWeight: 700 }}>💎 {t('config.ai_cost').replace('{cost}', aiCost)}</span>
                  </div>
                  
                   <textarea
                    value={aiPrompt}
                    onChange={e => setAiPrompt(e.target.value)}
                    placeholder={t('config.ai_placeholder')}
                    style={{ width: '100%', background: 'rgba(167,139,250,0.08)', border: '1px solid rgba(167,139,250,0.2)', borderRadius: 10, padding: '10px 12px', color: '#fff', fontSize: 12, outline: 'none', resize: 'none', height: 80, fontFamily: 'inherit', boxSizing: 'border-box' }}
                  />
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
                    <button onClick={() => setAiPrompt(t('preset.likes_prompt'))} style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', color: '#a78bfa', fontSize: 11, padding: '6px 12px', borderRadius: 20, cursor: 'pointer' }}>
                      {t('preset.likes')}
                    </button>
                    <button onClick={() => setAiPrompt(t('preset.funniest_prompt'))} style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', color: '#a78bfa', fontSize: 11, padding: '6px 12px', borderRadius: 20, cursor: 'pointer' }}>
                      {t('preset.funniest')}
                    </button>
                    <button onClick={() => setAiPrompt(t('preset.creative_prompt'))} style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', color: '#a78bfa', fontSize: 11, padding: '6px 12px', borderRadius: 20, cursor: 'pointer' }}>
                      {t('preset.creative')}
                    </button>
                  </div>
                  
                  <details style={{ marginTop: 12, cursor: 'pointer' }}>
                    <summary style={{ fontSize: 11, color: '#a78bfa', fontWeight: 600, outline: 'none', listStyle: 'none' }}>
                      {lang === 'es' ? '▶ Ver tabla de tarifas IA' : 
                       lang === 'pt' ? '▶ Ver tabela de tarifas IA' :
                       lang === 'ru' ? '▶ Показать тарифы ИИ' :
                       lang === 'ar' ? '▶ عرض جدول أسعار الذكاء الاصطناعي' : '▶ View AI rate table'}
                    </summary>
                    <div style={{ 
                        marginTop: 8, 
                        padding: 10, 
                        background: 'rgba(167,139,250,0.05)', 
                        border: '1px dashed rgba(167,139,250,0.2)', 
                        borderRadius: 8, 
                        fontSize: 11, 
                        color: 'rgba(255,255,255,0.6)', 
                        lineHeight: 1.6,
                        whiteSpace: 'pre-line' 
                    }}>
                      {t('config.ai_pricing_info')}
                    </div>
                  </details>
                </div>
              )}
            </div>
          </Card>

          {/* Winner count */}
          <Card>
            <p style={{ color: 'rgba(255,255,255,0.6)', fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 12 }}>
              <Trophy size={13} style={{ display: 'inline', marginRight: 6 }} />
              {t('config.winners')}
            </p>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <button onClick={() => setWinners(Math.max(1, winners - 1))} style={{ width: 40, height: 40, borderRadius: '50%', background: 'rgba(255,255,255,0.08)', border: 'none', color: '#fff', fontSize: 20, cursor: 'pointer', fontWeight: 700 }}>−</button>
              <span style={{ color: '#fff', fontSize: 28, fontWeight: 900, minWidth: 40, textAlign: 'center' }}>{winners}</span>
              <button onClick={() => setWinners(Math.min(10, winners + 1))} style={{ width: 40, height: 40, borderRadius: '50%', background: 'rgba(255,255,255,0.08)', border: 'none', color: '#fff', fontSize: 20, cursor: 'pointer', fontWeight: 700 }}>+</button>
            </div>
          </Card>

          {/* Advanced Filters Toggle */}
          <Card style={{ padding: '14px 18px', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div onClick={() => setShowFilters(!showFilters)} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}>
              <p style={{ color: '#fff', fontSize: 13, fontWeight: 700 }}>{t('config.filters.title')}</p>
              <ChevronDown size={16} style={{ color: 'rgba(255,255,255,0.4)', transform: showFilters ? 'rotate(180deg)' : 'none', transition: '0.2s' }} />
            </div>
            
            {showFilters && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16, marginTop: 8, paddingTop: 16, borderTop: '1px solid rgba(255,255,255,0.06)' }}>
                {/* Unique Users */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }} onClick={() => setUnique(!unique)}>
                  <div>
                    <p style={{ color: '#fff', fontSize: 13, fontWeight: 700 }}>{t('config.unique')}</p>
                    <p style={{ color: 'rgba(255,255,255,0.4)', fontSize: 11, marginTop: 2 }}>{t('config.unique_desc')}</p>
                  </div>
                  <div style={{ width: 44, height: 24, borderRadius: 12, background: unique ? '#22c55e' : 'rgba(255,255,255,0.12)', transition: '0.2s', position: 'relative', flexShrink: 0 }}>
                    <div style={{ width: 20, height: 20, borderRadius: '50%', background: '#fff', position: 'absolute', top: 2, left: unique ? 22 : 2, transition: '0.2s' }} />
                  </div>
                </div>

                {/* Keyword */}
                <div>
                  <p style={{ color: '#fff', fontSize: 13, fontWeight: 700, marginBottom: 6 }}>{t('config.filters.keyword')}</p>
                  <input
                    type="text"
                    value={keyword}
                    onChange={e => setKeyword(e.target.value)}
                    placeholder={t('config.filters.keyword_placeholder')}
                    style={{ width: '100%', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 10, padding: '10px 12px', color: '#fff', fontSize: 13, outline: 'none', boxSizing: 'border-box' }}
                  />
                </div>

                {/* Min Mentions */}
                <div>
                  <p style={{ color: '#fff', fontSize: 13, fontWeight: 700, marginBottom: 6 }}>{t('config.filters.mentions')}</p>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <button onClick={() => setMinMentions(Math.max(0, minMentions - 1))} style={{ width: 36, height: 36, borderRadius: '50%', background: 'rgba(255,255,255,0.08)', border: 'none', color: '#fff', fontSize: 18, cursor: 'pointer', fontWeight: 700 }}>−</button>
                    <span style={{ color: '#fff', fontSize: 20, fontWeight: 900, minWidth: 24, textAlign: 'center' }}>{minMentions}</span>
                    <button onClick={() => setMinMentions(Math.min(10, minMentions + 1))} style={{ width: 36, height: 36, borderRadius: '50%', background: 'rgba(255,255,255,0.08)', border: 'none', color: '#fff', fontSize: 18, cursor: 'pointer', fontWeight: 700 }}>+</button>
                  </div>
                </div>
              </div>
            )}
          </Card>

           {/* Themes & Brand Logos */}
           <Card>
              <p style={{ color: 'rgba(255,255,255,0.6)', fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 12 }}>
                 🏷️ {t('config.raffle_name_label')}
               </p>
               <input
                 type="text"
                 value={raffleName}
                 onChange={e => setRaffleName(e.target.value)}
                 placeholder={t('config.raffle_name_placeholder')}
                 style={{ width: '100%', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 10, padding: '10px 12px', color: '#fff', fontSize: 13, outline: 'none', boxSizing: 'border-box', marginBottom: 20 }}
               />

              <p style={{ color: 'rgba(255,255,255,0.6)', fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 12 }}>
                 👤 {t('config.creator_label')}
               </p>
               <input
                 type="text"
                 value={creatorName}
                 onChange={e => setCreatorName(e.target.value)}
                 placeholder={t('config.creator_placeholder')}
                 style={{ width: '100%', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 10, padding: '10px 12px', color: '#fff', fontSize: 13, outline: 'none', boxSizing: 'border-box', marginBottom: 20 }}
               />

             <p style={{ color: 'rgba(255,255,255,0.6)', fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 12 }}>
                🎬 {t('config.theme_label')}
              </p>
              <select value={theme} onChange={e => setTheme(e.target.value)} style={{ width: '100%', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.15)', borderRadius: 10, padding: '12px 14px', color: '#fff', fontSize: 13, outline: 'none', marginBottom: 20, cursor: 'pointer' }}>
                 <optgroup label="🎬 Animaciones Cinematográficas AAA" style={{background:'#18181b', color: '#f59e0b', fontWeight: 'bold'}}>
                   <option value="fut" style={{background:'#09090b', color: '#fff'}}>🎴 {t('config.theme.fut') || 'FUT Walkout (Holográfico)'}</option>
                   <option value="cosmic" style={{background:'#09090b', color: '#fff'}}>🌌 {t('config.theme.cosmic') || 'Portal Cósmico (Supernova)'}</option>
                   <option value="spacex" style={{background:'#09090b', color: '#fff'}}>🚀 {t('config.theme.spacex') || 'SpaceX Drop (Mach 25)'}</option>
                   <option value="orbital" style={{background:'#09090b', color: '#fff'}}>🛰️ {t('config.theme.orbital') || 'Sat-Lock 2077 (Facial Recon)'}</option>
                   <option value="vault" style={{background:'#09090b', color: '#fff'}}>🏦 {t('config.theme.vault') || 'Bóveda Vegas (High Roller)'}</option>
                   <option value="f1" style={{background:'#09090b', color: '#fff'}}>🏎️ {t('config.theme.f1') || 'F1 Photo Finish (Semáforo)'}</option>
                 </optgroup>
                 <optgroup label="🎨 Temas Clásicos" style={{background:'#18181b', color: '#a1a1aa', fontWeight: 'bold'}}>
                   <option value="cyber" style={{background:'#09090b', color: '#fff'}}>💻 {t('config.theme.cyber')}</option>
                   <option value="casino" style={{background:'#09090b', color: '#fff'}}>🎰 {t('config.theme.casino')}</option>
                   <option value="gold" style={{background:'#09090b', color: '#fff'}}>👑 {t('config.theme.gold')}</option>
                   <option value="neon" style={{background:'#09090b', color: '#fff'}}>🟣 {t('config.theme.neon')}</option>
                   <option value="sports" style={{background:'#09090b', color: '#fff'}}>🏟️ {t('config.theme.sports')}</option>
                   <option value="glass" style={{background:'#09090b', color: '#fff'}}>🧊 {t('config.theme.glass')}</option>
                 </optgroup>
              </select>

              <p style={{ color: 'rgba(255,255,255,0.6)', fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 12 }}>
                 🔒 {t('config.privacy.title')}
              </p>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer', marginBottom: 20, padding: '10px 12px', background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.05)', borderRadius: 10 }} onClick={() => setIsPublic(!isPublic)}>
                <div>
                  <p style={{ color: '#fff', fontSize: 13, fontWeight: 700, margin: 0 }}>
                    {isPublic ? t('config.privacy.public_title') : t('config.privacy.private_title')}
                  </p>
                  <p style={{ color: 'rgba(255,255,255,0.4)', fontSize: 11, marginTop: 2, margin: 0 }}>
                    {isPublic ? t('config.privacy.public_desc') : t('config.privacy.private_desc')}
                  </p>
                </div>
                <div style={{ width: 44, height: 24, borderRadius: 12, background: isPublic ? '#22c55e' : 'rgba(255,255,255,0.12)', transition: '0.2s', position: 'relative', flexShrink: 0 }}>
                  <div style={{ width: 20, height: 20, borderRadius: '50%', background: '#fff', position: 'absolute', top: 2, left: isPublic ? 22 : 2, transition: '0.2s' }} />
                </div>
              </div>

             <p style={{ color: 'rgba(255,255,255,0.6)', fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 12 }}>
                🥇 {t('config.sponsor_label')}
              </p>
              {brandLogo ? (
                <div style={{ position: 'relative', width: 'max-content', margin: '0 auto 20px auto' }}>
                  <img src={brandLogo} style={{ maxHeight: 60, maxWidth: 200, objectFit: 'contain', display: 'block', borderRadius: 8 }} />
                  <button onClick={() => setBrandLogo(null)} style={{ position:'absolute', top: -10, right: -10, background:'#ef4444', color:'#fff', border:'none', borderRadius:'50%', width: 24, height: 24, cursor:'pointer' }}><X size={12}/></button>
                </div>
              ) : (
                <div onClick={() => document.getElementById('logoInputConfig').click()} style={{ margin: '0 auto 20px auto', cursor: 'pointer', padding: '10px 16px', border: '1px dashed rgba(255,255,255,0.15)', borderRadius: 12, color: 'rgba(255,255,255,0.4)', fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <Image size={16} /> {t('config.sponsor_placeholder')}
                </div>
              )}
              <input type="file" id="logoInputConfig" style={{ display: 'none' }} accept="image/*" onChange={handleLogoUpload} />

              <p style={{ color: 'rgba(255,255,255,0.6)', fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 12 }}>
                🥈 {t('config.cosponsors_label')}
              </p>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
                 {sponsors.map((sp, idx) => (
                    <div key={idx} style={{ position: 'relative' }}>
                       <img src={sp} style={{ height: 40, width: 80, objectFit: 'contain', background: 'rgba(255,255,255,0.05)', borderRadius: 6, padding: 4 }} />
                       <button onClick={() => setSponsors(sponsors.filter((_, i) => i !== idx))} style={{ position:'absolute', top: -6, right: -6, background:'#ef4444', color:'#fff', border:'none', borderRadius:'50%', width: 18, height: 18, cursor:'pointer' }}><X size={10}/></button>
                    </div>
                 ))}
                 {sponsors.length < 4 && (
                    <div onClick={() => document.getElementById('sponsorInput').click()} style={{ height: 40, width: 80, border: '1px dashed rgba(255,255,255,0.15)', borderRadius: 6, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: 'rgba(255,255,255,0.4)' }}>+</div>
                 )}
              </div>
              <input type="file" id="sponsorInput" style={{ display: 'none' }} accept="image/*" onChange={async (e)=>{
                  if(e.target.files && e.target.files[0]) {
                     const canvas = document.createElement('canvas');
                     const img = new window.Image();
                     img.onload = () => {
                        let w=img.width, h=img.height; if(w>150){ h=h*(150/w); w=150; }
                        canvas.width=w; canvas.height=h; const ctx=canvas.getContext('2d'); ctx.drawImage(img,0,0,w,h);
                        const b64 = canvas.toDataURL('image/jpeg', 0.6);
                        setSponsors([...sponsors, b64]);
                        // Revocar la URL blob para liberar memoria (V-03)
                        URL.revokeObjectURL(img.src);
                     };
                     img.src = URL.createObjectURL(e.target.files[0]);
                  }
              }} />
          </Card>

          {/* Spin button */}
          <button
            onClick={() => mode === 'ai' ? onAISpin(winners, aiPrompt, unique, keyword, minMentions) : onSpin(winners, unique, keyword, minMentions)}
            style={{ width: '100%', padding: '18px', borderRadius: 16, fontWeight: 900, fontSize: 16, border: 'none', cursor: 'pointer',
              background: mode === 'ai' ? 'linear-gradient(135deg,#7c3aed,#2563eb)' : '#22c55e',
              color: mode === 'ai' ? '#fff' : '#000',
              boxShadow: mode === 'ai' ? '0 0 30px rgba(124,58,237,0.4)' : '0 0 30px rgba(34,197,94,0.3)',
            }}>
            {mode === 'ai' ? <><BrainCircuit size={18} style={{ display: 'inline', marginRight: 8 }} /> {t('config.btn.ai')}</> : <><Zap size={18} style={{ display: 'inline', marginRight: 8 }} /> {t('config.btn.spin')}</>}
          </button>
          {/* 💎 Costo estimado del sorteo con IA */}
          {mode === 'ai' && (
            <div style={{ textAlign: 'center', marginTop: 8, fontSize: 12, color: 'rgba(167,139,250,0.75)', fontWeight: 600 }}>
              {user?.isAdmin
                ? <span>💎 ∞ (Admin — sin costo)</span>
                : <span>{t('config.ai_cost').replace('{cost}', aiCost)} <span style={{ color: 'rgba(255,255,255,0.35)' }}>({aiPoolSize.toLocaleString()} comentarios)</span></span>
              }
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// ─── Spin Screen Animado V2 ──────────────────────────────────────────────────

const RouletteColumn = ({ winner, comments, index, theme, isLight, fx }) => {
    const [scrolling, setScrolling] = useState(false);
    
    // Generar padding de nombres falsos (min 30 max 50)
    const fakeCount = 40 + (index * 10); 
    const itemHeight = 60; // Altura de cada slot
    
    const [items, setItems] = useState([]);
    
    useEffect(() => {
        let fakes = [];
        if (comments && comments.length > 0) {
            for (let i = 0; i < fakeCount; i++) {
                fakes.push(comments.at(Math.floor(Math.random() * comments.length))?.user || 'User_' + i);
            }
        } else {
            for (let i = 0; i < fakeCount; i++) fakes.push('Participante_' + i);
        }
        fakes.push(winner ? winner.user : 'GANADOR');
        setItems(fakes);
        
        // Disparar animación
        setTimeout(() => setScrolling(true), 100);
    }, [comments, winner, fakeCount]);

    const targetHeight = -(items.length - 1) * itemHeight;

    return (
        <div style={{ flex: 1, minWidth: 200, height: itemHeight * 3, background: isLight ? 'rgba(255,255,255,0.7)' : 'rgba(0,0,0,0.4)', backdropFilter: 'blur(10px)', border: `2px solid ${fx.c}`, borderRadius: 16, overflow: 'hidden', position: 'relative', boxShadow: isLight ? 'none' : `0 0 30px ${fx.c}40` }}>
            {/* Sombras de barril para dar profundidad 3D */}
            <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: '30%', background: isLight ? 'linear-gradient(to bottom, white, transparent)' : 'linear-gradient(to bottom, #000, transparent)', zIndex: 2 }} />
            <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: '30%', background: isLight ? 'linear-gradient(to top, white, transparent)' : 'linear-gradient(to top, #000, transparent)', zIndex: 2 }} />
            
            <div style={{
                transition: scrolling ? `transform ${3 + index * 0.5}s cubic-bezier(0.1, 0.9, 0.2, 1)` : 'none',
                transform: scrolling ? `translateY(${targetHeight + itemHeight}px)` : 'translateY(0px)',
                marginTop: itemHeight, // Offset visual para que quede en el centro cuando la lista de translateY llegue a su target
            }}>
                {items.map((str, i) => (
                    <div key={i} style={{ height: itemHeight, display: 'flex', alignItems: 'center', justifyContent: 'center', color: (i === items.length - 1) ? fx.c : (isLight ? '#555' : '#aaa'), fontSize: (i === items.length - 1) ? 24 : 18, fontWeight: (i === items.length - 1) ? 900 : 500, fontFamily: fx.font }}>
                        @{str}
                    </div>
                ))}
            </div>
        </div>
    );
};

const SpinScreen = ({ isAI, onDone, theme = 'gold', countdownDuration = 0, winners = [], comments = [], brandLogo, aiPrompt = '' }) => {
  const [scrambleNames, setScrambleNames] = useState([]);

  useEffect(() => {
    let names = comments.map(c => c.user || c.username);
    if (!names || names.length === 0) names = ['@usuario_1', '@usuario_2', '@usuario_3'];
    if (winners && winners[0] && winners[0].user && !names.includes(winners[0].user)) {
      names.push(winners[0].user);
    }
    setScrambleNames(names);
  }, [comments, winners]);

  return (
    <CinematicDrawEngine
      names={scrambleNames}
      winner={winners && winners[0] ? winners[0] : null}
      onDone={onDone}
      theme={theme}
      brandLogo={brandLogo}
      isAI={isAI}
      aiPrompt={aiPrompt}
      totalComments={comments.length}
    />
  );
};

const imageUrlToBase64 = async (url) => {
  if (!url) return null;
  if (url.startsWith('data:')) return url;
  try {
    const separator = url.includes('?') ? '&' : '?';
    const busterUrl = `${url}${separator}cb=${Date.now()}`;
    const resp = await fetch(busterUrl, { mode: 'cors' });
    if (!resp.ok) throw new Error(`HTTP error ${resp.status}`);
    const blob = await resp.blob();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('FileReader error'));
      reader.readAsDataURL(blob);
    });
  } catch (err) {
    console.warn(`[Base64 Conversion] Failed with cacheBuster for (${url}):`, err.message);
    try {
      const resp = await fetch(url, { mode: 'cors' });
      if (!resp.ok) throw new Error(`HTTP error ${resp.status}`);
      const blob = await resp.blob();
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('FileReader error'));
        reader.readAsDataURL(blob);
      });
    } catch (err2) {
      console.warn(`[Base64 Conversion] Failed fallback for (${url}):`, err2.message);
      return null;
    }
  }
};

const escapeXmlHelper = (unsafe) => {
  if (!unsafe) return '';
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
};

const getFallbackAvatarHelper = (username, accentColor = '#22c55e') => {
  const initial = escapeXmlHelper((username || 'U').replace('@', '').substring(0, 1).toUpperCase());
  const escapedColor = escapeXmlHelper(accentColor);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
    <circle cx="50" cy="50" r="50" fill="${escapedColor}"/>
    <text x="50%" y="50%" dominant-baseline="central" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-size="44" font-weight="900" fill="#000">${initial}</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
};

const ACCENT_COLORS_HELPER = {
  fut: '#f59e0b',
  cosmic: '#a855f7',
  spacex: '#38bdf8',
  orbital: '#06b6d4',
  vault: '#10b981',
  f1: '#ef4444',
  cyber: '#22c55e',
  casino: '#fbbf24',
  glass: '#0f172a',
  sports: '#ef4444',
  neon: '#d946ef',
  gold: '#eedd82',
};

const WinnerScreen = ({ isFinalized, creatorName, winners, isAI, aiPrompt, runId, onNewRaffle, onSamePost, brandLogo, theme, sponsors, postUrl, raffleName, totalComments, isPublic }) => {
  const { t } = useTranslation();
  const captureRef = useRef(null);
  const [isSharing, setIsSharing] = useState(false);
  const [hostedUrl, setHostedUrl] = useState(null);
  const [isCapturing, setIsCapturing] = useState(false);

  const [capturedWinners, setCapturedWinners] = useState(null);
  const [capturedBrandLogo, setCapturedBrandLogo] = useState(null);
  const [capturedFavicon, setCapturedFavicon] = useState(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (isFinalized && !hostedUrl && runId) getOrUploadImage().catch(() => {});
    }, 1500);
    return () => clearTimeout(timer);
  }, [runId, isFinalized]);

  const getOrUploadImage = async () => {
    if (hostedUrl) return hostedUrl;
    setIsCapturing(true);

    // Convertir imágenes a base64 para evitar errores de tainteo de canvas en Safari
    let faviconB64 = null;
    try {
      faviconB64 = await imageUrlToBase64('/favicon.png');
    } catch (e) {
      console.warn('Error converting favicon to base64:', e);
    }

    let brandLogoB64 = null;
    if (brandLogo) {
      try {
        brandLogoB64 = await imageUrlToBase64(brandLogo);
      } catch (e) {
        console.warn('Error converting brandLogo to base64:', e);
      }
    }

    let winnersB64 = [];
    if (winners && winners.length > 0) {
      winnersB64 = await Promise.all(winners.map(async (w) => {
        if (w.avatar) {
          try {
            const b64Avatar = await imageUrlToBase64(w.avatar);
            if (b64Avatar) {
              return { ...w, avatar: b64Avatar };
            }
          } catch (e) {
            console.warn('Error converting avatar to base64:', e);
          }
        }
        // Si falló o no existe, usamos el fallback en formato data: URI
        const accent = ACCENT_COLORS_HELPER[theme] || '#f59e0b';
        const fallback = getFallbackAvatarHelper(w.user, accent);
        return { ...w, avatar: fallback };
      }));
    } else {
      winnersB64 = winners;
    }

    setCapturedWinners(winnersB64);
    setCapturedBrandLogo(brandLogoB64 || null); // null para fallback seguro si falla
    setCapturedFavicon(faviconB64);

    // Esperar a que React renderice las imágenes en base64 en el DOM
    await new Promise(resolve => setTimeout(resolve, 150));

    try {
      const { toJpeg } = await import('html-to-image');
      // skipFonts: true evita que html-to-image inyecte un <style> con fontEmbedCSS en el DOM
      let dataUrl;
      try {
        dataUrl = await toJpeg(captureRef.current, { cacheBust: true, skipFonts: true, style: { background: '#09090b', margin: '0' }, pixelRatio: 0.4, quality: 0.6 });
      } catch (firstErr) {
        console.warn('First toJpeg call failed, retrying...', firstErr.message);
        await new Promise(resolve => setTimeout(resolve, 100));
        dataUrl = await toJpeg(captureRef.current, { cacheBust: true, skipFonts: true, style: { background: '#09090b', margin: '0' }, pixelRatio: 0.4, quality: 0.6 });
      }

      const uniqueName = `flyer_${runId || Date.now()}_${Math.floor(Math.random()*1000)}.png`;
      const resp = await secureFetch(`${CF_BASE}/uploadFlyer`, {
        method:  'POST',
        body:    JSON.stringify({ filename: uniqueName, dataUrl, runId: runId, theme, sponsors, brandLogo, isPublic })
      });
      const result = await resp.json();
      if (!result.ok) throw new Error(result.error);
      setHostedUrl(result.url);
      return result.url;
    } finally {
      setIsCapturing(false);
    }
  };

  const handleShareResult = async (net) => {
    setIsSharing(net);
    try {
      await getOrUploadImage();
      const certLink = runId ? `https://fairdrawapp.com/cert/${runId}` : hostedUrl;
      const text = `🎉 ¡Tenemos ganador en FairDraw! Felicidades @${winners[0]?.user} 🏆

Transparencia garantizada.`;
      
      if (Capacitor.isNativePlatform() || navigator.share) {
         try {
            await (Capacitor.isNativePlatform() ? Share.share({ title: 'Ganador FairDraw', text: `${text}


`, url: certLink, dialogTitle: 'Compartir Ganador' }) : navigator.share({ title: 'Ganador FairDraw', text: text, url: certLink }));
            return;
         } catch (e) { if (e.name !== 'AbortError') console.warn(e); }
      }
      navigator.clipboard.writeText(`${text}


${certLink}`);
      alert(`¡Link copiado al portapapeles!`);
    } catch (err) {
      console.error('[handleShareResult Error]', err);
      alert(`Error subiendo diseño: ${err.message || err}`);
    } finally { setIsSharing(false); }
  };

  return (
    <div style={{ maxWidth: 680, margin: '0 auto', padding: '40px 10px', textAlign: 'center' }}>
      <div style={{ position: 'fixed', inset: 0, pointerEvents: 'none', overflow: 'hidden', zIndex: 0 }}>
        {[...Array(40)].map((_, i) => (
          <div key={i} style={{ position: 'absolute', width: 8, height: 8, borderRadius: i % 3 === 0 ? '50%' : 2, left: `${Math.random() * 100}%`, background: ['#22c55e','#fbbf24','#a78bfa','#38bdf8','#f472b6'].at(i % 5), animation: `confettiFall ${2 + Math.random() * 2}s linear ${Math.random() * 2}s forwards`, opacity: 0.8 }} />
        ))}
      </div>

      <div style={{ position: 'relative', zIndex: 1 }}>
        <div ref={captureRef} style={{ background: '#09090b', padding: '0px', width: '100%', margin: '0 auto' }}>
            <WinnerCard 
                winners={isCapturing ? (capturedWinners || winners) : winners} 
                isAI={isAI} aiPrompt={aiPrompt} 
                runId={runId} 
                theme={theme} 
                brandLogo={isCapturing ? capturedBrandLogo : brandLogo} 
                sponsors={sponsors} 
                isPublic={isPublic} 
                postUrl={postUrl}
                raffleName={raffleName}
                creatorName={creatorName}
                totalComments={totalComments}
                forceSafeAvatars={isCapturing}
                faviconBase64={isCapturing ? capturedFavicon : null}
            />
        </div>

        <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap', marginTop: 24, marginBottom: 24 }}>
          <button disabled={isSharing !== false} onClick={() => handleShareResult('General')} style={{ background: 'rgba(56,189,248,0.1)', border: '1px solid rgba(56,189,248,0.3)', borderRadius: 12, padding: '14px 28px', color: '#38bdf8', display: 'flex', alignItems: 'center', gap: 10, cursor: isSharing !== false ? 'wait' : 'pointer', transition: '0.2s', fontWeight: 700, fontSize: 15 }}>
            {isSharing !== false ? <Loader2 size={20} style={{ animation: 'spin 1s linear infinite', color: '#38bdf8' }} /> : t('win.share')}
          </button>
        </div>

        <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
          <Btn onClick={onSamePost}>
             {t('win.repeat')}
          </Btn>
          <Btn variant="secondary" onClick={onNewRaffle}>
             {t('win.new')}
          </Btn>
        </div>
      </div>
    </div>
  );
};

// ─── Recording Screen ─────────────────────────────────────────────────────────
const RecordingScreen = ({ onStartSpin, brandLogo, isReady = true }) => {
    const { t } = useTranslation();
    const [tab, setTab] = useState('ios');
    return (
      <div style={{ minHeight: '80vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 24, textAlign: 'center', position: 'relative' }}>
        {brandLogo && (
          <img src={brandLogo} alt="Sponsor" crossOrigin="anonymous" style={{ position: 'absolute', top: 30, maxHeight: 40, opacity: 0.5, filter: 'grayscale(100%) brightness(200%)' }} />
        )}
        <div style={{ fontSize: 60, marginBottom: 20 }}>🎥</div>
        <h2 style={{ fontSize: 24, fontWeight: 900, marginBottom: 12, color: '#fff' }}>{t('recording.title') || '¡Prepara tu cámara!'}</h2>
          <p style={{ color: 'rgba(255,255,255,0.7)', fontSize: 14, maxWidth: 400, marginBottom: 30, lineHeight: 1.5 }}>
            {t('recording.desc') || 'Te sugerimos grabar la pantalla para publicarlo como evidencia de transparencia en tus redes.'}
          </p>

        <div style={{ background: 'rgba(255,255,255,0.05)', borderRadius: 16, width: '100%', maxWidth: 400, marginBottom: 40, border: '1px solid rgba(255,255,255,0.1)', overflow: 'hidden' }}>
          <div style={{ display: 'flex', borderBottom: '1px solid rgba(255,255,255,0.1)' }}>
               <button onClick={() => setTab('ios')} style={{ flex: 1, padding: 12, background: tab === 'ios' ? 'rgba(255,255,255,0.1)' : 'transparent', color: tab === 'ios' ? '#fff' : '#888', fontWeight: 700, border: 'none', borderRight: '1px solid rgba(255,255,255,0.1)', cursor: 'pointer' }}>📱 iOS</button>
               <button onClick={() => setTab('android')} style={{ flex: 1, padding: 12, background: tab === 'android' ? 'rgba(255,255,255,0.1)' : 'transparent', color: tab === 'android' ? '#fff' : '#888', fontWeight: 700, border: 'none', borderRight: '1px solid rgba(255,255,255,0.1)', cursor: 'pointer' }}>🤖 Android</button>
               <button onClick={() => setTab('pc')} style={{ flex: 1, padding: 12, background: tab === 'pc' ? 'rgba(255,255,255,0.1)' : 'transparent', color: tab === 'pc' ? '#fff' : '#888', fontWeight: 700, border: 'none', cursor: 'pointer' }}>💻 PC/Mac</button>
            </div>
            <div style={{ padding: 20, textAlign: 'start', minHeight: 120 }}>
               {tab === 'ios' && (
                   <ol style={{ paddingLeft: 20, margin: 0, fontSize: 13, color: '#e6edf3', display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <li>{t('rec.ios.1')}</li>
                      <li>{renderSafeTranslation(t('rec.ios.2'))}</li>
                      <li>{t('rec.ios.3')}</li>
                   </ol>
               )}
               {tab === 'android' && (
                   <ol style={{ paddingLeft: 20, margin: 0, fontSize: 13, color: '#e6edf3', display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <li>{t('rec.and.1')}</li>
                      <li>{renderSafeTranslation(t('rec.and.2'))}</li>
                      <li>{t('rec.and.3')}</li>
                   </ol>
               )}
               {tab === 'pc' && (
                   <ol style={{ paddingLeft: 20, margin: 0, fontSize: 13, color: '#e6edf3', display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <li>{renderSafeTranslation(t('rec.pc.1'))}</li>
                      <li>{renderSafeTranslation(t('rec.pc.2'))}</li>
                      <li>{renderSafeTranslation(t('rec.pc.3'))}</li>
                   </ol>
               )}
            </div>
          </div>
          <Btn onClick={onStartSpin} disabled={!isReady} style={{ padding: '16px 32px', fontSize: 16, opacity: isReady ? 1 : 0.5, cursor: isReady ? 'pointer' : 'not-allowed' }}>
            {isReady ? (t('rec.btn') || "¡Ya estoy grabando, Sortear!") : t('recording.analyzing_ai')}
        </Btn>
      </div>
    );
};

// ─── APP CONTROLLER ───────────────────────────────────────────────────────────
export default function App() {
  const { t, lang, setLang } = useTranslation();
  
  // RTL Support for Arabic
  useEffect(() => {
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);
  const [user,        setUser]        = useState(undefined); // undefined = loading, null = logged out
  const [isLoading,   setIsLoading]   = useState(false);
  const [authChecked, setAuthChecked] = useState(false);
  const [freeWinners, setFreeWinners] = useState(1);
  const [sharedUrl, setSharedUrl] = useState('');

  // ─── Dynamic SEO Meta Tags ──────────────────────────────────────────────────
  useEffect(() => {
    const isLogged = user && !user.isGuest;
    const title = isLogged ? `Dashboard | FairDraw - ${t('nav.logout')}` : `FairDraw | ${t('landing.title') || 'Sorteos Transparentes'}`;
    const desc = isLogged ? 'Panel de control de FairDraw para extraer comentarios y elegir ganadores con Inteligencia Artificial.' : 'Extrae hasta 50,000 comentarios de Instagram y TikTok y elige al ganador con la Inteligencia Artificial de FairDraw.';
    
    document.title = title;
    
    // Update Meta Description
    let metaDesc = document.querySelector('meta[name="description"]');
    if (!metaDesc) {
      metaDesc = document.createElement('meta');
      metaDesc.name = 'description';
      document.head.appendChild(metaDesc);
    }
    metaDesc.content = desc;
    
    // Update Meta Robots
    let metaRobots = document.querySelector('meta[name="robots"]');
    if (!metaRobots) {
      metaRobots = document.createElement('meta');
      metaRobots.name = 'robots';
      document.head.appendChild(metaRobots);
    }
    metaRobots.content = isLogged ? 'noindex, nofollow' : 'index, follow';
  }, [user, lang, t]);

  // Intent to catch return from Google Redirect
  useEffect(() => {
    // Inicializar RevenueCat en Native
    if (Capacitor.isNativePlatform() && user && !user.isGuest) {
      import('@revenuecat/purchases-capacitor').then(({ Purchases }) => {
        Purchases.setLogLevel({ level: "DEBUG" });
        
        const rcKey = Capacitor.getPlatform() === 'ios'
          ? import.meta.env.VITE_REVENUECAT_IOS_KEY
          : import.meta.env.VITE_REVENUECAT_ANDROID_KEY;

        if (rcKey) {
          Purchases.configure({ apiKey: rcKey }).then(() => {
            Purchases.logIn({ appUserID: user.uid });
            console.log('[RevenueCat App.jsx] Sesión del usuario vinculada');
          }).catch(e => console.error("Error al configurar RevenueCat en App.jsx:", e));
        } else {
          console.warn("[RevenueCat App.jsx] API Key no disponible para la plataforma activa.");
        }
      });
    }
    // Inicializar RevenueCat Web SDK (Stripe)
    if (!Capacitor.isNativePlatform() && user && !user.isGuest) {
      const rcWebKey = import.meta.env.VITE_REVENUECAT_WEB_KEY;
      if (rcWebKey) {
        import('@revenuecat/purchases-js').then(({ Purchases }) => {
          window.__rcWeb = Purchases.configure(rcWebKey, user.uid);
          console.log('[RevenueCat Web] Inicializado para uid:', user.uid);
        }).catch(e => console.error('[RevenueCat Web] Setup Error:', e));
      }
    }
    const checkRedirect = async () => {
      try {
        const { auth, getRedirectResult } = await import('./firebase.js');
        const result = await getRedirectResult(auth);
        if (result?.user) {
          console.log("Redirect success:", result.user.email);
          setUser({ name: result.user.displayName, avatar: result.user.photoURL, email: result.user.email, uid: result.user.uid });
        }
      } catch (err) {
        console.error("Redirect check failed:", err);
      }
    };
    checkRedirect();
  }, []);

  // Escuchar el evento onShareIntent (del intent nativo de Android o Capacitor) decodificando de forma segura
  useEffect(() => {
    const handleShare = (event) => {
      let rawUrl = '';
      if (event.detail && event.detail.b64url) {
        // Formato seguro decodificado en Base64 desde MainActivity.java
        try {
          rawUrl = atob(event.detail.b64url);
        } catch (e) {
          console.error('[ShareIntent] Error decodificando Base64:', e);
          return;
        }
      } else if (event.detail && typeof event.detail === 'string') {
        // Fallback para CustomEvent manual
        rawUrl = event.detail;
      } else if (event.b64url) {
        // Formato directo enviado desde el bridge nativo de Android
        try {
          rawUrl = atob(event.b64url);
        } catch (e) {
          console.error('[ShareIntent] Error decodificando Base64 directo:', e);
          return;
        }
      } else if (typeof event.detail === 'string') {
        rawUrl = event.detail;
      }

      if (rawUrl) {
        const urlMatch = rawUrl.match(/https?:\/\/[^\s]+/);
        if (urlMatch) {
          const candidateUrl = urlMatch[0];
          // [9] Validar dominio antes de permitir propagación
          if (isValidShareUrl(candidateUrl)) {
            setSharedUrl(candidateUrl);
            setScreen('url');
          } else {
            console.warn('[ShareIntent] URL rechazada por dominio no permitido:', candidateUrl.substring(0, 60));
          }
        }
      }
    };

    window.addEventListener('onShareIntent', handleShare);

    // Escuchar el ShareTarget nativo de Capacitor
    if (window.Capacitor?.isNativePlatform()) {
      import('@capgo/capacitor-share-target').then(({ ShareTarget }) => {
        ShareTarget.addListener('shareReceived', (data) => {
          const sharedText = data.text || data.url || '';
          const urlMatch = sharedText.match(/https?:\/\/[^\s]+/);
          if (urlMatch) {
            const candidateUrl = urlMatch[0];
            if (!isValidShareUrl(candidateUrl)) {
              console.warn('[ShareIntent] URL rechazada por dominio no permitido:', candidateUrl.substring(0, 60));
              return;
            }
            setScreen('url');
            setTimeout(() => {
              window.dispatchEvent(new CustomEvent('onShareIntent', { detail: candidateUrl }));
            }, 300);
          }
        });
      }).catch(console.warn);
    }

    return () => {
      window.removeEventListener('onShareIntent', handleShare);
    };
  }, []);


  const [liveCount,    setLiveCount]   = useState(0);
  const [totalExpected, setTotalExpected] = useState(0);

  // ─ 💎 Coins — listener en tiempo real de Firestore ─
  const [coins,        setCoins]       = useState(null);  // null = loading
  const [showPricing,  setShowPricing] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [currentRunId, setCurrentRunId] = useState(null);
  const [currentPrompt, setCurrentPrompt] = useState('');
  const [pendingCancelActiveRun, setPendingCancelActiveRun] = useState(null); // { url, plat }
  const [confirmationData, setConfirmationData] = useState(null); // { runId, totalComments, estimatedComments, requiredCoins, extraCoins, url, plat }



  // Escuchar saldo de 💎 en tiempo real y mapeo geográfico (Silent Region Mapping)
  useEffect(() => {
    if (!user?.uid) return;
    let unsub;
    Promise.all([
      import('./firebase.js'),
      import('firebase/firestore'),
    ]).then(([{ db }, { doc, onSnapshot, updateDoc }]) => {
      unsub = onSnapshot(
        doc(db, 'users', user.uid),
        snap => {
          if (snap.exists()) {
            const data = snap.data();
            setCoins(data.coins ?? 0);
            
            // Sync user object with Firestore fields like region, acceptedTermsAt, plan and planExpiresAt
            setUser(u => {
              if (!u) return null;
              const next = { ...u };
              let changed = false;
              
              if (data.acceptedTermsAt && next.acceptedTermsAt !== data.acceptedTermsAt) {
                next.acceptedTermsAt = data.acceptedTermsAt;
                changed = true;
              }
              if (data.region && next.region !== data.region) {
                next.region = data.region;
                changed = true;
              }
              const dbPlan = data.plan || 'none';
              if (next.plan !== dbPlan) {
                next.plan = dbPlan;
                changed = true;
              }
              const dbPlanExpires = data.planExpiresAt || null;
              if (next.planExpiresAt !== dbPlanExpires) {
                next.planExpiresAt = dbPlanExpires;
                changed = true;
              }
              if (data.isSuspended !== next.isSuspended) {
                next.isSuspended = !!data.isSuspended;
                changed = true;
              }
              return changed ? next : u;
            });

            // ─── Silently lock Region on First Run ───
            if (!data.region) {
               const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
               secureFetch(`${CF_BASE}/setUserRegion`, {
                 method: 'POST',
                 body: JSON.stringify({ timezone: tz })
               }).catch(console.warn);
            }
          } else {
            setCoins(0);
          }
        },
        err  => console.warn('[coins listener]', err)
      );
    }).catch(console.warn);
    return () => unsub?.();
  }, [user?.uid, user?.region]);

  // ─ Firebase auth listener — restores session on reload ─
  useEffect(() => {
    let unsub;
    import('./firebase.js').then(({ auth, onAuthStateChanged, getRedirectResult }) => {
      // Check if user is returning from a signInWithRedirect
      getRedirectResult(auth).then(async result => {
        if (result?.user) {
          const token = await result.user.getIdTokenResult();
          setUser({ name: result.user.displayName, avatar: result.user.photoURL, email: result.user.email, uid: result.user.uid, isAdmin: !!token.claims.admin, firebaseUser: result.user });
        }
      }).catch(console.error);

      // Listen for auth state (persists across reloads)
      unsub = onAuthStateChanged(auth, async (firebaseUser) => {
        if (firebaseUser) {
          const token = await firebaseUser.getIdTokenResult(); setUser({ name: firebaseUser.displayName, avatar: firebaseUser.photoURL, email: firebaseUser.email, uid: firebaseUser.uid, isAdmin: !!token.claims.admin, firebaseUser: firebaseUser });
        } else {
          setUser(null);
        }
        setAuthChecked(true);
      });
    }).catch(() => setAuthChecked(true));
    return () => unsub?.();
  }, []);

  // ─ App flow ─
  const [screen,   setScreen]   = useState('url');
  const [blogPostSlug, setBlogPostSlug] = useState(null);
  const [postURL,  setPostURL]  = useState('');
  const [creatorName, setCreatorName] = useState('');
  const [platform, setPlatform] = useState(null);
  const [comments, setComments] = useState([]);
  const [winners,  setWinners]  = useState([]);
  const [isAI,     setIsAI]     = useState(false);
  const [error,    setError]    = useState('');
  const [geminiTokensUsed, setGeminiTokensUsed] = useState(0);
  const [brandLogo, setBrandLogo] = useState(null);
  const [sponsors, setSponsors] = useState([]);
  const [theme, setTheme] = useState('fut');
  const [countdownDuration, setCountdownDuration] = useState(3);
  const [raffleName, setRaffleName] = useState('');
  const [isPublic, setIsPublic] = useState(true);
  const [isFinalized, setIsFinalized] = useState(false);
  const [showTestModal, setShowTestModal] = useState(false);

  // Limpieza automática de la URL Blob del brandLogo para prevenir fugas de memoria (V-03)
  useEffect(() => {
    return () => {
      if (brandLogo && brandLogo.startsWith('blob:')) {
        URL.revokeObjectURL(brandLogo);
      }
    };
  }, [brandLogo]);

  // Interceptor global de fetch para detectar sesiones expiradas / errores 401 (V-04)
  useEffect(() => {
    const originalFetch = window.fetch;
    window.fetch = async (...args) => {
      try {
        const response = await originalFetch(...args);
        if (response.status === 401) {
          const urlStr = typeof args[0] === 'string' ? args[0] : (args[0]?.url || '');
          if (urlStr.includes(CF_BASE)) {
            console.warn('[Session Interceptor] 401 Unauthorized detectado desde el backend, cerrando sesión...');
            import('./firebase.js').then(({ auth, signOut }) => {
              signOut(auth).catch(err => console.error('[Session Interceptor] Error al cerrar sesión:', err));
            });
          }
        }
        return response;
      } catch (err) {
        throw err;
      }
    };
    return () => {
      window.fetch = originalFetch;
    };
  }, []);

  // ─ Handlers ─
  const handleLaunchDemo = (demoData) => {
    const winnerHandle = (demoData.winner || '@erickl.rm89').replace('@', '');
    setTheme(demoData.theme || 'gold');
    setIsAI(demoData.isAI ?? true);
    setCurrentPrompt(demoData.aiPrompt || (demoData.isAI ? 'El comentario más creativo y entusiasta del sorteo' : ''));
    setWinners([{
      user: winnerHandle,
      avatar: `https://api.dicebear.com/7.x/avataaars/svg?seed=${winnerHandle}&backgroundColor=b6e3f4`,
      text: '¡Participando en el sorteo de FairDraw! 🎉',
      reason: demoData.isAI ? '[DEMO AI] Seleccionado por alta originalidad, creatividad y redacción destacada.' : undefined
    }]);
    setComments((demoData.candidates || []).map(u => ({
      user: u.replace('@', ''),
      text: 'Participando en el sorteo de FairDraw! 🎉',
      likes: Math.floor(Math.random() * 45) + 1
    })));
    setCurrentRunId(`demo_${Date.now()}`);
    setRaffleName('Sorteo Oficial FairDraw');
    setCreatorName('@fairdrawapp');
    setIsPublic(true);
    setIsFinalized(false);
    setScreen('spin');
  };

  const handleGoogleLogin = async () => {
    setIsLoading(true);
    setError('');
    try {
      const { loginWithGoogle } = await import('./firebase.js');
      const result = await loginWithGoogle();
      // result is null when redirect is used (browser will navigate)
      if (result?.user) {
        const token = await result.user.getIdTokenResult();
        setUser({ name: result.user.displayName, avatar: result.user.photoURL, email: result.user.email, uid: result.user.uid, isAdmin: !!token.claims.admin, firebaseUser: result.user });
        // GTM: sign_up
        window.dataLayer = window.dataLayer || [];
        window.dataLayer.push({ event: 'sign_up', method: 'Google' });
      }
    } catch (e) {
      console.warn('Firebase login falló:', e.code, e.message);
      if (e.code !== 'auth/popup-closed-by-user' && e.code !== 'auth/cancelled-popup-request') {
        setError(e.message || 'Error al iniciar sesión con Google.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleAppleLogin = async () => {
    setIsLoading(true);
    setError('');
    try {
      const { loginWithApple } = await import('./firebase.js');
      const result = await loginWithApple();
      if (result?.user) {
        const token = await result.user.getIdTokenResult();
        setUser({ name: result.user.displayName || 'Apple User', avatar: result.user.photoURL, email: result.user.email, uid: result.user.uid, isAdmin: !!token.claims.admin, firebaseUser: result.user });
        // GTM: sign_up
        window.dataLayer = window.dataLayer || [];
        window.dataLayer.push({ event: 'sign_up', method: 'Apple' });
      }
    } catch (e) {
      console.warn('Apple login falló:', e.code, e.message);
      if (e.code !== 'auth/popup-closed-by-user' && e.code !== 'auth/cancelled-popup-request') {
        setError(e.message || 'Error al iniciar sesión con Apple.');
      }
    } finally {
      setIsLoading(false);
    }
  };


  const handleExtract = async (url, plat, force = false, existingRunId = null) => {
    if (!existingRunId) {
      if (!url) {
        setComments(DEMO_COMMENTS);
        setScreen('config');
        return;
      }

      // [9] Validar que la URL es de Instagram o TikTok antes de cualquier proceso
      if (!isValidShareUrl(url)) {
        setError(t('error.invalid_url'));
        return;
      }

      // 💎 COBRO ANTICIPADO: Bloquear cliente ANTES de llamar la API si no tiene suscripción activa
      const isSubscribed = hasActiveSubscription(user);
      if (!user?.isAdmin && !isSubscribed) {
        setError(t('error.no_subscription'));
        setShowPricing(true);
        return;
      }
    }

    setPostURL(url);
    setPlatform(plat);
    setLiveCount(0);
    setCurrentRunId(existingRunId || null);
    setScreen('extracting');

    try {
      // Obtener Firebase ID Token para autenticar con Cloud Functions
      let firebaseIdToken = null;
      try {
        const { auth }   = await import('./firebase.js');
        firebaseIdToken  = await auth.currentUser?.getIdToken();
      } catch { /* sin firebase */ }

      if (!firebaseIdToken) throw new Error('no_token');

      setTotalExpected(0);
      const result = await scrapeComments(url, plat, firebaseIdToken, (c, t) => {
        setLiveCount(c);
        // Show ~75% of the Instagram-reported total — the scraper captures ~78% of comments
        // (the rest are nested replies or private accounts). Showing 75% sets accurate expectations.
        if (t) setTotalExpected(Math.round(t * 0.75));
      }, lang, force, existingRunId);
      
      if (result?.status === 'PENDING_CONFIRMATION') {
        setConfirmationData({
          runId: result.runId,
          totalComments: result.totalComments,
          estimatedComments: result.estimatedComments,
          requiredCoins: result.requiredCoins,
          extraCoins: result.extraCoins,
          url,
          plat
        });
        setScreen('url');
        return;
      }

      setComments(result.comments);
      setCurrentRunId(result.runId);
      if (result.url) setPostURL(result.url);
      
      const owner = result.creatorName || result.comments?.find(c => c.postOwner)?.postOwner;
      if (owner) {
          setCreatorName('@' + owner.replace('@', ''));
      } else {
          setCreatorName(''); // Ensure it resets if not found
      }
      
      setScreen('config');
    } catch (e) {
      if (e.message.startsWith('ApifyFailed:')) {
        const [, failedRunId, failStatus] = e.message.split(':');
        setError(t('error.failed_refunded').replace('{status}', failStatus));
        
        try {
          // Reembolso Automático
          const { auth } = await import('./firebase.js');
          await secureFetch(`${CF_BASE}/refundFailedRun`, {
            method: 'POST',
            body: JSON.stringify({ runId: failedRunId })
          });
          setError(t('error.failed_refunded').replace('{status}', failStatus));
        } catch(refErr) {
          setError(t('error.failed_support').replace('{status}', failStatus));
        }
      } else if (e.message === 'already_running') {
        setScreen('url');
        setPendingCancelActiveRun({ url, plat, activeRunId: e.activeRunId });
      } else if (e.message === 'MASSIVE_DRAW_DETECTED') {
        setError(t('error.massive_draw_detected') || 'Sorteo Masivo Detectado. Para extraer más de 50,000 comentarios, el costo es de X diamantes por cada 10,000 comentarios adicionales.');
      } else if (e.message === 'NO_SESSIONS_AVAILABLE') {
        setError(t('error.no_sessions_available'));
      } else if (e.message === 'no_token') {
        setError(t('error.no_token'));
      } else if (e.message === 'NO_SUBSCRIPTION') {
        setError(t('error.no_subscription'));
        setShowPricing(true);
        setScreen('url');
        return;
      } else if (e.message === 'INSUFFICIENT_COINS') {
        setError(t('error.no_coins'));
        setShowPricing(true);
        setScreen('url');
        return;
      } else if (e.message === 'empty') {
        setError(t('error.empty'));
      } else {
        const msg = (e.message || '').toLowerCase();
        if (msg.includes('fetch') || msg.includes('cors') || msg.includes('http') || msg.includes('network') || msg.includes('conn') || msg.includes('timeout') || msg.includes('axio')) {
          setError(t('error.network'));
        } else {
          setError(t('error.generic').replace('{message}', e.message));
        }
      }
      setScreen('url');
    }
  };

  // Auto-start extraction if user pasted a URL on the landing page before logging in
  useEffect(() => {
    if (user?.uid && authChecked) {
      const pendingUrl = sessionStorage.getItem('pending_extraction_url');
      const pendingPlat = sessionStorage.getItem('pending_extraction_platform');
      if (pendingUrl && pendingPlat) {
        sessionStorage.removeItem('pending_extraction_url');
        sessionStorage.removeItem('pending_extraction_platform');
        setPostURL(pendingUrl);
        setPlatform(pendingPlat);
        // Delay slightly to ensure states are fully synced and layout is ready
        setTimeout(() => {
          handleExtract(pendingUrl, pendingPlat);
        }, 100);
      }
    }
  }, [user?.uid, authChecked]);

  const handleConfirmDraw = async () => {
    if (!confirmationData) return;
    const { runId, url, plat } = confirmationData;
    setConfirmationData(null);
    setScreen('extracting');
    try {
      let firebaseIdToken = null;
      try {
        const { auth } = await import('./firebase.js');
        firebaseIdToken = await auth.currentUser?.getIdToken();
      } catch {}

      if (!firebaseIdToken) throw new Error('no_token');

      // 1. Confirm draw on backend
      const confirmResp = await secureFetch(`${CF_BASE}/confirmDraw`, {
        method: 'POST',
        body: JSON.stringify({ drawId: runId })
      });
      if (!confirmResp.ok) {
        throw new Error('No se pudo confirmar el sorteo en el servidor');
      }

      // 2. Resume scraping
      setTotalExpected(0);
      const result = await scrapeComments(url, plat, firebaseIdToken, (c, t) => {
        setLiveCount(c);
        if (t) setTotalExpected(Math.round(t * 0.75));
      }, lang, false, runId);
      setComments(result.comments);
      setCurrentRunId(result.runId);
      
      const owner = result.creatorName || result.comments?.find(c => c.postOwner)?.postOwner;
      if (owner) {
          setCreatorName('@' + owner.replace('@', ''));
      } else {
          setCreatorName('');
      }
      setScreen('config');
    } catch (e) {
      if (e.message === 'NO_SESSIONS_AVAILABLE') {
        setError(t('error.no_sessions_available'));
      } else {
        setError(e.message);
      }
      setScreen('url');
    }
  };

  const handleCancelDraw = async () => {
    if (!confirmationData) return;
    const { runId } = confirmationData;
    setConfirmationData(null);
    try {
      await secureFetch(`${CF_BASE}/cancelDraw`, {
        method: 'POST',
        body: JSON.stringify({ drawId: runId })
      });
    } catch (e) {
      console.warn('Error al cancelar sorteo:', e.message);
    }
    setScreen('url');
  };

  const filterComments = (source, isUnique, kwd, mentions) => {
    let pool = isUnique ? [...new Map(source.map(c => [c.user, c])).values()] : [...source];
    if (kwd && kwd.trim() !== '') {
      const lower = kwd.toLowerCase();
      pool = pool.filter(c => c.text && c.text.toLowerCase().includes(lower));
    }
    if (mentions > 0) {
      pool = pool.filter(c => {
        const match = c.text?.match(/@[\w.]+/g);
        return match && match.length >= mentions;
      });
    }
    return pool;
  };

  const handleSpin = (winnerCount, unique, keyword, minMentions) => {
    setIsAI(false);
    setGeminiTokensUsed(0);
    setScreen('recording');
    let pool = filterComments(comments, unique, keyword, minMentions);
    const picked = [];
    while (picked.length < Math.min(winnerCount, pool.length)) {
      const arr = new Uint32Array(1);
      window.crypto.getRandomValues(arr);
      const rand = arr[0] / (0xffffffff + 1);
      const idx = Math.floor(rand * pool.length);
      picked.push(pool[idx]);
      if (unique) pool.splice(idx, 1);
    }
    setWinners(picked);
  };

  const handleAISpin = async (winnerCount, prompt, unique, keyword, minMentions) => {
    let pool = filterComments(comments, unique, keyword, minMentions);
    const aiCost = calculateAICoins(pool.length);
    const isSubscribed = hasActiveSubscription(user);
    
    const isDemo = !postURL || !currentRunId;

    if (!isDemo) {
      if (!user?.isAdmin && !isSubscribed) {
        setError(t('error.no_subscription'));
        setShowPricing(true);
        setScreen('config');
        return;
      }

      if (!user?.isAdmin && coins !== null && coins < aiCost) {
        setError(t('error.no_coins_ai').replace('{required}', aiCost).replace('{current}', coins ?? 0));
        setShowPricing(true);
        setScreen('config');
        return;
      }
    }

    setIsAI(true);
    setScreen('recording');
    setCurrentPrompt(prompt || 'el más genuino y entusiasta');
    try {
      let criteriaKey = 'most_creative';
      const pLower = (prompt || '').toLowerCase().trim();
      if (pLower.includes('likes') || pLower.includes('curtidas') || pLower.includes('лайков') || pLower.includes('إعجاب') || pLower.includes('me gusta')) {
        criteriaKey = 'most_likes';
      } else if (pLower.includes('gracioso') || pLower.includes('funny') || pLower.includes('engraçado') || pLower.includes('смешной') || pLower.includes('hilarious') || pLower.includes('divertido') || pLower.includes('laughter')) {
        criteriaKey = 'most_funny';
      } else if (pLower.includes('creativo') || pLower.includes('creative') || pLower.includes('criativo') || pLower.includes('креативный') || pLower.includes('original')) {
        criteriaKey = 'most_creative';
      } else if (pLower.includes('genuino') || pLower.includes('enthusiastic') || pLower.includes('entusiasta') || pLower.includes('эмоциональный')) {
        criteriaKey = 'most_enthusiastic';
      } else if (pLower.includes('detallado') || pLower.includes('detailed') || pLower.includes('elaborado') || pLower.includes('largo') || pLower.includes('length')) {
        criteriaKey = 'most_detailed';
      } else if (pLower.includes('positivo') || pLower.includes('positive') || pLower.includes('alegre') || pLower.includes('bueno')) {
        criteriaKey = 'most_positive';
      } else if (pLower.includes('relevante') || pLower.includes('relevant') || pLower.includes('tema')) {
        criteriaKey = 'most_relevant';
      } else if (pLower.includes('random') || pLower.includes('aleatorio') || pLower.includes('azar') || pLower.includes('suerte')) {
        criteriaKey = 'random_fair';
      } else {
        criteriaKey = 'most_creative'; // Default to creative instead of custom
      }

      if (isDemo) {
        // Simular un retardo para la IA
        await new Promise(resolve => setTimeout(resolve, 2000));

        const picked = [];
        let poolCopy = [...pool];
        while (picked.length < Math.min(winnerCount, poolCopy.length)) {
          const arr = new Uint32Array(1);
          window.crypto.getRandomValues(arr);
          const rand = arr[0] / (0xffffffff + 1);
          const idx = Math.floor(rand * poolCopy.length);
          picked.push(poolCopy[idx]);
          if (unique) poolCopy.splice(idx, 1);
        }

        const reasons = {
          most_likes: {
            es: 'Comentario seleccionado por tener la mayor cantidad de interacciones y likes de la comunidad.',
            en: 'Comment selected for having the highest engagement and likes from the community.',
            pt: 'Comentário selecionado por ter o maior número de interações e curtidas da comunidade.',
            ru: 'Комментарий выбран за наибольшее количество взаимодействий и лайков от сообщества.',
            ar: 'تم اختيار التعليق لحصوله على أكبر عدد من التفاعلات والإعجابات من المجتمع.'
          },
          most_funny: {
            es: 'Comentario seleccionado por su gran sentido del humor y originalidad divertida.',
            en: 'Comment selected for its great sense of humor and funny originality.',
            pt: 'Comentário selecionado pelo seu grande senso de humor e originalidade divertida.',
            ru: 'Комментарий выбран за отличное чувство юмора и забавную оригинальность.',
            ar: 'تم اختيار التعليق لحسه الفكاهي الرائع وأصالته المضحكة.'
          },
          most_creative: {
            es: 'Comentario seleccionado por su alta originalidad, creatividad y redacción destacada.',
            en: 'Comment selected for its high originality, creativity, and outstanding writing.',
            pt: 'Comentário selecionado por sua alta originalidade, criatividade e escrita marcante.',
            ru: 'Комментарий выбран за высокую оригинальность, креативность и выдающийся текст.',
            ar: 'تم اختيار التعليق لأصالته العالية وإبداعه وكتابته المتميزة.'
          },
          most_enthusiastic: {
            es: 'Comentario seleccionado por transmitir el mayor entusiasmo, genuinidad y apoyo al creador.',
            en: 'Comment selected for transmitting the highest enthusiasm, genuineness, and support for the creator.',
            pt: 'Comentário selecionado por transmitir o maior entusiasmo, genuinidade e apoio ao criador.',
            ru: 'Комментарий выбран за выражение наибольшего энтузиазма, искренности и поддержки создателя.',
            ar: 'تم اختيار التعليق لنقله أكبر قدر من الحماس والصدق والدعم للمنشئ.'
          },
          most_detailed: {
            es: 'Comentario seleccionado por su nivel de detalle, extensión y aporte estructurado.',
            en: 'Comment selected for its level of detail, length, and structured contribution.',
            pt: 'Comentário selecionado pelo seu nível de detalhe, extensão e contribuição estruturada.',
            ru: 'Комментарий выбран за уровень детализации, длину и структурированный вклад.',
            ar: 'تم اختيار التعليق لمستوى التفصيل والطول والمساهمة المنظمة.'
          },
          most_positive: {
            es: 'Comentario seleccionado por su tono sumamente positivo, constructivo y alegre.',
            en: 'Comment selected for its highly positive, constructive, and cheerful tone.',
            pt: 'Comentário selecionado pelo seu tom altamente positivo, construtivo e alegre.',
            ru: 'Комментарий выбран за исключительно позитивный, конструктивный и жизнерадостный тон.',
            ar: 'تم اختيار التعليق لنقله نبرة إيجابية للغاية وبناءة ومبهجة.'
          },
          most_relevant: {
            es: 'Comentario seleccionado por su alta relevancia con la temática del post.',
            en: 'Comment selected for its high relevance to the post\'s theme.',
            pt: 'Comentário selecionado por sua alta relevância com o tema do post.',
            ru: 'Комментарий выбран за высокую релевантность теме публикации.',
            ar: 'تم اختيار التعليق لمدى ملاءمته العالية لموضوع المنشور.'
          },
          random_fair: {
            es: 'Seleccionado mediante asignación aleatoria equitativa asistida por IA.',
            en: 'Selected through fair random assignment assisted by AI.',
            pt: 'Selecionado por meio de atribuição aleatória justa assistida por IA.',
            ru: 'Выбрано с помощью честного случайного распределения с поддержкой ИИ.',
            ar: 'تم الاختيار من خلال تخصيص عشوائي عادل بمساعدة الذكاء الاصطناعي.'
          }
        };

        const fallbackLang = ['es', 'en', 'pt', 'ru', 'ar'].includes(lang) ? lang : 'es';
        const defaultReason = reasons[criteriaKey]?.[fallbackLang] || reasons.most_creative[fallbackLang];

        setWinners(picked.map(w => ({
          ...w,
          reason: `[DEMO] ${defaultReason}`
        })));
        setGeminiTokensUsed(85);
        return;
      }

      const lightPool = pool.slice(0, 50000).map(c => ({
        user: (c.user || '').slice(0, 128),
        text: (c.text || '').slice(0, 990),
        likes: typeof c.likes === 'number' ? c.likes : 0
      }));

      const resp = await secureFetch(`${CF_BASE}/processAIWinners`, {
        method: 'POST',
        body: JSON.stringify({
          pool: lightPool,
          winnerCount,
          criteriaKey,
          fallbackReason: 'Seleccionado por IA',
          runId: currentRunId,
          language: lang
        })
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error);
      
      setGeminiTokensUsed(data.totalTokens || 0);
      
      // Restablecer avatar original de los ganadores devueltos por el backend
      const enrichedWinners = (data.winners || []).map(w => {
        const original = pool.find(c => c.user === w.user && c.text === w.text) || pool.find(c => c.user === w.user) || {};
        return { ...w, avatar: original.avatar };
      });
      setWinners(enrichedWinners);
    } catch (e) {
      console.error('[AI] Fallo en Backend:', e);
      if (e.message.includes('suscripción') || e.message.includes('subscription') || e.message.includes('403') || e.message === 'NO_SUBSCRIPTION') {
        setError(t('error.no_subscription'));
        setShowPricing(true);
        setScreen('config');
        return;
      }
      if (e.message.includes('insuficiente') || e.message.includes('coins') || e.message.includes('402')) {
        setError(t('error.no_coins_ai').replace('{required}', aiCost).replace('{current}', coins ?? 0));
        setShowPricing(true);
        setScreen('config');
        return;
      }
      const picked = pool.slice().sort(() => {
          const arr = new Uint32Array(1);
          window.crypto.getRandomValues(arr);
          return (arr[0] / (0xffffffff + 1)) - 0.5;
      }).slice(0, winnerCount);
      setWinners(picked.map(w => ({ ...w, reason: t('ai.failed_fallback') })));
    }
  };
  const handleSpinDone = async () => { 
    setScreen('winner'); 
    try {
      const finalWinner = winners[0] || {};
      
      let parsedCreator = creatorName || '';
      if (!creatorName && postURL) {
         if (postURL.includes('tiktok.com/@')) {
             const m = postURL.match(/tiktok\.com\/@([^\/]+)/);
             if (m) parsedCreator = '@' + m[1];
         } else if (postURL.includes('instagram.com/')) {
             const m = postURL.match(/instagram\.com\/([^\/]+)\//);
             if (m && !['reel','reels','p','tv'].includes(m[1])) parsedCreator = '@' + m[1];
         }
      }
      setCreatorName(parsedCreator);

      const resp = await secureFetch(`${CF_BASE}/finalizeSorteo`, {
        method: 'POST',
        body: JSON.stringify({
          runId: currentRunId,
          geminiTokens: geminiTokensUsed || 0,
          winnerUsername: finalWinner.user || '',
          winners: winners,
          url: postURL || '',
          name: raffleName || 'Sorteo Oficial',
          totalComments: comments.length || 0,
          creatorName: parsedCreator,
          isPublic
        })
      });
      const data = await resp.json();
      if (data.finalWinners) setWinners(data.finalWinners);
      setIsFinalized(true);
    } catch (e) {
      console.warn('Error finalizeSorteo:', e);
    }
  };
  const handleNewRaffle = () => { setIsFinalized(false); setScreen('url'); setComments([]); setWinners([]); };
  const handleSamePost  = () => { setIsFinalized(false); setScreen('config'); };
  const handleLogout = async () => {
    try {
      const { logoutUser } = await import('./firebase.js');
      await logoutUser();
    } catch (e) { console.warn('logoutUser:', e); }
    setUser(null); setScreen('url'); setComments([]);
  };

  // ─── Render: Certificado Compartido o Páginas Legales ───
  const [urlParams, setUrlParams] = useState(new URLSearchParams(window.location.search));
  const [currentPath, setCurrentPath] = useState(window.location.pathname);

  useEffect(() => {
    const handlePop = () => {
      setUrlParams(new URLSearchParams(window.location.search));
      setCurrentPath(window.location.pathname);
    };
    window.addEventListener('popstate', handlePop);
    return () => window.removeEventListener('popstate', handlePop);
  }, []);

  // ─── Sincronización bidireccional URL ⇄ Idioma (SEO) ───
  // A. Sincronizar idioma desde la URL en la carga inicial y popstate
  useEffect(() => {
    const pathParts = currentPath.split('/');
    if (pathParts[1] && ['es', 'en', 'pt', 'ru', 'ar'].includes(pathParts[1].toLowerCase())) {
      const pathLang = pathParts[1].toLowerCase();
      if (pathLang !== lang) {
        setLang(pathLang);
      }
    }
  }, [currentPath]);

  // B. Sincronizar la URL cuando el usuario cambia el idioma en el selector
  useEffect(() => {
    const pathParts = window.location.pathname.split('/');
    if (pathParts[1] && ['es', 'en', 'pt', 'ru', 'ar'].includes(pathParts[1].toLowerCase())) {
      const pathLang = pathParts[1].toLowerCase();
      if (pathLang !== lang) {
        pathParts[1] = lang;
        const newPath = pathParts.join('/');
        window.history.pushState({}, '', newPath + window.location.search);
        setCurrentPath(newPath);
      }
    } else if (lang !== 'es') {
      // Prepend el idioma si no es español (idioma por defecto sin prefijo)
      const cleanPath = window.location.pathname === '/' ? '' : window.location.pathname;
      const newPath = `/${lang}${cleanPath}`;
      window.history.pushState({}, '', newPath + window.location.search);
      setCurrentPath(newPath);
    }
  }, [lang]);

  // Redirect old blog subdomains to subfolder
  if (window.location.hostname === 'blog.fairdrawapp.com' || window.location.hostname.startsWith('blog.')) {
    const relativeBlogPath = window.location.pathname === '/' ? '/blog' : `/blog${window.location.pathname}`;
    const targetHost = window.location.hostname === 'blog.fairdrawapp.com' 
      ? 'https://fairdrawapp.com' 
      : `${window.location.protocol}//${window.location.host.replace(/^blog\./, '')}`;
    window.location.href = `${targetHost}${relativeBlogPath}`;
    return null;
  }

  const isBlogPath = currentPath === '/blog' || currentPath.startsWith('/blog/') ||
    /^\/(es|en|pt|ru|ar)\/blog(\/|$)/i.test(currentPath);

  const certId = urlParams.get('cert');
  const page   = isBlogPath ? 'blog' : urlParams.get('page');

  if (certId) {
    return <CertificateRoute runId={certId} />;
  }

  if (page === 'privacy') {
    return <PrivacyPolicy onClose={() => window.location.href = '/'} />;
  }

  if (page === 'terms') {
    return <TermsOfService onClose={() => window.location.href = '/'} />;
  }

  if (page === 'blog') {
    let postSlug = urlParams.get('post');
    if (!postSlug) {
      const pathSegments = currentPath.split('/');
      const blogIndex = pathSegments.indexOf('blog');
      if (blogIndex !== -1 && pathSegments[blogIndex + 1]) {
        postSlug = pathSegments[blogIndex + 1];
      }
    }

    return (
      <main className="app-main" style={{ minHeight: '100vh', background: '#020617' }}>
        <div className="app-bg-aurora">
           <ParticleBackground theme="aurora" />
        </div>
        <BlogView 
          currentSlug={postSlug} 
          onNavigate={(slug) => {
            const pathParts = window.location.pathname.split('/');
            let prefix = '';
            if (pathParts[1] && ['es', 'en', 'pt', 'ru', 'ar'].includes(pathParts[1].toLowerCase())) {
              prefix = `/${pathParts[1].toLowerCase()}`;
            }
            if (slug) {
              window.history.pushState({}, '', `${prefix}/blog/${slug}`);
            } else {
              window.history.pushState({}, '', `${prefix}/blog`);
            }
            setCurrentPath(window.location.pathname);
            setUrlParams(new URLSearchParams(window.location.search));
            window.dispatchEvent(new Event('popstate'));
          }}
          lang={lang}
          onClose={() => {
            const pathParts = window.location.pathname.split('/');
            let prefix = '';
            if (pathParts[1] && ['es', 'en', 'pt', 'ru', 'ar'].includes(pathParts[1].toLowerCase())) {
              prefix = `/${pathParts[1].toLowerCase()}`;
            }
            window.history.pushState({}, '', prefix ? prefix : '/');
            setCurrentPath(prefix ? prefix : '/');
            setUrlParams(new URLSearchParams(''));
            window.dispatchEvent(new Event('popstate'));
          }}
        />
      </main>
    );
  }

  // ─ Render: loading spinner while Firebase checks session ─
  if (user === undefined) {
    return (
      <main style={{ minHeight: '100vh', background: '#020617', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
          <Loader2 size={40} color="#22c55e" className="spin" />
          <p style={{ color: 'rgba(255,255,255,0.4)', fontSize: 14 }}>{t('loading.session')}</p>
        </div>
      </main>
    );
  }

  // ─ Render: landing page ─
  if (!user) {
    return (
      <>
        <SEOLandingPage 
          onLogin={handleGoogleLogin} 
          onLoginApple={handleAppleLogin} 
          onOpenTestModal={() => setShowTestModal(true)}
          isLoading={isLoading} 
          lang={lang} 
          setLang={setLang} 
          error={error} 
          onErrorClose={() => setError('')} 
        />
        <DrawTestModal
          isOpen={showTestModal}
          onClose={() => setShowTestModal(false)}
          onLaunchDemo={handleLaunchDemo}
        />
      </>
    );
  }

  // ─ Check: Suspended User ─
  if (user && user.isSuspended) {
    return (
      <main style={{ minHeight: '100vh', background: '#020617', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
        <div style={{
          background: '#0d1117', border: '1px solid rgba(239,68,68,0.2)',
          borderRadius: 20, padding: 32, maxWidth: 450, width: '100%',
          textAlign: 'center', boxShadow: '0 20px 50px rgba(0,0,0,0.5)',
          fontFamily: 'system-ui, -apple-system, sans-serif'
        }}>
          <div style={{ fontSize: 48, marginBottom: 16 }}>⚠️</div>
          <h2 style={{ fontSize: 22, fontWeight: 900, color: '#f87171', marginBottom: 12 }}>
            {lang === 'es' ? 'Cuenta Suspendida' : lang === 'pt' ? 'Conta Suspensa' : lang === 'ru' ? 'Аккаунт заблокирован' : lang === 'ar' ? 'الحساب معلق' : 'Account Suspended'}
          </h2>
          <p style={{ color: 'rgba(255,255,255,0.6)', fontSize: 14, lineHeight: 1.6, marginBottom: 24 }}>
            {lang === 'es' 
              ? 'Tu cuenta ha sido suspendida permanentemente debido a infracciones de nuestros términos de servicio o por comportamiento abusivo y malas prácticas en la plataforma. De acuerdo con nuestras políticas, esta acción no califica para ningún tipo de reembolso.'
              : lang === 'pt'
              ? 'Sua conta foi suspensa permanentemente por infrações aos nossos termos de serviço ou por comportamento abusivo e más práticas na plataforma. De acordo com nossas políticas, esta ação não é qualificada para qualquer tipo de reembolso.'
              : lang === 'ru'
              ? 'Ваш аккаунт был окончательно заблокирован за нарушение условий использования или за недобросовестные действия и злоупотребления на платформе. В соответствии с нашими правилами, это действие не предусматривает возврат средств.'
              : lang === 'ar'
              ? 'تم تعليق حسابك نهائيًا بسبب انتهاكات شروط الخدمة أو السلوك التعسفي والممارسات السيئة على المنصة. وفقًا لسياساتنا، لا يؤهل هذا الإجراء لأي نوع من الاسترداد المالي.'
              : 'Your account has been permanently suspended due to violations of our terms of service or for abusive behavior and bad practices on the platform. According to our policies, this action is not eligible for any refund.'
            }
          </p>
          <button 
            onClick={() => {
              import('./firebase.js').then(({ auth }) => auth.signOut().then(() => window.location.reload()));
            }}
            style={{
              background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.1)',
              borderRadius: 8, color: '#fff', padding: '10px 24px', fontWeight: 600, fontSize: 13,
              cursor: 'pointer', transition: '0.2s'
            }}
          >
            {lang === 'es' ? 'Cerrar Sesión' : lang === 'pt' ? 'Sair' : lang === 'ru' ? 'Выйти' : lang === 'ar' ? 'تسجيل الخروج' : 'Logout'}
          </button>
        </div>
      </main>
    );
  }

  // ─ Check: Terms & Conditions Consent Flow ─
  const needsTermsAcceptance = user && !user.isGuest && !user.acceptedTermsAt;
  
  if (needsTermsAcceptance && coins !== null) {
    return (
      <TermsModal
        isLoading={isLoading}
        onAccept={async ({ birthDate, termsVersion, privacyVersion, dataConsent }) => {
          setIsLoading(true);
          try {
            // [V-03] Delegar cifrado de birthDate al backend via finalizeTerms
            const resp = await secureFetch(`${CF_BASE}/finalizeTerms`, {
              method: 'POST',
              body: JSON.stringify({ birthDate, termsVersion, privacyVersion, dataConsent })
            });
            if (!resp.ok) {
              const msg = await resp.text();
              throw new Error(msg || 'Error al guardar términos');
            }

            // Guardar campos de perfil no sensibles directamente en Firestore
            const [{ db: fsdb }, { doc, setDoc }] = await Promise.all([
              import('./firebase.js'),
              import('firebase/firestore')
            ]);
            await setDoc(doc(fsdb, 'users', user.uid), {
              email: user.email || '',
              name: user.name || '',
              avatar: user.avatar || ''
            }, { merge: true });

            // Force refresh user ID Token so that custom claims/fields are updated on the client side (Priority 6)
            if (user.firebaseUser?.getIdToken) {
              await user.firebaseUser.getIdToken(true);
            }

            // Actualizar estado local para cerrar el modal y pasar a la aplicación
            setUser(u => {
              if (!u) return null;
              return { ...u, acceptedTermsAt: new Date().toISOString() };
            });
          } catch (err) {
            console.error('Error al guardar términos:', err);
            setError(err.message || 'Error al guardar aceptación de términos. Inténtalo de nuevo.');
          } finally {
            setIsLoading(false);
          }
        }}
      />
    );
  }


  return (
    <main className="app-main ios-safe-page" style={{ minHeight: '100vh', background: '#020617', color: '#fff' }}>
      <h1 style={{ position: 'absolute', width: '1px', height: '1px', padding: 0, margin: '-1px', overflow: 'hidden', clip: 'rect(0, 0, 0, 0)', whiteSpace: 'nowrap', borderWidth: 0 }}>{t('dash.seo_h1') || 'Dashboard de Sorteos FairDraw'}</h1>

      {/* ── Fixed Premium Background ── */}
      <div className="app-bg-aurora">
         <ParticleBackground theme="aurora" />
      </div>

      {/* App nav */}
      <header>
      <nav className="app-nav">
        <div className="hide-on-mobile"><Logo size={42} /></div>
        <div className="nav-actions" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>

          {/* Plan badge */}
          {hasActiveSubscription(user) && (
            <span style={{
              background: 'linear-gradient(135deg, rgba(34,197,94,0.15), rgba(34,197,94,0.05))',
              border: '1px solid rgba(34,197,94,0.3)',
              borderRadius: 99, padding: '4px 12px',
              color: '#4ade80', fontSize: 12, fontWeight: 800,
              textTransform: 'uppercase', letterSpacing: '0.05em',
              display: 'inline-flex', alignItems: 'center', gap: 4
            }}>
              <span>⭐</span>
              <span>{user.plan === 'pro_sub' ? 'PRO' : user.plan}</span>
            </span>
          )}

          {/* 💎 Coins badge */}
          <button
            onClick={() => setShowPricing(true)}
            title={t('nav.buy_diamonds') || 'Comprar más 💎'}
            style={{
              display: 'flex', alignItems: 'center', gap: 6,
              background: (!user?.isAdmin && coins === 0) ? 'rgba(239,68,68,0.12)' : 'rgba(34,197,94,0.08)',
              border: `1px solid ${(!user?.isAdmin && coins === 0) ? 'rgba(239,68,68,0.25)' : 'rgba(34,197,94,0.2)'}`,
              borderRadius: 99, padding: '4px 12px',
              color: (!user?.isAdmin && coins === 0) ? '#f87171' : '#4ade80',
              cursor: 'pointer', fontSize: 13, fontWeight: 700,
              transition: 'all 0.2s',
            }}
          >
            <span>💎</span>
            <span>{user?.isAdmin ? '∞' : (coins === null ? '…' : coins)}</span>
            {(!user?.isAdmin && coins === 0) && <span style={{ fontSize: 10, opacity: 0.7 }}>· {t('nav.buy') || 'Comprar'}</span>}
          </button>

          <LanguageSelectorDropdown currentLang={lang} onChange={setLang} />

          {/* ⚡ Test Animations Button */}
          <button
            onClick={() => setShowTestModal(true)}
            className="hover-scale"
            style={{
              display: 'flex', alignItems: 'center', gap: 6,
              background: 'linear-gradient(135deg, #ec4899, #8b5cf6)',
              border: 'none',
              borderRadius: 99, padding: '5px 13px',
              color: '#fff',
              cursor: 'pointer', fontSize: 12, fontWeight: 800,
              boxShadow: '0 0 16px rgba(236,72,153,0.35)',
              transition: 'all 0.2s',
            }}
          >
            <span>⚡</span>
            <span>Animaciones</span>
          </button>



          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }} className="hide-on-mobile">
            {user.avatar
              ? <img src={user.avatar} style={{ width: 32, height: 32, borderRadius: '50%' }} alt="avatar" />
              : <div style={{ width: 32, height: 32, borderRadius: '50%', background: 'rgba(34,197,94,0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14 }}>👤</div>
            }
            <span style={{ color: 'rgba(255,255,255,0.6)', fontSize: 13 }}>{user.name || user.email}</span>
          </div>
          <Btn variant="ghost" onClick={() => { setBlogPostSlug(null); setScreen('blog'); }} style={{ padding: '6px 10px', fontSize: 12 }}>
            <BookOpen size={16} /> <span className="hide-on-mobile">{t('nav.blog') || 'Blog'}</span>
          </Btn>
          <Btn variant="ghost" onClick={() => setScreen('history')} style={{ padding: '6px 10px', fontSize: 12 }}>
            <Clock size={16} /> <span className="hide-on-mobile">{t('nav.history') || 'Historial'}</span>
          </Btn>
          <Btn variant="ghost" onClick={() => setShowSettings(true)} style={{ padding: '6px 10px', fontSize: 12 }}>
            <Settings size={16} /> <span className="hide-on-mobile">{t('nav.settings')}</span>
          </Btn>
          <Btn variant="ghost" onClick={handleLogout} style={{ padding: '6px 10px', fontSize: 12 }}>
            <LogOut size={16} /> <span className="hide-on-mobile">{t('nav.logout')}</span>
          </Btn>
        </div>
      </nav>
      </header>

      {/* 🎬 Draw Test & Animation Simulation Modal */}
      <DrawTestModal
        isOpen={showTestModal}
        onClose={() => setShowTestModal(false)}
        onLaunchDemo={handleLaunchDemo}
      />

      {/* 💎 Pricing Modal */}
      {showPricing && (
        <PricingModal
          onClose={() => setShowPricing(false)}
          user={user}
          coins={coins}
        />
      )}

      {/* ⚙️ Settings Modal */}
      {showSettings && (
        <SettingsModal
          onClose={() => setShowSettings(false)}
          user={user}
          coins={coins}
          onDeleted={async () => {
            setShowSettings(false);
            await handleLogout();
          }}
        />
      )}

      {/* ⚠️ Concurrency Warning / Cancellation Confirmation Modal */}
      {pendingCancelActiveRun && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', backdropFilter: 'blur(16px)', WebkitBackdropFilter: 'blur(16px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: 16 }}>
          <div style={{ background: '#0f172a', border: '1px solid rgba(239,68,68,0.2)', padding: '32px 24px', borderRadius: 24, maxWidth: 450, width: '100%', textAlign: 'center', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.5)', position: 'relative' }}>
            <div style={{ background: 'rgba(239,68,68,0.1)', width: 64, height: 64, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 20px auto', border: '1px solid rgba(239,68,68,0.3)' }}>
              <span style={{ fontSize: 32 }}>⚠️</span>
            </div>
            
            <h3 style={{ fontSize: 20, fontWeight: 900, marginBottom: 12, color: '#fff' }}>
              {t('error.already_running_title') || 'Extracción en Curso'}
            </h3>
            
            <p style={{ fontSize: 14, color: '#94a3b8', lineHeight: 1.6, marginBottom: 24 }}>
              {t('error.already_running_body') || 'Ya tienes una extracción activa para otra publicación. ¿Deseas CANCELARLA para iniciar esta nueva?'}
              <br /><br />
              <strong style={{ color: '#ef4444' }}>
                {t('error.already_running_warning') || '⚠️ IMPORTANTE: El diamante consumido por la extracción anterior NO será devuelto.'}
              </strong>
            </p>
            
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, width: '100%' }}>
              <button 
                onClick={() => {
                  const { plat, activeRunId } = pendingCancelActiveRun;
                  setPendingCancelActiveRun(null);
                  handleExtract('', plat, false, activeRunId);
                }}
                style={{ width: '100%', padding: '14px 20px', borderRadius: 12, border: 'none', background: '#22c55e', color: '#fff', fontSize: 14, fontWeight: 800, cursor: 'pointer', transition: '0.2s', boxShadow: '0 4px 15px rgba(34,197,94,0.3)' }}
              >
                🔄 {t('common.return_to_active') || 'Volver al Sorteo en Curso'}
              </button>
              
              <button 
                onClick={() => {
                  const { url, plat } = pendingCancelActiveRun;
                  setPendingCancelActiveRun(null);
                  handleExtract(url, plat, true);
                }}
                style={{ width: '100%', padding: '14px 20px', borderRadius: 12, border: '1px solid rgba(239,68,68,0.3)', background: 'rgba(239,68,68,0.1)', color: '#f87171', fontSize: 14, fontWeight: 700, cursor: 'pointer', transition: '0.2s' }}
              >
                ⚠️ {t('common.cancel_and_start') || 'Iniciar Nuevo (Sin Reembolso)'}
              </button>

              <button 
                onClick={() => setPendingCancelActiveRun(null)}
                style={{ width: '100%', padding: '10px 20px', borderRadius: 12, border: 'none', background: 'transparent', color: '#94a3b8', fontSize: 14, fontWeight: 600, cursor: 'pointer', transition: '0.2s' }}
              >
                {t('common.cancel') || 'Cancelar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 🎰 Draw/Extraction Confirmation Modal */}
      {confirmationData && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', backdropFilter: 'blur(16px)', WebkitBackdropFilter: 'blur(16px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: 16 }}>
          <div style={{ background: '#0d1117', border: '1px solid rgba(255,255,255,0.08)', padding: '28px 24px', borderRadius: 24, maxWidth: 450, width: '100%', boxShadow: '0 32px 80px rgba(0,0,0,0.6)', animation: 'zoomIn 0.22s cubic-bezier(.34,1.56,.64,1) both' }}>
            <h3 style={{ fontSize: 22, fontWeight: 900, marginBottom: 4, color: '#fff', textAlign: 'left', display: 'flex', alignItems: 'center', gap: 10 }}>
              <span>🎰</span> {t('confirm.title') || 'Confirmación de Sorteo'}
            </h3>
            <p style={{ fontSize: 13, color: 'rgba(255,255,255,0.4)', marginBottom: 20 }}>
              {t('confirm.subtitle') || 'Por favor, confirma los detalles antes de continuar.'}
            </p>

            <div style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: 16, padding: '16px 20px', marginBottom: 20 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
                <div style={{ width: 44, height: 44, borderRadius: 10, background: 'rgba(255,255,255,0.05)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20 }}>
                  {confirmationData.plat === 'instagram' ? '📸' : '🎵'}
                </div>
                <div style={{ textAlign: 'left' }}>
                  <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.4)' }}>{t('confirm.post_owner') || 'Publicación'}</div>
                  <div style={{ fontSize: 15, fontWeight: 800, color: '#fff' }}>
                    {confirmationData.plat === 'instagram' ? (t('confirm.post_type.ig') || 'Instagram Post') : (t('confirm.post_type.tt') || 'TikTok Video')}
                  </div>
                </div>
              </div>

              <div style={{ textAlign: 'left', borderTop: '1px solid rgba(255,255,255,0.06)', paddingTop: 14, marginBottom: 6 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                  <span style={{ fontSize: 14, color: '#e6edf3', fontWeight: 600 }}>💬 {t('confirm.comments_approx') || 'Comentarios aproximados:'}</span>
                  <span style={{ fontSize: 16, fontWeight: 900, color: '#fff' }}>~{confirmationData.estimatedComments.toLocaleString()}</span>
                </div>
                <div style={{ fontSize: 11, color: '#22c55e', background: 'rgba(34,197,94,0.08)', border: '1px solid rgba(34,197,94,0.15)', padding: '6px 12px', borderRadius: 8, marginTop: 8, lineHeight: 1.4 }}>
                  ✨ {t('confirm.exclusions') || 'Excluye automáticamente spam, bots, mensajes de odio y comentarios duplicados.'}
                </div>
              </div>
            </div>

            <div style={{ background: 'rgba(255,255,255,0.02)', borderRadius: 16, padding: '16px 20px', marginBottom: 24, textAlign: 'left' }}>
              <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.4)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 12 }}>
                {t('confirm.cost_breakdown') || 'Detalle del costo en Diamantes'}
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: 'rgba(255,255,255,0.6)', marginBottom: 8 }}>
                <span>💎 {t('confirm.base_cost') || 'Coste base de extracción:'}</span>
                <span style={{ fontWeight: 700 }}>
                  {confirmationData.requiredCoins === 0 ? (lang === 'es' ? '0 💎 (Ficha Diaria)' : lang === 'pt' ? '0 💎 (Ficha Diária)' : lang === 'ru' ? '0 💎 (ежедневный токен)' : lang === 'ar' ? '0 💎 (رمز يومي)' : '0 💎 (Daily Token)') : '1 💎'}
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: 'rgba(255,255,255,0.6)', marginBottom: 12, borderBottom: '1px solid rgba(255,255,255,0.06)', paddingBottom: 8 }}>
                <span>💎 {t('confirm.volume_fee') || 'Cargo extra por volumen:'}</span>
                <span style={{ fontWeight: 700 }}>{confirmationData.extraCoins} 💎</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 15, fontWeight: 900, color: '#fff', marginTop: 4 }}>
                <span>{t('dash.total_cost') || 'Costo Total:'}</span>
                <span style={{ color: '#4ade80' }}>{confirmationData.requiredCoins} 💎</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'rgba(255,255,255,0.4)', marginTop: 12 }}>
                <span>{t('dash.available_diamonds') || 'Tus Diamantes disponibles:'}</span>
                <span style={{ fontWeight: 700, color: (!user?.isAdmin && coins < confirmationData.extraCoins) ? '#ef4444' : '#fff' }}>
                  {user?.isAdmin ? '∞' : (coins ?? 0)} 💎
                </span>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, width: '100%' }}>
              {(user?.isAdmin || coins >= confirmationData.extraCoins) ? (
                <>
                  <button 
                    onClick={handleConfirmDraw}
                    style={{ width: '100%', padding: '14px 20px', borderRadius: 12, border: 'none', background: '#22c55e', color: '#000', fontSize: 14, fontWeight: 800, cursor: 'pointer', transition: '0.2s', boxShadow: '0 4px 15px rgba(34,197,94,0.3)' }}
                  >
                    🚀 {t('confirm.btn_start') || 'Confirmar y Extraer'}
                  </button>
                  <p style={{ fontSize: 10, color: 'rgba(255,255,255,0.3)', textAlign: 'center', margin: 0 }}>
                    {user?.isAdmin ? (
                      t('confirm.admin_note') || '*Eres administrador: sin cobro de diamantes.'
                    ) : confirmationData.requiredCoins === 0 ? (
                      t('confirm.free_note') || '*Sorteo incluido en tu suscripción (sin costo de diamantes).'
                    ) : (
                      (t('confirm.user_note') || '*Se descontará 1 💎 ahora para iniciar. Los {coins} 💎 restantes se descontarán al elegir al ganador.').replace('{coins}', confirmationData.extraCoins)
                    )}
                  </p>
                </>
              ) : (
                <>
                  <div style={{ color: '#ef4444', fontSize: 12, fontWeight: 700, textAlign: 'center', padding: '10px', background: 'rgba(239,68,68,0.1)', borderRadius: 8, border: '1px solid rgba(239,68,68,0.2)' }}>
                    ⚠️ {t('confirm.insufficient') || 'Saldo insuficiente para un sorteo de este tamaño.'}
                  </div>
                  <button 
                    onClick={() => {
                      setConfirmationData(null);
                      setShowPricing(true);
                    }}
                    style={{ width: '100%', padding: '14px 20px', borderRadius: 12, border: 'none', background: '#3b82f6', color: '#fff', fontSize: 14, fontWeight: 800, cursor: 'pointer', transition: '0.2s', boxShadow: '0 4px 15px rgba(59,130,246,0.3)' }}
                  >
                    💎 {t('confirm.buy_diamonds') || 'Comprar Diamantes'}
                  </button>
                </>
              )}

              <button 
                onClick={handleCancelDraw}
                style={{ width: '100%', padding: '10px 20px', borderRadius: 12, border: 'none', background: 'transparent', color: '#94a3b8', fontSize: 14, fontWeight: 600, cursor: 'pointer', transition: '0.2s' }}
              >
                {t('common.cancel') || 'Cancelar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Error banner */}
      {error && (
        <div style={{ background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.2)', padding: '12px 32px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ color: '#f87171', fontSize: 13 }}>{error}</span>
          <button onClick={() => setError('')} style={{ background: 'none', border: 'none', color: '#f87171', cursor: 'pointer' }}><X size={16} /></button>
        </div>
      )}

      {/* Screens */}
      {screen === 'url' && (
        <URLInputScreen
          user={user}
          onBack={handleLogout}
          onExtract={handleExtract}
          onOpenTestModal={() => setShowTestModal(true)}
          initialUrl={sharedUrl}
          onNavigateBlog={(slug) => {
            setBlogPostSlug(slug);
            setScreen('blog');
          }}
        />
      )}
      {screen === 'blog' && (
        <BlogView 
          currentSlug={blogPostSlug} 
          onNavigate={(slug) => setBlogPostSlug(slug)}
          lang={lang}
          onClose={() => setScreen('url')}
        />
      )}
      {screen === 'history' && <HistoryScreen user={user} onBack={() => setScreen('url')} />}
      {screen === 'extracting' && <ExtractingScreen platform={platform} url={postURL} liveCount={liveCount} totalExpected={totalExpected} />}
      {screen === 'config' && (
        <RaffleConfig
          comments={comments}
          onSpin={handleSpin}
          onAISpin={handleAISpin}
          onReset={handleNewRaffle}
          brandLogo={brandLogo}
          setBrandLogo={setBrandLogo}
          sponsors={sponsors}
          setSponsors={setSponsors}
          theme={theme}
          setTheme={setTheme}
          countdownDuration={countdownDuration}
          setCountdownDuration={setCountdownDuration}
          raffleName={raffleName}
          setRaffleName={setRaffleName}
          creatorName={creatorName}
          setCreatorName={setCreatorName}
          user={user}
          coins={coins}
          isPublic={isPublic}
          setIsPublic={setIsPublic}
        />
      )}
      {screen === 'recording' && <RecordingScreen onStartSpin={() => setScreen('spin')} brandLogo={brandLogo} isReady={!isAI || winners.length > 0} />}
      {screen === 'spin' && <SpinScreen isAI={isAI} aiPrompt={currentPrompt} onDone={handleSpinDone} theme={theme} countdownDuration={countdownDuration} winners={winners} comments={comments} brandLogo={brandLogo} />}
      {screen === 'winner' && (
        <WinnerScreen
            isFinalized={isFinalized}
            winners={winners}
            isAI={isAI}
            runId={currentRunId}
            onNewRaffle={handleNewRaffle}
            onSamePost={handleSamePost}
            brandLogo={brandLogo}
            sponsors={sponsors}
            theme={theme}
            postUrl={postURL}
            raffleName={raffleName}
            creatorName={creatorName}
            totalComments={comments?.length || 0}
            isPublic={isPublic}
          />
      )}
    </main>
  );
}
