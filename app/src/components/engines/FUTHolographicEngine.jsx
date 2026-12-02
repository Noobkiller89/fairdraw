import React, { useState, useEffect, useRef } from 'react';
import { Crown, Sparkles, CheckCircle2, RotateCcw, Flame, Trophy, ShieldCheck } from 'lucide-react';
import { playSupernovaExplosion, playStampLock, playPulse, playCasinoTick, playTensionRiser, playHologramFoilChime } from '../../audioFX';
import './FUTHolographicEngine.css';

export const FUTHolographicEngine = ({
  names = [],
  winner = null,
  onDone,
  onReplay,
  brandLogo,
  isAI = false,
  totalComments = 0
}) => {
  const [stage, setStage] = useState('scramble'); // 'scramble' -> 'suspense' -> 'walkout'
  const [displayName, setDisplayName] = useState('@...');
  const [cardTilt, setCardTilt] = useState({ x: 0, y: 0, foilAngle: 115 });
  const canvasRef = useRef(null);
  const cardRef = useRef(null);

  const winnerHandle = (winner?.user || names[0] || 'erickl.rm89').replace('@', '');
  const winnerAvatar = winner?.avatar || `https://api.dicebear.com/7.x/avataaars/svg?seed=${winnerHandle}&backgroundColor=b6e3f4`;

  // 1. Interactive 3D Card Tilt & Holographic Foil Reflection
  const handleMouseMove = (e) => {
    if (!cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const mouseX = e.clientX - centerX;
    const mouseY = e.clientY - centerY;

    const rotX = -(mouseY / (rect.height / 2)) * 14;
    const rotY = (mouseX / (rect.width / 2)) * 14;
    const angle = Math.atan2(mouseY, mouseX) * (180 / Math.PI) + 90;

    setCardTilt({
      x: rotX,
      y: rotY,
      foilAngle: angle
    });
  };

  const handleMouseLeave = () => {
    setCardTilt({ x: 0, y: 0, foilAngle: 115 });
  };

  // 2. Gold Confetti & Spark Cannon Canvas on Walkout
  useEffect(() => {
    if (stage !== 'walkout') return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    const confetti = [];
    for (let i = 0; i < 150; i++) {
      confetti.push({
        x: canvas.width / 2 + (Math.random() - 0.5) * 200,
        y: canvas.height * 0.45,
        vx: (Math.random() - 0.5) * 16,
        vy: -10 - Math.random() * 16,
        gravity: 0.35,
        size: 5 + Math.random() * 9,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.2,
        color: ['#fbbf24', '#f59e0b', '#fef08a', '#ffd700', '#ffffff', '#ec4899', '#38bdf8'][i % 7],
        alpha: 1
      });
    }

    let animId;
    const renderConfetti = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      confetti.forEach(c => {
        c.x += c.vx;
        c.y += c.vy;
        c.vy += c.gravity;
        c.rot += c.vRot;
        c.alpha -= 0.003;

        if (c.alpha > 0) {
          ctx.save();
          ctx.translate(c.x, c.y);
          ctx.rotate(c.rot);
          ctx.fillStyle = c.color;
          ctx.shadowColor = c.color;
          ctx.shadowBlur = 8;
          ctx.globalAlpha = Math.max(0, c.alpha);
          ctx.fillRect(-c.size / 2, -c.size / 2, c.size, c.size * 0.7);
          ctx.restore();
        }
      });

      animId = requestAnimationFrame(renderConfetti);
    };

    renderConfetti();
    return () => cancelAnimationFrame(animId);
  }, [stage]);

  // 3. Sequence Controller
  const startFUTSequence = () => {
    setStage('scramble');
    playPulse(50);
    playTensionRiser(2.4);
    let step = 0;

    // Fast Phase (0 - 1.8s)
    const interval = setInterval(() => {
      step++;
      const current = names[step % names.length] || `player_${step}`;
      setDisplayName(`@${current.replace('@', '')}`);
      if (step % 2 === 0) playCasinoTick(1.1 + (step % 3) * 0.12);
    }, 65);

    // Suspense Deceleration (1.8s - 2.8s)
    const suspenseTimer = setTimeout(() => {
      clearInterval(interval);
      setStage('suspense');

      let slowStep = 0;
      const slowInterval = setInterval(() => {
        slowStep++;
        playCasinoTick(0.7 - slowStep * 0.08);

        if (slowStep >= 4) {
          clearInterval(slowInterval);
          // Walkout Climax
          setStage('walkout');
          setDisplayName(`@${winnerHandle}`);
          playStampLock();
          playSupernovaExplosion();
          playHologramFoilChime();
        } else {
          const slowCand = names[(slowStep * 4) % names.length] || `card_${slowStep}`;
          setDisplayName(`@${slowCand.replace('@', '')}`);
        }
      }, 180);
    }, 1800);

    return () => {
      clearInterval(interval);
      clearTimeout(suspenseTimer);
    };
  };

  useEffect(() => {
    const cleanup = startFUTSequence();
    return () => cleanup?.();
  }, [names, winnerHandle]);

  return (
    <div
      className="fut-engine-root"
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
    >
      {/* Cinematic Anamorphic Bars */}
      <div className="fut-letterbox-top" />
      <div className="fut-letterbox-bottom" />

      {/* Stadium Light Pillars */}
      <div className="fut-light-pylons">
        <div className="fut-pylon fut-pylon-1" />
        <div className="fut-pylon fut-pylon-2" />
        <div className="fut-pylon fut-pylon-3" />
        <div className="fut-pylon fut-pylon-4" />
      </div>

      <div className="fut-ground-smoke" />

      {/* Confetti & Spark Canvas */}
      {stage === 'walkout' && (
        <canvas ref={canvasRef} style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 40 }} />
      )}

      {/* 3D Holographic Foil Card */}
      <div
        ref={cardRef}
        className="fut-card-wrapper"
        style={{
          transform: `rotateX(${cardTilt.x}deg) rotateY(${cardTilt.y}deg)`,
          '--foil-angle': `${cardTilt.foilAngle}deg`
        }}
      >
        <div className="fut-card-body">
          <div className="fut-foil-overlay" />

          {/* Header */}
          <div className="fut-card-header">
            <div className="fut-rating-block">
              <span className="fut-rating-score">99</span>
              <span className="fut-rating-pos">FAIR</span>
            </div>
            <div className="fut-badge-pill">
              <Crown size={12} style={{ marginRight: 4 }} /> FAIRDRAW
            </div>
          </div>

          {/* Center Display / Avatar Walkout */}
          <div className="fut-card-center">
            {stage === 'walkout' ? (
              <div className="fut-avatar-halo">
                <div className="fut-halo-ring" />
                <img
                  src={winnerAvatar}
                  alt={winnerHandle}
                  className="fut-avatar-img"
                />
              </div>
            ) : (
              <div style={{ width: 100, height: 100, borderRadius: '50%', background: 'rgba(251, 191, 36, 0.1)', border: '2px dashed rgba(251, 191, 36, 0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 12 }}>
                <Trophy size={40} color="#fbbf24" />
              </div>
            )}

            <div className="fut-candidate-scramble">
              {stage === 'walkout' ? `@${winnerHandle}` : displayName}
            </div>

            {stage === 'walkout' && (
              <div style={{ color: '#4ade80', fontSize: 12, fontWeight: 900, letterSpacing: 1.5, display: 'flex', alignItems: 'center', gap: 5, marginTop: 4 }}>
                <CheckCircle2 size={14} /> GANADOR OFICIAL 99★
              </div>
            )}
          </div>

          {/* Bottom Card Attributes */}
          <div className="fut-stats-grid">
            <div className="fut-stat-item">
              <span className="fut-stat-val">99</span>
              <span className="fut-stat-lbl">SUERTE</span>
            </div>
            <div className="fut-stat-item">
              <span className="fut-stat-val">100%</span>
              <span className="fut-stat-lbl">AUDIT</span>
            </div>
            <div className="fut-stat-item">
              <span className="fut-stat-val">{totalComments > 0 ? totalComments.toLocaleString() : '14.8K'}</span>
              <span className="fut-stat-lbl">TICKETS</span>
            </div>
          </div>
        </div>
      </div>

      {/* Action Controls */}
      {stage === 'walkout' && (
        <div style={{ position: 'absolute', bottom: 24, zIndex: 60, display: 'flex', gap: 12 }}>
          <button
            onClick={startFUTSequence}
            style={{
              background: 'rgba(255,255,255,0.1)',
              color: '#fff',
              border: '1px solid rgba(255,255,255,0.3)',
              borderRadius: 14,
              padding: '10px 18px',
              fontSize: 13,
              fontWeight: 800,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 6
            }}
          >
            <RotateCcw size={14} /> Abrir de Nuevo
          </button>

          {onDone && (
            <button
              onClick={onDone}
              style={{
                background: 'linear-gradient(180deg, #fbbf24 0%, #d97706 100%)',
                color: '#451a03',
                border: '2px solid #fef08a',
                borderRadius: 14,
                padding: '10px 24px',
                fontSize: 14,
                fontWeight: 900,
                cursor: 'pointer',
                letterSpacing: 1,
                boxShadow: '0 0 25px rgba(251, 191, 36, 0.7)'
              }}
            >
              VER CERTIFICADO OFICIAL →
            </button>
          )}
        </div>
      )}
    </div>
  );
};

