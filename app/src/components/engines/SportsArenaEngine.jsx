import React, { useState, useEffect, useRef } from 'react';
import { Trophy, Flame, Zap, CheckCircle2, RotateCcw } from 'lucide-react';
import { playStadiumHorn, playStampLock, playPulse, playCasinoTick, playTensionRiser } from '../../audioFX';
import './SportsArenaEngine.css';

export const SportsArenaEngine = ({
  names = [],
  winner = null,
  onDone,
  onReplay,
  brandLogo,
  isAI = false,
  totalComments = 0
}) => {
  const [stage, setStage] = useState('draft'); // 'draft' -> 'locking' -> 'pick_locked'
  const [displayName, setDisplayName] = useState('@...');
  const canvasRef = useRef(null);
  const cryoCanvasRef = useRef(null);

  const winnerHandle = (winner?.user || names[0] || 'erickl.rm89').replace('@', '');
  const winnerAvatar = winner?.avatar || `https://api.dicebear.com/7.x/avataaars/svg?seed=${winnerHandle}&backgroundColor=b6e3f4`;

  // 1. Stadium Audience Camera Flashbulbs Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    const flashbulbs = [];
    for (let i = 0; i < 45; i++) {
      flashbulbs.push({
        x: Math.random() * canvas.width,
        y: Math.random() * canvas.height,
        radius: 2 + Math.random() * 4,
        flash: Math.random() > 0.8,
        cooldown: Math.random() * 30
      });
    }

    let animId;
    const renderFlashes = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      flashbulbs.forEach(f => {
        f.cooldown--;
        if (f.cooldown <= 0) {
          f.flash = true;
          f.cooldown = 15 + Math.random() * 35;
        } else {
          f.flash = false;
        }

        if (f.flash) {
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.radius * 3, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
          ctx.shadowColor = '#fff';
          ctx.shadowBlur = 18;
          ctx.fill();
        }
      });

      animId = requestAnimationFrame(renderFlashes);
    };

    renderFlashes();
    return () => cancelAnimationFrame(animId);
  }, []);

  // 2. Cryo Pyrotechnics Spark Jets on Climax
  useEffect(() => {
    if (stage !== 'pick_locked') return;

    const canvas = cryoCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    const sparks = [];
    for (let i = 0; i < 160; i++) {
      const fromLeft = i % 2 === 0;
      sparks.push({
        x: fromLeft ? canvas.width * 0.15 : canvas.width * 0.85,
        y: canvas.height * 0.9,
        vx: (fromLeft ? 1 : -1) * (3 + Math.random() * 8) + (Math.random() - 0.5) * 4,
        vy: -12 - Math.random() * 14,
        gravity: 0.35,
        radius: 2 + Math.random() * 3.5,
        color: ['#facc15', '#ef4444', '#f97316', '#ffffff'][i % 4],
        alpha: 1
      });
    }

    let animId;
    const renderCryo = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      sparks.forEach(s => {
        s.x += s.vx;
        s.y += s.vy;
        s.vy += s.gravity;
        s.alpha -= 0.008;

        if (s.alpha > 0) {
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.radius, 0, Math.PI * 2);
          ctx.fillStyle = s.color;
          ctx.shadowColor = s.color;
          ctx.shadowBlur = 12;
          ctx.globalAlpha = Math.max(0, s.alpha);
          ctx.fill();
          ctx.globalAlpha = 1;
        }
      });

      animId = requestAnimationFrame(renderCryo);
    };

    renderCryo();
    return () => cancelAnimationFrame(animId);
  }, [stage]);

  // 3. Dramatic Draft Selection Sequence Controller
  const startDraftSequence = () => {
    setStage('draft');
    playPulse(55);
    playTensionRiser(2.4);
    let step = 0;

    // Fast Draft Scramble Phase (0 - 2.0s)
    const interval = setInterval(() => {
      step++;
      const current = names[step % names.length] || `draft_pick_${step}`;
      setDisplayName(`@${current.replace('@', '')}`);
      if (step % 2 === 0) playCasinoTick(0.9 + (step % 3) * 0.15);
    }, 70);

    // Deceleration & Suspense Phase (2.0s - 2.8s)
    const slowTimer = setTimeout(() => {
      clearInterval(interval);
      setStage('locking');

      let slowStep = 0;
      const slowInterval = setInterval(() => {
        slowStep++;
        playCasinoTick(0.7 - slowStep * 0.08);

        if (slowStep >= 4) {
          clearInterval(slowInterval);
          // Official Lock-in Climax
          setStage('pick_locked');
          setDisplayName(`@${winnerHandle}`);
          playStampLock();
          playStadiumHorn();
        } else {
          const slowCand = names[(slowStep * 4) % names.length] || `pick_${slowStep}`;
          setDisplayName(`@${slowCand.replace('@', '')}`);
        }
      }, 180);
    }, 2000);

    return () => {
      clearInterval(interval);
      clearTimeout(slowTimer);
    };
  };

  useEffect(() => {
    const cleanup = startDraftSequence();
    return () => cleanup?.();
  }, [names, winnerHandle]);

  return (
    <div className="sports-engine-root">
      {/* Stadium Floodlight Cones */}
      <div className="sports-stadium-lights">
        <div className="sports-light-cone sports-cone-l" />
        <div className="sports-light-cone sports-cone-r" />
      </div>

      {/* Audience Flashbulbs */}
      <canvas ref={canvasRef} style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }} />

      {/* Climax Cryo Sparks */}
      {stage === 'pick_locked' && (
        <canvas ref={cryoCanvasRef} style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 30 }} />
      )}

      <div className="sports-jumbotron-frame">
        {/* Steel Suspension Truss Cables */}
        <div className="sports-truss-cables">
          <div className="sports-cable" />
          <div className="sports-cable" />
          <div className="sports-cable" />
          <div className="sports-cable" />
        </div>

        {/* Live Broadcast Header Bar */}
        <div className="sports-broadcast-bar">
          <span className="sports-live-tag">● LIVE STADIUM DRAFT</span>
          <span>{stage === 'pick_locked' ? '🏆 #1 SELECCIÓN OFICIAL' : 'SELECCIONANDO GANADOR'}</span>
          <span>FAIRDRAW ARENA</span>
        </div>

        {/* LED Jumbotron Pixel Screen */}
        <div className="sports-led-screen">
          {stage === 'pick_locked' ? (
            <div className="sports-winner-reveal">
              <img
                src={winnerAvatar}
                alt={winnerHandle}
                className="sports-winner-avatar"
              />
              <div style={{ fontSize: 34, fontWeight: 900, color: '#facc15', letterSpacing: 2, textShadow: '0 0 25px #eab308' }}>
                @{winnerHandle}
              </div>
              <div style={{ color: '#ef4444', fontSize: 13, fontWeight: 900, letterSpacing: 2, display: 'flex', alignItems: 'center', gap: 6 }}>
                <CheckCircle2 size={16} /> CAMPEÓN OFICIAL DEL DRAFT
              </div>
            </div>
          ) : (
            <div className="sports-led-text">{displayName}</div>
          )}
        </div>

        {/* Bottom Ticker */}
        <div className="sports-draft-ticker">
          <span>ENTRADAS EN JUEGO: <strong style={{ color: '#fff' }}>{totalComments > 0 ? totalComments.toLocaleString() : '14,850'}</strong></span>
          <span>MODO: <strong style={{ color: '#ef4444' }}>{isAI ? 'IA FAIR SELECTION' : 'AZAR CERTIFICADO'}</strong></span>
        </div>

        {/* Action Controls */}
        {stage === 'pick_locked' && (
          <div style={{ display: 'flex', gap: 12, justifyContent: 'center', marginTop: 22 }}>
            <button
              onClick={startDraftSequence}
              style={{
                background: 'rgba(255,255,255,0.1)',
                color: '#fff',
                border: '1px solid rgba(255,255,255,0.3)',
                borderRadius: 14,
                padding: '12px 20px',
                fontSize: 14,
                fontWeight: 800,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: 8
              }}
            >
              <RotateCcw size={16} /> Repetir Draft
            </button>

            {onDone && (
              <button
                onClick={onDone}
                style={{
                  background: 'linear-gradient(180deg, #ef4444 0%, #b91c1c 100%)',
                  color: '#fff',
                  border: '2px solid #fca5a5',
                  borderRadius: 14,
                  padding: '12px 28px',
                  fontSize: 15,
                  fontWeight: 900,
                  cursor: 'pointer',
                  letterSpacing: 1.5,
                  boxShadow: '0 0 30px rgba(239, 68, 68, 0.7)'
                }}
              >
                VER RESULTADO & CERTIFICADO →
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

