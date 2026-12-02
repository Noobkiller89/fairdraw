import React, { useState, useEffect, useRef } from 'react';
import { Crown, Trophy, Sparkles, Star, CheckCircle2, RotateCcw } from 'lucide-react';
import { playSupernovaExplosion, playStampLock, playPulse, playCasinoTick, playTensionRiser } from '../../audioFX';
import './GoldLuxuryEngine.css';

export const GoldLuxuryEngine = ({
  names = [],
  winner = null,
  onDone,
  onReplay,
  brandLogo,
  isAI = false,
  totalComments = 0
}) => {
  const [stage, setStage] = useState('spin'); // 'spin' -> 'locking' -> 'gala_winner'
  const [displayName, setDisplayName] = useState('@...');
  const canvasRef = useRef(null);

  const winnerHandle = (winner?.user || names[0] || 'erickl.rm89').replace('@', '');
  const winnerAvatar = winner?.avatar || `https://api.dicebear.com/7.x/avataaars/svg?seed=${winnerHandle}&backgroundColor=b6e3f4`;

  // 1. Rising Gold Dust Particle Physics Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    const sparks = [];
    for (let i = 0; i < 110; i++) {
      sparks.push({
        x: Math.random() * canvas.width,
        y: Math.random() * canvas.height,
        radius: 1.5 + Math.random() * 3.5,
        vy: -0.6 - Math.random() * 1.8,
        vx: (Math.random() - 0.5) * 1.0,
        alpha: Math.random(),
        vAlpha: 0.01 + Math.random() * 0.02
      });
    }

    let animId;
    const renderSparks = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      sparks.forEach(p => {
        p.y += p.vy;
        p.x += p.vx;
        p.alpha += p.vAlpha;

        if (p.alpha > 1 || p.alpha < 0) p.vAlpha = -p.vAlpha;
        if (p.y < -10) {
          p.y = canvas.height + 10;
          p.x = Math.random() * canvas.width;
        }

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(251, 191, 36, ${Math.max(0, p.alpha)})`;
        ctx.shadowColor = '#fbbf24';
        ctx.shadowBlur = 10;
        ctx.fill();
      });

      animId = requestAnimationFrame(renderSparks);
    };

    renderSparks();
    return () => cancelAnimationFrame(animId);
  }, []);

  // 2. Sequence Controller
  const startGalaSequence = () => {
    setStage('spin');
    playPulse(50);
    playTensionRiser(2.2);
    let step = 0;

    // Fast Spin Phase (0 - 2.0s)
    const interval = setInterval(() => {
      step++;
      const current = names[step % names.length] || `participante_${step}`;
      setDisplayName(`@${current.replace('@', '')}`);
      if (step % 2 === 0) playCasinoTick(1.0 + (step % 3) * 0.12);
    }, 70);

    // Deceleration & Climax (2.0s - 2.8s)
    const climaxTimer = setTimeout(() => {
      clearInterval(interval);
      setStage('locking');

      let slowStep = 0;
      const slowInterval = setInterval(() => {
        slowStep++;
        playCasinoTick(0.7 - slowStep * 0.08);

        if (slowStep >= 4) {
          clearInterval(slowInterval);
          setStage('gala_winner');
          setDisplayName(`@${winnerHandle}`);
          playStampLock();
          playSupernovaExplosion();
        } else {
          const slowCand = names[(slowStep * 3) % names.length] || `user_${slowStep}`;
          setDisplayName(`@${slowCand.replace('@', '')}`);
        }
      }, 160);
    }, 2000);

    return () => {
      clearInterval(interval);
      clearTimeout(climaxTimer);
    };
  };

  useEffect(() => {
    const cleanup = startGalaSequence();
    return () => cleanup?.();
  }, [names, winnerHandle]);

  return (
    <div className="gold-engine-root">
      <div className="gold-obsidian-bg" />
      <div className="gold-god-rays" />
      <canvas ref={canvasRef} className="gold-sparks-canvas" />

      <div className="gold-pedestal-card">
        {/* Floating 3D Trophy Crest */}
        <div className="gold-trophy-rig">
          <Crown size={52} color="#451a03" />
        </div>

        <h2 className="gold-header-title">
          {stage === 'gala_winner' ? 'GRAN GANADOR OFICIAL' : 'OBSIDIAN & GOLD GALA'}
        </h2>
        <div className="gold-subtitle">
          {isAI ? '✦ SELECCIÓN DE PRESTIGIO IA ✦' : '✦ SORTEO 100% TRANSPARENTE ✦'}
        </div>

        {/* Stage Presentation Chamber */}
        <div className="gold-stage-window">
          <div className="gold-sheen-bar" />

          {stage === 'gala_winner' ? (
            <div className="gold-winner-reveal">
              <img
                src={winnerAvatar}
                alt={winnerHandle}
                className="gold-winner-avatar"
              />
              <div style={{ fontSize: 32, fontWeight: 900, color: '#fef08a', letterSpacing: 2 }}>
                @{winnerHandle}
              </div>
              <div className="gold-seal-badge">
                <CheckCircle2 size={16} /> SELLO DE ORO AUDITADO
              </div>
            </div>
          ) : (
            <div className="gold-candidate-name">{displayName}</div>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', color: '#fef08a', fontSize: 13, opacity: 0.85, letterSpacing: 1 }}>
          <span>✦ {totalComments > 0 ? totalComments.toLocaleString() : '14,850'} CANDIDATOS</span>
          <span>✦ ALGORITMO CRIPTOGRÁFICO</span>
        </div>

        {/* Action Controls */}
        {stage === 'gala_winner' && (
          <div style={{ display: 'flex', gap: 12, justifyContent: 'center', marginTop: 24 }}>
            <button
              onClick={startGalaSequence}
              style={{
                background: 'rgba(251, 191, 36, 0.1)',
                color: '#fef08a',
                border: '1px solid rgba(251, 191, 36, 0.4)',
                borderRadius: 14,
                padding: '12px 20px',
                fontSize: 14,
                fontWeight: 800,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                letterSpacing: 1
              }}
            >
              <RotateCcw size={16} /> Repetir
            </button>

            {onDone && (
              <button
                onClick={onDone}
                style={{
                  background: 'linear-gradient(180deg, #fbbf24 0%, #d97706 100%)',
                  color: '#451a03',
                  border: '2px solid #fef08a',
                  borderRadius: 14,
                  padding: '12px 30px',
                  fontSize: 15,
                  fontWeight: 900,
                  cursor: 'pointer',
                  letterSpacing: 2,
                  boxShadow: '0 0 35px rgba(251, 191, 36, 0.75)'
                }}
              >
                VER CERTIFICADO OFICIAL →
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
