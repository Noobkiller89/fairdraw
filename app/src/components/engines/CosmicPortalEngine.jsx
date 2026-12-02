import React, { useState, useEffect, useRef } from 'react';
import { Sparkles, CheckCircle2, RotateCcw, Flame, Globe } from 'lucide-react';
import { playEldritchPortal, playSupernovaExplosion, playStampLock, playPulse, playCasinoTick, playCrystalChime } from '../../audioFX';
import './CosmicPortalEngine.css';

export const CosmicPortalEngine = ({
  names = [],
  winner = null,
  onDone,
  onReplay,
  brandLogo,
  isAI = false,
  totalComments = 0
}) => {
  const [stage, setStage] = useState('swirling'); // 'swirling' -> 'imploding' -> 'supernova'
  const [displayName, setDisplayName] = useState('@...');
  const canvasRef = useRef(null);

  const winnerHandle = (winner?.user || names[0] || 'erickl.rm89').replace('@', '');
  const winnerAvatar = winner?.avatar || `https://api.dicebear.com/7.x/avataaars/svg?seed=${winnerHandle}&backgroundColor=b6e3f4`;

  // 1. Doctor Strange Burning Eldritch Spark Ring Physics Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    const sparks = [];
    const numSparks = 200;
    const ringRadius = Math.min(canvas.width, canvas.height) * 0.28;

    for (let i = 0; i < numSparks; i++) {
      const angle = (i / numSparks) * Math.PI * 2;
      sparks.push({
        angle,
        radius: ringRadius + (Math.random() - 0.5) * 40,
        speed: 0.04 + Math.random() * 0.04,
        size: 1.5 + Math.random() * 3.5,
        life: Math.random(),
        color: ['#fbbf24', '#f97316', '#ef4444', '#fef08a', '#ffffff'][i % 5],
        radialVel: (Math.random() - 0.5) * 2
      });
    }

    let animId;
    const renderPortal = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const cx = canvas.width / 2;
      const cy = canvas.height / 2;

      sparks.forEach(s => {
        s.angle += s.speed * (stage === 'swirling' ? 1.5 : stage === 'imploding' ? 0.3 : 0.8);
        s.life -= 0.015;

        if (s.life <= 0) {
          s.life = 1;
          s.radius = ringRadius + (Math.random() - 0.5) * 40;
        }

        // Tangential trail position
        const x = cx + Math.cos(s.angle) * s.radius;
        const y = cy + Math.sin(s.angle) * s.radius;

        ctx.beginPath();
        ctx.arc(x, y, s.size, 0, Math.PI * 2);
        ctx.fillStyle = s.color;
        ctx.shadowColor = s.color;
        ctx.shadowBlur = 12;
        ctx.globalAlpha = Math.max(0, s.life);
        ctx.fill();
        ctx.globalAlpha = 1;
      });

      animId = requestAnimationFrame(renderPortal);
    };

    renderPortal();
    return () => cancelAnimationFrame(animId);
  }, [stage]);

  // 2. Sequence Controller
  const startCosmicSequence = () => {
    setStage('swirling');
    playPulse(45);
    playEldritchPortal();
    let step = 0;

    // Swirling Fast Phase (0 - 2.0s)
    const interval = setInterval(() => {
      step++;
      const current = names[step % names.length] || `singularity_${step}`;
      setDisplayName(`@${current.replace('@', '')}`);
      if (step % 2 === 0) playCasinoTick(1.2 + (step % 3) * 0.15);
    }, 70);

    // Implosion & Big Bang (2.0s - 2.8s)
    const implosionTimer = setTimeout(() => {
      clearInterval(interval);
      setStage('imploding');

      let slowStep = 0;
      const slowInterval = setInterval(() => {
        slowStep++;
        playCasinoTick(0.7 - slowStep * 0.1);

        if (slowStep >= 4) {
          clearInterval(slowInterval);
          // SUPERNOVA CLIMAX
          setStage('supernova');
          setDisplayName(`@${winnerHandle}`);
          playStampLock();
          playSupernovaExplosion();
          playCrystalChime();
        } else {
          const slowCand = names[(slowStep * 3) % names.length] || `portal_${slowStep}`;
          setDisplayName(`@${slowCand.replace('@', '')}`);
        }
      }, 160);
    }, 2000);

    return () => {
      clearInterval(interval);
      clearTimeout(implosionTimer);
    };
  };

  useEffect(() => {
    const cleanup = startCosmicSequence();
    return () => cleanup?.();
  }, [names, winnerHandle]);

  return (
    <div className="cosmic-engine-root">
      <div className="cosmic-nebula-glow" />

      {/* Rotating Sacred Mandala Geometry */}
      <div className="cosmic-mandala-rig">
        <div className="cosmic-mandala-inner" />
      </div>

      {/* Burning Eldritch Sparks Canvas */}
      <canvas ref={canvasRef} className="cosmic-portal-canvas" />

      {/* Portal Core Window without clunky card framing */}
      <div className="cosmic-portal-core">
        {stage === 'supernova' ? (
          <div className="cosmic-winner-reveal">
            <img
              src={winnerAvatar}
              alt={winnerHandle}
              className="cosmic-winner-avatar"
            />
            <div style={{ fontSize: 34, fontWeight: 900, color: '#fef08a', letterSpacing: 2, textShadow: '0 0 30px #fbbf24, 0 0 60px #f97316' }}>
              @{winnerHandle}
            </div>
            <div style={{ color: '#4ade80', fontSize: 13, fontWeight: 900, letterSpacing: 1.5, display: 'flex', alignItems: 'center', gap: 6 }}>
              <CheckCircle2 size={16} /> GANADOR OFICIAL CERTIFICADO
            </div>
          </div>
        ) : (
          <div className="cosmic-scramble-text">{displayName}</div>
        )}

        {/* Action Controls */}
        {stage === 'supernova' && (
          <div style={{ display: 'flex', gap: 12, justifyContent: 'center', marginTop: 26 }}>
            <button
              onClick={startCosmicSequence}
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
              <RotateCcw size={14} /> Reabrir Portal
            </button>

            {onDone && (
              <button
                onClick={onDone}
                style={{
                  background: 'linear-gradient(135deg, #f97316 0%, #d97706 100%)',
                  color: '#fff',
                  border: '2px solid #fef08a',
                  borderRadius: 14,
                  padding: '10px 24px',
                  fontSize: 14,
                  fontWeight: 900,
                  cursor: 'pointer',
                  letterSpacing: 1,
                  boxShadow: '0 0 25px rgba(249, 115, 22, 0.7)'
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
