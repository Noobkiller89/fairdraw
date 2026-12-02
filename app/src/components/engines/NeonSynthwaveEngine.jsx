import React, { useState, useEffect, useRef } from 'react';
import { Zap, Flame, Sparkles, CheckCircle2, RotateCcw } from 'lucide-react';
import { playSynthwaveSweep, playStampLock, playWarpRamp, playHighTechBeep, playTensionRiser, playCasinoTick } from '../../audioFX';
import './NeonSynthwaveEngine.css';

export const NeonSynthwaveEngine = ({
  names = [],
  winner = null,
  onDone,
  onReplay,
  brandLogo,
  isAI = false,
  totalComments = 0
}) => {
  const [stage, setStage] = useState('racing'); // 'racing' -> 'decelerating' -> 'neon_winner'
  const [speed, setSpeed] = useState(25);
  const [displayName, setDisplayName] = useState('@...');
  const canvasRef = useRef(null);

  const winnerHandle = (winner?.user || names[0] || 'erickl.rm89').replace('@', '');
  const winnerAvatar = winner?.avatar || `https://api.dicebear.com/7.x/avataaars/svg?seed=${winnerHandle}&backgroundColor=b6e3f4`;

  // 1. 3D Outrun Synthwave Perspective Grid Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    let offset = 0;
    let animId;

    const renderGrid = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const horizon = canvas.height * 0.55;

      // Draw Horizon Neon Line
      ctx.strokeStyle = '#d946ef';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(0, horizon);
      ctx.lineTo(canvas.width, horizon);
      ctx.stroke();

      // Perspective Grid Lines (Vertical rays)
      const numLines = 26;
      for (let i = -numLines; i <= numLines; i++) {
        const xStart = canvas.width / 2 + (i * 18);
        const xEnd = canvas.width / 2 + (i * 130);

        ctx.strokeStyle = i % 2 === 0 ? 'rgba(217, 70, 239, 0.45)' : 'rgba(6, 182, 212, 0.35)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(xStart, horizon);
        ctx.lineTo(xEnd, canvas.height);
        ctx.stroke();
      }

      // Horizontal Moving Grid Lines with exponential acceleration
      offset = (offset + (stage === 'racing' ? 9 : stage === 'decelerating' ? 4 : 1.2)) % 45;
      for (let y = horizon; y < canvas.height; y += Math.pow((y - horizon) / 20, 1.35)) {
        const lineY = y + offset * ((y - horizon) / (canvas.height - horizon));
        if (lineY > horizon && lineY < canvas.height) {
          ctx.strokeStyle = 'rgba(217, 70, 239, 0.55)';
          ctx.beginPath();
          ctx.moveTo(0, lineY);
          ctx.lineTo(canvas.width, lineY);
          ctx.stroke();
        }
      }

      animId = requestAnimationFrame(renderGrid);
    };

    renderGrid();
    return () => cancelAnimationFrame(animId);
  }, [stage]);

  // 2. Sequence Controller
  const startRaceSequence = () => {
    setStage('racing');
    setSpeed(25);
    playWarpRamp(2.2);
    playTensionRiser(2.2);
    let step = 0;

    // Fast Race Highway Acceleration (0 - 2.0s)
    const interval = setInterval(() => {
      step++;
      const current = names[step % names.length] || `rider_${step}`;
      setDisplayName(`@${current.replace('@', '')}`);
      setSpeed(Math.min(180, 25 + step * 6));
      if (step % 2 === 0) playHighTechBeep(900 + step * 35);
    }, 65);

    // Deceleration & Climax (2.0s - 2.8s)
    const winTimer = setTimeout(() => {
      clearInterval(interval);
      setStage('decelerating');

      let slowStep = 0;
      const slowInterval = setInterval(() => {
        slowStep++;
        playCasinoTick(0.7 - slowStep * 0.08);

        if (slowStep >= 4) {
          clearInterval(slowInterval);
          setStage('neon_winner');
          setDisplayName(`@${winnerHandle}`);
          setSpeed(88);
          playStampLock();
          playSynthwaveSweep();
        } else {
          const slowCand = names[(slowStep * 4) % names.length] || `rider_${slowStep}`;
          setDisplayName(`@${slowCand.replace('@', '')}`);
        }
      }, 160);
    }, 2000);

    return () => {
      clearInterval(interval);
      clearTimeout(winTimer);
    };
  };

  useEffect(() => {
    const cleanup = startRaceSequence();
    return () => cleanup?.();
  }, [names, winnerHandle]);

  return (
    <div className="neon-engine-root">
      <div className="neon-retro-sun" />
      <canvas ref={canvasRef} className="neon-grid-canvas" />

      <div className="neon-billboard-card">
        <h1 className="neon-title-tube">
          {stage === 'neon_winner' ? '⚡ WINNER LOCKED ⚡' : '🚀 SYNTHWAVE SPEEDWAY'}
        </h1>

        <div className="neon-speed-meter">
          <span>⚡ VELOCIDAD: <strong>{stage === 'neon_winner' ? '88 MPH (WARP)' : `${speed} MPH`}</strong></span>
          <span>✦ EN CARRERA: <strong>{totalComments > 0 ? totalComments.toLocaleString() : '14,850'}</strong></span>
        </div>

        <div className="neon-road-box">
          {stage === 'neon_winner' ? (
            <div className="neon-winner-reveal">
              <img
                src={winnerAvatar}
                alt={winnerHandle}
                className="neon-avatar-glow"
              />
              <div style={{ fontSize: 34, fontWeight: 900, color: '#d946ef', letterSpacing: 2, textShadow: '0 0 20px #d946ef, 0 0 40px #06b6d4' }}>
                @{winnerHandle}
              </div>
              <div style={{ color: '#06b6d4', fontSize: 13, letterSpacing: 2, display: 'flex', alignItems: 'center', gap: 6 }}>
                <CheckCircle2 size={16} /> GANADOR OFICIAL SYNTHWAVE
              </div>
            </div>
          ) : (
            <div className="neon-candidate-text">{displayName}</div>
          )}
        </div>

        {/* Action Controls */}
        {stage === 'neon_winner' && (
          <div style={{ display: 'flex', gap: 12, justifyContent: 'center', marginTop: 22 }}>
            <button
              onClick={startRaceSequence}
              style={{
                background: 'rgba(217, 70, 239, 0.15)',
                color: '#d946ef',
                border: '1px solid rgba(217, 70, 239, 0.4)',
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
              <RotateCcw size={16} /> Repetir Carrera
            </button>

            {onDone && (
              <button
                onClick={onDone}
                style={{
                  background: 'linear-gradient(135deg, #d946ef 0%, #06b6d4 100%)',
                  color: '#fff',
                  border: 'none',
                  borderRadius: 14,
                  padding: '12px 30px',
                  fontSize: 15,
                  fontWeight: 900,
                  cursor: 'pointer',
                  letterSpacing: 2,
                  boxShadow: '0 0 35px rgba(217, 70, 239, 0.75)'
                }}
              >
                VERIFICAR CERTIFICADO →
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
