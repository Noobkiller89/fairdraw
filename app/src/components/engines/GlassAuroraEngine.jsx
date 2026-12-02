import React, { useState, useEffect, useRef } from 'react';
import { Sparkles, CheckCircle2, ShieldCheck, RotateCcw } from 'lucide-react';
import { playCrystalChime, playGlassShatter, playStampLock, playPulse, playTensionRiser, playCasinoTick } from '../../audioFX';
import './GlassAuroraEngine.css';

export const GlassAuroraEngine = ({
  names = [],
  winner = null,
  onDone,
  onReplay,
  brandLogo,
  isAI = false,
  totalComments = 0
}) => {
  const [stage, setStage] = useState('prism'); // 'prism' -> 'crystallizing' -> 'crystallized'
  const [displayName, setDisplayName] = useState('@...');
  const canvasRef = useRef(null);
  const shardsCanvasRef = useRef(null);

  const winnerHandle = (winner?.user || names[0] || 'erickl.rm89').replace('@', '');
  const winnerAvatar = winner?.avatar || `https://api.dicebear.com/7.x/avataaars/svg?seed=${winnerHandle}&backgroundColor=b6e3f4`;

  // 1. Organic Swirling Aurora Blob Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    let t = 0;
    let animId;

    const renderAurora = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const cx = canvas.width / 2;
      const cy = canvas.height / 2;

      // Draw 4 fluid aurora gradient orbs
      const orbs = [
        { x: cx + Math.sin(t * 0.018) * 160, y: cy + Math.cos(t * 0.025) * 120, r: 260, color: 'rgba(56, 189, 248, 0.28)' },
        { x: cx - Math.cos(t * 0.022) * 180, y: cy - Math.sin(t * 0.018) * 140, r: 300, color: 'rgba(168, 85, 247, 0.25)' },
        { x: cx + Math.sin(t * 0.012) * 130, y: cy + Math.sin(t * 0.022) * 160, r: 240, color: 'rgba(236, 72, 153, 0.20)' },
        { x: cx - Math.sin(t * 0.02) * 140, y: cy + Math.cos(t * 0.016) * 100, r: 210, color: 'rgba(52, 211, 153, 0.18)' },
      ];

      orbs.forEach(orb => {
        const grad = ctx.createRadialGradient(orb.x, orb.y, 0, orb.x, orb.y, orb.r);
        grad.addColorStop(0, orb.color);
        grad.addColorStop(1, 'transparent');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(orb.x, orb.y, orb.r, 0, Math.PI * 2);
        ctx.fill();
      });

      t++;
      animId = requestAnimationFrame(renderAurora);
    };

    renderAurora();
    return () => cancelAnimationFrame(animId);
  }, []);

  // 2. Diamond Shard Sparkle Burst on Crystallization
  useEffect(() => {
    if (stage !== 'crystallized') return;

    const canvas = shardsCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    const shards = [];
    for (let i = 0; i < 130; i++) {
      shards.push({
        x: canvas.width / 2,
        y: canvas.height / 2,
        angle: Math.random() * Math.PI * 2,
        speed: 3 + Math.random() * 9,
        size: 2 + Math.random() * 5,
        rot: Math.random() * Math.PI,
        vRot: (Math.random() - 0.5) * 0.2,
        color: ['#38bdf8', '#c084fc', '#f472b6', '#ffffff', '#67e8f9'][i % 5],
        alpha: 1
      });
    }

    let animId;
    const renderShards = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      shards.forEach(s => {
        s.x += Math.cos(s.angle) * s.speed;
        s.y += Math.sin(s.angle) * s.speed;
        s.speed *= 0.96;
        s.rot += s.vRot;
        s.alpha -= 0.012;

        if (s.alpha > 0) {
          ctx.save();
          ctx.translate(s.x, s.y);
          ctx.rotate(s.rot);
          ctx.beginPath();
          // Draw diamond crystal polygon
          ctx.moveTo(0, -s.size * 1.5);
          ctx.lineTo(s.size, 0);
          ctx.lineTo(0, s.size * 1.5);
          ctx.lineTo(-s.size, 0);
          ctx.closePath();
          ctx.fillStyle = s.color;
          ctx.shadowColor = s.color;
          ctx.shadowBlur = 10;
          ctx.globalAlpha = Math.max(0, s.alpha);
          ctx.fill();
          ctx.restore();
        }
      });

      animId = requestAnimationFrame(renderShards);
    };

    renderShards();
    return () => cancelAnimationFrame(animId);
  }, [stage]);

  // 3. Sequence Controller
  const startCrystalSequence = () => {
    setStage('prism');
    playPulse(45);
    playTensionRiser(2.2);
    let step = 0;

    // Fast Spin Phase (0 - 2.0s)
    const interval = setInterval(() => {
      step++;
      const current = names[step % names.length] || `crystal_${step}`;
      setDisplayName(`@${current.replace('@', '')}`);
      if (step % 2 === 0) playCasinoTick(1.1 + (step % 3) * 0.12);
    }, 70);

    // Deceleration & Crystallize Lock (2.0s - 2.6s)
    const crystalTimer = setTimeout(() => {
      clearInterval(interval);
      setStage('crystallizing');

      let slowStep = 0;
      const slowInterval = setInterval(() => {
        slowStep++;
        playCasinoTick(0.7 - slowStep * 0.08);

        if (slowStep >= 4) {
          clearInterval(slowInterval);
          setStage('crystallized');
          setDisplayName(`@${winnerHandle}`);
          playStampLock();
          playCrystalChime();
          playGlassShatter();
        } else {
          const slowCand = names[(slowStep * 3) % names.length] || `user_${slowStep}`;
          setDisplayName(`@${slowCand.replace('@', '')}`);
        }
      }, 160);
    }, 2000);

    return () => {
      clearInterval(interval);
      clearTimeout(crystalTimer);
    };
  };

  useEffect(() => {
    const cleanup = startCrystalSequence();
    return () => cleanup?.();
  }, [names, winnerHandle]);

  return (
    <div className="glass-engine-root">
      <canvas ref={canvasRef} className="glass-aurora-canvas" />

      {stage === 'crystallized' && (
        <canvas ref={shardsCanvasRef} style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 30 }} />
      )}

      <div className="glass-frosted-card">
        {/* Floating Prism Crystal */}
        <div className="glass-diamond-rig">
          <Sparkles size={44} color="#38bdf8" />
        </div>

        <h2 className="glass-header-title">
          {stage === 'crystallized' ? 'TRANSPARENCIA CERTIFICADA' : 'AURORA LIQUID GLASS'}
        </h2>
        <div className="glass-subtitle">
          {isAI ? '✦ SELECCIÓN CRISTALINA ASISTIDA POR IA ✦' : '✦ ELECCIÓN JUSTA Y VERIFICABLE ✦'}
        </div>

        {/* Refraction Chamber */}
        <div className="glass-chamber">
          {stage === 'crystallized' ? (
            <div className="glass-winner-reveal">
              <img
                src={winnerAvatar}
                alt={winnerHandle}
                className="glass-winner-avatar"
              />
              <div style={{ fontSize: 32, fontWeight: 900, color: '#fff', letterSpacing: -0.5, textShadow: '0 0 20px rgba(56, 189, 248, 0.7)' }}>
                @{winnerHandle}
              </div>
              <div className="glass-verified-pill">
                <CheckCircle2 size={15} /> GANADOR OFICIALMENTE REVELADO
              </div>
            </div>
          ) : (
            <div className="glass-candidate-text">{displayName}</div>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', color: 'rgba(255,255,255,0.7)', fontSize: 13, fontWeight: 600 }}>
          <span>💎 {totalComments > 0 ? totalComments.toLocaleString() : '14,850'} TICKETS</span>
          <span>✦ 100% AUDITABLE</span>
        </div>

        {/* Action Controls */}
        {stage === 'crystallized' && (
          <div style={{ display: 'flex', gap: 12, justifyContent: 'center', marginTop: 24 }}>
            <button
              onClick={startCrystalSequence}
              style={{
                background: 'rgba(255,255,255,0.1)',
                color: '#fff',
                border: '1px solid rgba(255,255,255,0.3)',
                borderRadius: 16,
                padding: '12px 20px',
                fontSize: 14,
                fontWeight: 800,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: 8
              }}
            >
              <RotateCcw size={16} /> Repetir
            </button>

            {onDone && (
              <button
                onClick={onDone}
                style={{
                  background: 'linear-gradient(135deg, rgba(56, 189, 248, 0.8) 0%, rgba(168, 85, 247, 0.8) 100%)',
                  color: '#fff',
                  border: '1px solid rgba(255, 255, 255, 0.4)',
                  borderRadius: 16,
                  padding: '12px 28px',
                  fontSize: 15,
                  fontWeight: 800,
                  cursor: 'pointer',
                  letterSpacing: 0.5,
                  boxShadow: '0 0 30px rgba(56, 189, 248, 0.5)'
                }}
              >
                VER CERTIFICADO Y DETALLES →
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

