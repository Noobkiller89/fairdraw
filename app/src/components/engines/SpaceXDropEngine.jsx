import React, { useState, useEffect, useRef } from 'react';
import { Rocket, Flame, CheckCircle2, RotateCcw, AlertTriangle, ShieldCheck } from 'lucide-react';
import { playWarpRamp, playGroundImpact, playPneumaticHiss, playStampLock, playPulse, playCasinoTick, playSupernovaExplosion } from '../../audioFX';
import './SpaceXDropEngine.css';

export const SpaceXDropEngine = ({
  names = [],
  winner = null,
  onDone,
  onReplay,
  brandLogo,
  isAI = false,
  totalComments = 0
}) => {
  const [stage, setStage] = useState('reentry'); // 'reentry' -> 'impact' -> 'opened'
  const [displayName, setDisplayName] = useState('@...');
  const [isShaking, setIsShaking] = useState(false);
  const canvasRef = useRef(null);

  const winnerHandle = (winner?.user || names[0] || 'erickl.rm89').replace('@', '');
  const winnerAvatar = winner?.avatar || `https://api.dicebear.com/7.x/avataaars/svg?seed=${winnerHandle}&backgroundColor=b6e3f4`;

  // 1. Atmospheric Plasma Fire Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    const flames = [];
    for (let i = 0; i < 90; i++) {
      flames.push({
        x: Math.random() * canvas.width,
        y: Math.random() * canvas.height,
        len: 20 + Math.random() * 80,
        speed: 12 + Math.random() * 18,
        color: ['#f97316', '#ef4444', '#facc15', '#ffffff'][i % 4],
        width: 1.5 + Math.random() * 2.5
      });
    }

    let animId;
    const renderFlames = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      flames.forEach(f => {
        f.y += f.speed;
        if (f.y > canvas.height + 50) {
          f.y = -50;
          f.x = Math.random() * canvas.width;
        }

        ctx.strokeStyle = f.color;
        ctx.lineWidth = f.width;
        ctx.beginPath();
        ctx.moveTo(f.x, f.y);
        ctx.lineTo(f.x, f.y + f.len);
        ctx.stroke();
      });

      animId = requestAnimationFrame(renderFlames);
    };

    renderFlames();
    return () => cancelAnimationFrame(animId);
  }, []);

  // 2. Sequence Controller
  const startDropSequence = () => {
    setStage('reentry');
    setIsShaking(false);
    playPulse(55);
    playWarpRamp(2.0);
    let step = 0;

    // Fast Drop Phase (0 - 1.8s)
    const interval = setInterval(() => {
      step++;
      const current = names[step % names.length] || `reentry_${step}`;
      setDisplayName(`@${current.replace('@', '')}`);
      if (step % 2 === 0) playCasinoTick(1.2 + (step % 3) * 0.15);
    }, 65);

    // Ground Impact & Depressurization (1.8s - 2.6s)
    const impactTimer = setTimeout(() => {
      clearInterval(interval);
      setStage('impact');
      setIsShaking(true);
      playGroundImpact();
      playPneumaticHiss();

      setTimeout(() => {
        setIsShaking(false);
        setStage('opened');
        setDisplayName(`@${winnerHandle}`);
        playStampLock();
        playSupernovaExplosion();
      }, 700);
    }, 1800);

    return () => {
      clearInterval(interval);
      clearTimeout(impactTimer);
    };
  };

  useEffect(() => {
    const cleanup = startDropSequence();
    return () => cleanup?.();
  }, [names, winnerHandle]);

  return (
    <div className={`spacex-engine-root ${isShaking ? 'spacex-screen-shake' : ''}`}>
      {/* Plasma Re-entry Stream Canvas */}
      <canvas ref={canvasRef} className="spacex-reentry-canvas" />

      {/* Titanium Capsule */}
      <div className="spacex-capsule-rig">
        <div className="spacex-telemetry-chamber">
          {stage === 'opened' ? (
            <div className="spacex-winner-reveal">
              <img
                src={winnerAvatar}
                alt={winnerHandle}
                className="spacex-winner-avatar"
              />
              <div style={{ fontSize: 34, fontWeight: 900, color: '#facc15', letterSpacing: 2, textShadow: '0 0 25px #f97316' }}>
                @{winnerHandle}
              </div>
              <div style={{ color: '#4ade80', fontSize: 13, fontWeight: 900, letterSpacing: 1.5, display: 'flex', alignItems: 'center', gap: 6 }}>
                <CheckCircle2 size={16} /> GANADOR OFICIAL CERTIFICADO
              </div>
            </div>
          ) : (
            <div className="spacex-scramble-text">{displayName}</div>
          )}
        </div>

        {/* Action Controls */}
        {stage === 'opened' && (
          <div style={{ display: 'flex', gap: 12, justifyContent: 'center', marginTop: 22 }}>
            <button
              onClick={startDropSequence}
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
              <RotateCcw size={14} /> Lanzar de Nuevo
            </button>

            {onDone && (
              <button
                onClick={onDone}
                style={{
                  background: 'linear-gradient(135deg, #f97316 0%, #ea580c 100%)',
                  color: '#fff',
                  border: '2px solid #fdba74',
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
