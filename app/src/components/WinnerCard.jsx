import React, { useState } from 'react';
import { CheckCircle2, Instagram, Tv, ExternalLink, Users, Calendar } from 'lucide-react';
import { useTranslation } from '../i18n';
import DOMPurify from 'dompurify';

const escapeXml = (unsafe) => {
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

const getFallbackAvatar = (username, accentColor = '#22c55e') => {
  const initial = escapeXml((username || 'U').replace('@', '').substring(0, 1).toUpperCase());
  const escapedColor = escapeXml(accentColor);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
    <circle cx="50" cy="50" r="50" fill="${escapedColor}"/>
    <text x="50%" y="50%" dominant-baseline="central" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-size="44" font-weight="900" fill="#000">${initial}</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
};

const isSafeAvatar = (url) => {
  if (!url) return false;
  return url.startsWith('data:') || url.includes('firebasestorage.googleapis.com') || url.includes('storage.googleapis.com') || url.includes('api.dicebear.com');
};

const formatDate = (dateVal) => {
  if (!dateVal) return new Date().toLocaleString();
  
  // Si es un Timestamp de Firestore (tiene toDate)
  if (typeof dateVal.toDate === 'function') {
    try {
      return dateVal.toDate().toLocaleString();
    } catch (e) {
      console.warn('Error calling toDate on completedAt:', e);
    }
  }
  
  // Si es un objeto Timestamp con .seconds o ._seconds
  if (typeof dateVal === 'object' && dateVal !== null) {
    const seconds = dateVal.seconds !== undefined ? dateVal.seconds : dateVal._seconds;
    if (seconds !== undefined) {
      return new Date(seconds * 1000).toLocaleString();
    }
  }
  
  // Si es un string o un número (timestamp en ms)
  const d = new Date(dateVal);
  if (!isNaN(d.getTime())) {
    return d.toLocaleString();
  }
  
  // Fallback seguro en caso de cualquier error
  return new Date().toLocaleString();
};

const THEMES = {
  fut: { bg: '#09090b', acc: '#f59e0b', text: '#fff', glow: '0 0 20px #f59e0b, 0 0 40px #d97706' },
  cosmic: { bg: '#05020f', acc: '#a855f7', text: '#fff', glow: '0 0 20px #a855f7, 0 0 40px #6366f1' },
  spacex: { bg: '#030712', acc: '#38bdf8', text: '#fff', glow: '0 0 20px #38bdf8, 0 0 40px #0284c7' },
  orbital: { bg: '#020617', acc: '#06b6d4', text: '#fff', glow: '0 0 20px #06b6d4, 0 0 40px #0891b2' },
  vault: { bg: '#022c22', acc: '#10b981', text: '#fff', glow: '0 0 20px #10b981, 0 0 40px #059669' },
  f1: { bg: '#0a0000', acc: '#ef4444', text: '#fff', glow: '0 0 20px #ef4444, 0 0 40px #b91c1c' },
  cyber: { bg: '#020617', acc: '#22c55e', text: '#fff', glow: '0 0 20px #22c55e, 0 0 40px #22c55e' },
  casino: { bg: '#2a0a0a', acc: '#fbbf24', text: '#fff', glow: '0 0 20px #fbbf24, 0 0 40px #f59e0b' },
  glass: { bg: '#f3f4f6', acc: '#0f172a', text: '#000', glow: 'none' },
  sports: { bg: '#000000', acc: '#ef4444', text: '#fff', glow: '0 0 10px #ef4444' },
  neon: { bg: '#09090b', acc: '#d946ef', text: '#fff', glow: '0 0 20px #d946ef, 0 0 40px #d946ef' },
  gold: { bg: '#000000', acc: '#eedd82', text: '#eedd82', glow: '0 0 25px #eedd82' },
};

const WinnerCard = ({ creatorName, aiPrompt, winners = [], isAI, runId, postUrl, theme, brandLogo, totalComments, completedAt, isPublic, raffleName, forceSafeAvatars = false, faviconBase64 = null }) => {
  const { t } = useTranslation();
  const [viewModes, setViewModes] = useState({});
  const isLight = theme === 'glass';
  const s = THEMES[theme] || THEMES.cyber;

  // [Security] Sanitizar aiPrompt — texto plano únicamente, sin HTML (CWE-79)
  const safeAiPrompt = aiPrompt ? DOMPurify.sanitize(aiPrompt, { ALLOWED_TAGS: [], ALLOWED_ATTR: [] }) : '';

  // Normalizar
  const safeWinners = winners.length > 0 ? winners : [{ user: t('winner.unknown') || 'Desconocido', avatar: 'https://api.dicebear.com/7.x/avataaars/svg?seed=Generico&backgroundColor=b6e3f4' }];


  // Extraer autor de TikTok/IG
  const getCreator = (url) => {
    if (!url) return t('cert.creator') || 'Creador del Post';
    const tkMatch = url.match(/tiktok\.com\/@([^/?]+)/);
    if (tkMatch) return `@${tkMatch[1]}`;
    const igMatch = url.match(/instagram\.com\/([a-zA-Z0-9_.-]+)/);
    if (igMatch && !['p', 'reel', 'reels', 'tv', 'stories'].includes(igMatch[1])) return `@${igMatch[1]}`;
    return t('cert.creator') || 'Creador del Post';
  };

  return (
    <div style={{ maxWidth: 850, width: '100%', margin: '0 auto', textAlign: 'center', fontFamily: 'Inter, sans-serif', overflowX: 'hidden', boxSizing: 'border-box' }}>
      <div style={{ background: isLight ? 'rgba(255,255,255,0.7)' : '#09090b', backdropFilter: 'blur(30px)', WebkitBackdropFilter: 'blur(30px)', padding: 'clamp(24px, 5vw, 60px) clamp(16px, 4vw, 40px)', borderRadius: 'clamp(20px, 4vw, 40px)', display: 'flex', flexDirection: 'column', alignItems: 'center', margin: '0 auto', border: isLight ? '1px solid rgba(0,0,0,0.1)' : '1px solid rgba(255,255,255,0.08)', boxShadow: isLight ? '0 40px 80px rgba(0,0,0,0.1)' : '0 40px 100px rgba(0,0,0,0.6)', position: 'relative', overflow: 'hidden', width: '100%', boxSizing: 'border-box' }}>
        
        {!isLight && (
            <div style={{ position: 'absolute', top: '-20%', left: '-10%', width: '120%', height: '140%', background: `radial-gradient(ellipse at center, ${s.acc}15 0%, transparent 60%)`, pointerEvents: 'none', zIndex: 0 }} />
        )}

        <div style={{ position: 'relative', zIndex: 1, width: '100%' }}>
            {brandLogo ? (
              <img src={brandLogo} alt="Sponsor" crossOrigin="anonymous" style={{ maxHeight: 160, maxWidth: 400, objectFit: 'contain', margin: '0 auto 24px auto', display: 'block', borderRadius: 8, filter: 'drop-shadow(0 4px 10px rgba(0,0,0,0.2))' }} />
            ) : (
              <img src={faviconBase64 || "/favicon.png"} alt="FairDraw Oficial" style={{ maxHeight: 150, maxWidth: 280, objectFit: 'contain', margin: '0 auto 24px auto', display: 'block', filter: isLight ? 'invert(1)' : 'drop-shadow(0 0 20px rgba(34,197,94,0.75))' }} />
            )}

            <h3 style={{ fontSize: 13, textTransform: 'uppercase', letterSpacing: '0.2em', opacity: 0.6, marginBottom: 10, color: s.text, fontWeight: 900 }}>
               {raffleName || t('cert.official')}
            </h3>
            
            <h1 style={{ fontSize: 24, fontWeight: 900, marginBottom: 30, display: 'flex', alignItems: 'center', justifyItems: 'center', justifyContent: 'center', gap: 8, color: s.text }}>
                {t('cert.win_auth')} <CheckCircle2 color={s.acc} size={24} />
            </h1>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 16, marginBottom: 30, alignItems: 'center', width: '100%' }}>
              {safeWinners.map((w, i) => {
                const cleanText = w.text ? DOMPurify.sanitize(w.text, { ALLOWED_TAGS: [], ALLOWED_ATTR: [] }) : '';
                const cleanReason = w.reason ? DOMPurify.sanitize(w.reason, { ALLOWED_TAGS: [], ALLOWED_ATTR: [] }) : '';
                const isSafe = isSafeAvatar(w.avatar);
                const avatarSrc = (forceSafeAvatars && !isSafe)
                  ? getFallbackAvatar(w.user, s.acc)
                  : (w.avatar || getFallbackAvatar(w.user, s.acc));
                return (
                  <div key={i} style={{ width: '100%', background: isLight ? 'rgba(255,255,255,0.9)' : 'rgba(0,0,0,0.4)', backdropFilter: 'blur(10px)', border: `1px solid ${isAI ? 'rgba(167,139,250,0.2)' : 'rgba(34,197,94,0.2)'}`, borderRadius: 24, padding: '32px 28px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 16, textAlign: 'center', boxShadow: isLight ? '0 10px 25px rgba(0,0,0,0.05)' : `0 0 40px ${isAI ? 'rgba(167,139,250,0.1)' : 'rgba(34,197,94,0.1)'}`, transition: 'transform 0.3s' }}>
                    <div style={{ position: 'relative' }}>
                      <img 
                        src={avatarSrc} 
                        alt={w.user} 
                        referrerPolicy="no-referrer"
                        {...(!avatarSrc.startsWith('data:') && isSafe ? { crossOrigin: 'anonymous' } : {})}
                        style={{ width: 90, height: 90, borderRadius: '50%', border: `4px solid ${isAI ? '#a78bfa' : '#22c55e'}`, background: '#fff', objectFit: 'cover', boxShadow: isLight ? 'none' : `0 0 20px ${isAI ? '#a78bfa' : '#22c55e'}` }} 
                        onError={e => { 
                          const fallback = getFallbackAvatar(w.user, s.acc);
                          if (e.currentTarget.src !== fallback) {
                            e.currentTarget.src = fallback;
                          }
                        }} 
                      />
                    </div>
                    <div style={{ flex: 1, minWidth: 0, width: '100%' }}>
                      <p style={{ fontSize: 13, color: isLight ? 'rgba(0,0,0,0.5)' : 'rgba(255,255,255,0.5)', textTransform: 'uppercase', letterSpacing: '0.15em', fontWeight: 700 }}>{t('cert.official_winner')}</p>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 4 }}>
                        <p style={{ color: s.text, fontWeight: 900, fontSize: 'clamp(18px, 5vw, 26px)', textShadow: isLight ? 'none' : s.glow, wordBreak: 'break-all', overflowWrap: 'anywhere' }}>@{w.user}</p>
                      </div>
                      {isAI && cleanReason ? (
                        <>
                          <div style={{ display: 'flex', gap: 10, background: isLight ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.05)', padding: 4, borderRadius: 12, marginTop: 16, width: '100%' }}>
                            <button onClick={() => setViewModes({...viewModes, [i]: 'comment'})} style={{ flex: 1, padding: '8px', borderRadius: 8, border: 'none', background: (viewModes[i] === 'comment' || (viewModes[i] === undefined && !isAI)) ? (isLight ? '#fff' : 'rgba(255,255,255,0.1)') : 'transparent', color: (viewModes[i] === 'comment' || (viewModes[i] === undefined && !isAI)) ? (isLight ? '#000' : '#fff') : (isLight ? '#666' : '#aaa'), fontWeight: 600, fontSize: 12, cursor: 'pointer', transition: '0.2s' }}>
                              {t('winner.comment_tab') || '💬 Comentario'}
                            </button>
                            <button onClick={() => setViewModes({...viewModes, [i]: 'ai'})} style={{ flex: 1, padding: '8px', borderRadius: 8, border: 'none', background: (viewModes[i] === 'ai' || (viewModes[i] === undefined && isAI)) ? (isLight ? '#fff' : 'rgba(167,139,250,0.2)') : 'transparent', color: (viewModes[i] === 'ai' || (viewModes[i] === undefined && isAI)) ? (isLight ? '#7c3aed' : '#a78bfa') : (isLight ? '#666' : '#aaa'), fontWeight: 600, fontSize: 12, cursor: 'pointer', transition: '0.2s' }}>
                              {t('winner.ai_verdict') || '🤖 Veredicto IA'}
                            </button>
                          </div>

                          {(viewModes[i] === 'ai' || (viewModes[i] === undefined && isAI)) ? (
                            <div style={{ marginTop: 12, background: isLight ? 'rgba(124,58,237,0.05)' : 'rgba(167,139,250,0.05)', padding: '16px', borderRadius: 12, border: isLight ? '1px solid rgba(124,58,237,0.1)' : '1px solid rgba(167,139,250,0.2)', width: '100%' }}>
                               <p style={{ color: isLight ? '#7c3aed' : '#e9d5ff', fontSize: 14, lineHeight: 1.5, fontWeight: 500 }}>{cleanReason}</p>
                            </div>
                          ) : (
                            cleanText && (
                              <div style={{ marginTop: 12, background: isLight ? 'rgba(0,0,0,0.03)' : 'rgba(255,255,255,0.03)', padding: '16px', borderRadius: 12, width: '100%' }}>
                                  <p style={{ color: isLight ? '#333' : '#ddd', fontSize: 14, lineHeight: 1.5, overflow: 'hidden', textOverflow: 'ellipsis', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', fontStyle: 'italic' }}>"{cleanText}"</p>
                              </div>
                            )
                          )}
                        </>
                      ) : (
                        cleanText && (
                          <div style={{ marginTop: 12, background: isLight ? 'rgba(0,0,0,0.03)' : 'rgba(255,255,255,0.03)', padding: '16px', borderRadius: 12, width: '100%' }}>
                              <p style={{ color: isLight ? '#333' : '#ddd', fontSize: 14, lineHeight: 1.5, overflow: 'hidden', textOverflow: 'ellipsis', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', fontStyle: 'italic' }}>"{cleanText}"</p>
                          </div>
                        )
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* METADATA BLOCKS */}
            <div style={{ background: isLight ? 'rgba(0,0,0,0.02)' : 'rgba(255,255,255,0.03)', padding: '16px', borderRadius: 16, textAlign: 'start', fontSize: 13, display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 20, border: isLight ? '1px solid rgba(0,0,0,0.05)' : '1px solid rgba(255,255,255,0.08)', width: '100%', boxSizing: 'border-box' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', borderBottom: isLight ? '1px solid rgba(0,0,0,0.05)' : '1px solid rgba(255,255,255,0.05)', paddingBottom: 10 }}>
                    <span style={{ color: isLight ? '#555' : '#aaa', display: 'flex', alignItems:'center', gap:6, flexShrink: 0 }}><Tv size={14}/> {t('cert.raffle_of')}</span>
                    <span style={{ fontWeight: 800, color: s.text, textAlign: 'end', wordBreak: 'break-all' }}>{creatorName ? (creatorName.startsWith('@') ? creatorName : '@' + creatorName) : getCreator(postUrl)}</span>
                </div>
                
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', borderBottom: isLight ? '1px solid rgba(0,0,0,0.05)' : '1px solid rgba(255,255,255,0.05)', paddingBottom: 10 }}>
                    <span style={{ color: isLight ? '#555' : '#aaa', display: 'flex', alignItems:'center', gap:6, flexShrink: 0 }}><Users size={14}/> {t('cert.comp_level')}</span>
                    <span style={{ fontWeight: 800, color: s.text, textAlign: 'end' }}>{totalComments ? `${t('cert.among')} ${totalComments} ${t('cert.participants')}` : t('cert.all_participants')}</span>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', borderBottom: isLight ? '1px solid rgba(0,0,0,0.05)' : '1px solid rgba(255,255,255,0.05)', paddingBottom: 10 }}>
                    <span style={{ color: isLight ? '#555' : '#aaa', display: 'flex', alignItems:'center', gap:6, flexShrink: 0 }}><Calendar size={14}/> {t('cert.date')}</span>
                    <span style={{ fontWeight: 800, color: s.text, textAlign: 'end' }}>{formatDate(completedAt)}</span>
                </div>

                {postUrl && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <span style={{ color: isLight ? '#555' : '#aaa', display: 'flex', alignItems:'center', gap:6, flexShrink: 0 }}><ExternalLink size={14}/> {t('cert.origin')}</span>
                        <a href={postUrl} target="_blank" rel="noreferrer" style={{ fontWeight: 800, color: s.acc, textDecoration: 'none', maxWidth: '55%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textAlign: 'end' }}>{t('cert.link')} ↗</a>
                    </div>
                )}
            </div>

            {/* APP STORE BADGES - botones en fila abajo */}
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, marginBottom: 20, width: '100%' }}>
              {/* Dos botones lado a lado */}
              <div style={{ display: 'flex', gap: 10, justifyContent: 'center', width: '100%', flexWrap: 'wrap' }}>
                <a href="#" style={{ display: 'flex', alignItems: 'center', gap: 8, background: isLight ? '#000' : '#fff', color: isLight ? '#fff' : '#000', padding: '8px 14px', borderRadius: 12, textDecoration: 'none', fontWeight: 600, fontSize: 12, boxShadow: '0 4px 15px rgba(0,0,0,0.15)', flexShrink: 0 }}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M18.71,19.5C17.88,20.74 17,21.95 15.66,22C14.32,22.05 13.89,21.24 12.37,21.24C10.84,21.24 10.37,21.97 9.1,22C7.79,22.05 6.8,20.68 5.96,19.47C4.25,17 2.94,12.45 4.7,9.39C5.57,7.87 7.13,6.91 8.82,6.88C10.1,6.86 11.32,7.75 12.11,7.75C12.89,7.75 14.37,6.68 15.92,6.84C16.57,6.87 18.39,7.1 19.56,8.82C19.47,8.88 17.39,10.1 17.41,12.63C17.44,15.65 20.06,16.66 20.1,16.67C20.08,16.74 19.67,18.11 18.71,19.5M15.97,4.17C16.63,3.37 17.07,2.28 16.95,1C16,1.04 14.9,1.6 14.24,2.38C13.68,3.04 13.19,4.14 13.34,5.39C14.39,5.47 15.4,4.88 15.97,4.17Z"/></svg>
                  <div style={{ textAlign: 'start' }}>
                    <div style={{ fontSize: 8, opacity: 0.7, letterSpacing: '0.5px' }}>{t('cert.store.apple')}</div>
                    <div style={{ fontSize: 12, fontWeight: 800 }}>App Store</div>
                  </div>
                </a>
                <a href="#" style={{ display: 'flex', alignItems: 'center', gap: 8, background: isLight ? '#000' : '#fff', color: isLight ? '#fff' : '#000', padding: '8px 14px', borderRadius: 12, textDecoration: 'none', fontWeight: 600, fontSize: 12, boxShadow: '0 4px 15px rgba(0,0,0,0.15)', flexShrink: 0 }}>
                  <svg width="20" height="20" viewBox="0 0 16 16" fill="currentColor"><path d="M14.222 9.374c1.037-.61 1.037-2.137 0-2.748L11.528 5.04 8.32 8l3.207 2.96zm-3.595 2.116L7.583 8.68 1.03 14.73c.201 1.029 1.36 1.61 2.303 1.055zM1 13.396V2.603L6.846 8zM1.03 1.27l6.553 6.05 3.044-2.81L3.333.215C2.39-.341 1.231.24 1.03 1.27"/></svg>
                  <div style={{ textAlign: 'start' }}>
                    <div style={{ fontSize: 8, opacity: 0.7, letterSpacing: '0.5px' }}>{t('cert.store.play')}</div>
                    <div style={{ fontSize: 12, fontWeight: 800 }}>Google Play</div>
                  </div>
                </a>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap', marginTop: 10 }}>
                {runId && (
                    <div style={{ background: isLight ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.05)', padding: '8px 16px', borderRadius: 99, fontSize: 12, display: 'flex', alignItems: 'center', gap: 6, color: s.text, fontWeight: 700 }}>
                        <CheckCircle2 size={16} color={s.acc} /> {t('cert.id')} {runId.slice(0,10).toUpperCase()}
                    </div>
                )}
                {isAI && (
                    <div style={{ background: isLight ? 'rgba(124,58,237,0.1)' : 'rgba(167,139,250,0.1)', padding: '8px 16px', borderRadius: 99, fontSize: 12, display: 'flex', alignItems: 'center', gap: 6, color: isLight ? '#7c3aed' : '#a78bfa', fontWeight: 700 }}>
                        {t('cert.verified_ai')}
                    </div>
                )}
            </div>
        </div>
      </div>
    </div>
  );
};

export default WinnerCard;
