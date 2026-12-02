import React, { useState, useEffect, useRef } from 'react';
import { Lock, Unlock, Crown, CheckCircle2, RotateCcw, ShieldCheck } from 'lucide-react';
import { playMechanicalLever, playReelClunk, playPneumaticHiss, playCasinoJackpot, playStampLock, playPulse, playCasinoTick } from '../../audioFX';
import './VegasVaultEngine.css';

export const VegasVaultEngine = ({
  names = [],
  winner = null,
  onDone,
  onReplay,
  brandLogo,
  isAI = false,
  totalComments = 0
}) => {
  const [stage, setStage] = useState('locking_dials'); // 'locking_dials' -> 'vault_opening' -> 'jackpot_vault'
  const [displayName, setDisplayName] = useState('@...');
  const [dialsLocked, setDialsLocked] = useState([false, false, false]);
  const canvasRef = useRef(null);

  const winnerHandle = (winner?.user || names[0] || 'erickl.rm89').replace('@', '');
  const winnerAvatar = winner?.avatar || `https://api.dicebear.com/7.x/avataaars/svg?seed=${winnerHandle}&backgroundColor=b6e3f4`;

  // 1. 3D Embossed Gold Coin Shower Canvas
  useEffect(() => {
    if (stage !== 'jackpot_vault') return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    const coins = [];
    for (let i = 0; i < 140; i++) {
      coins.push({
        x: Math.random() * canvas.width,
        y: -40 - Math.random() * 400,
        vx: (Math.random() - 0.5) * 6,
        vy: 5 + Math.random() * 8,
        radius: 12 + Math.random() * 12,
        rot: Math.random() * Math.PI,
        vRot: (Math.random() - 0.5) * 0.2,
        color: ['#fbbf24', '#f59e0b', '#ffd700', '#fef08a'][i % 4],
        symbol: ['$', '★', '7', '💎'][i % 4]
      });
    }

    let animId;
    const renderCoins = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      coins.forEach(c => {
        c.x += c.vx;
        c.y += c.vy;
        c.rot += c.vRot;

        ctx.save();
        ctx.translate(c.x, c.y);
        ctx.rotate(c.rot);
        ctx.beginPath();
        ctx.arc(0, 0, c.radius, 0, Math.PI * 2);
        ctx.fillStyle = c.color;
        ctx.shadowColor = '#fbbf24';
        ctx.shadowBlur = 10;
        ctx.fill();

        ctx.fillStyle = '#451a03';
        ctx.font = `900 ${c.radius * 0.9}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(c.symbol, 0, 0);
        ctx.restore();
      });

      animId = requestAnimationFrame(renderCoins);
    };

    renderCoins();
    return () => cancelAnimationFrame(animId);
  }, [stage]);

  // 2. Sequence Controller
  const startVaultSequence = () => {
    setStage('locking_dials');
    setDialsLocked([false, false, false]);
    playPulse(55);
    playMechanicalLever();
    let step = 0;

    // Dial 1 Lock (0.8s)
    const dial1 = setTimeout(() => {
      setDialsLocked([true, false, false]);
      playReelClunk(160);
    }, 800);

    // Dial 2 Lock (1.5s)
    const dial2 = setTimeout(() => {
      setDialsLocked([true, true, false]);
      playReelClunk(140);
    }, 1500);

    // Dial 3 Lock & Vault Open (2.2s)
    const dial3 = setTimeout(() => {
      setDialsLocked([true, true, true]);
      playReelClunk(110);
      playPneumaticHiss();
      setStage('vault_opening');

      setTimeout(() => {
        setStage('jackpot_vault');
        setDisplayName(`@${winnerHandle}`);
        playStampLock();
        playCasinoJackpot();
      }, 600);
    }, 2200);

    // Fast candidate scramble
    const interval = setInterval(() => {
      step++;
      const current = names[step % names.length] || `vault_${step}`;
      setDisplayName(`@${current.replace('@', '')}`);
      if (step % 2 === 0) playCasinoTick(1.0 + (step % 3) * 0.12);
    }, 70);

    return () => {
      clearInterval(interval);
      clearTimeout(dial1);
      clearTimeout(dial2);
      clearTimeout(dial3);
    };
  };

  useEffect(() => {
    const cleanup = startVaultSequence();
    return () => cleanup?.();
  }, [names, winnerHandle]);

  return (
    <div className="vault-engine-root">
      {/* Gold Coin Waterfall Canvas */}
      {stage === 'jackpot_vault' && (
        <canvas ref={canvasRef} style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 35 }} />
      )}

      {/* 3D Bank Vault Door */}
      <div className={`vault-door-container ${stage === 'jackpot_vault' ? 'vault-door-open' : ''}`}>
        <div className="vault-spokes-ring" />

        <div className="vault-inner-chamber">
          <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
            <div style={{ padding: '4px 10px', borderRadius: 99, background: dialsLocked[0] ? '#22c55e' : 'rgba(255,255,255,0.1)', color: '#fff', fontSize: 11, fontWeight: 900 }}>
              DIAL 1 {dialsLocked[0] ? '✓' : '...'}
            </div>
            <div style={{ padding: '4px 10px', borderRadius: 99, background: dialsLocked[1] ? '#22c55e' : 'rgba(255,255,255,0.1)', color: '#fff', fontSize: 11, fontWeight: 900 }}>
              DIAL 2 {dialsLocked[1] ? '✓' : '...'}
            </div>
            <div style={{ padding: '4px 10px', borderRadius: 99, background: dialsLocked[2] ? '#22c55e' : 'rgba(255,255,255,0.1)', color: '#fff', fontSize: 11, fontWeight: 900 }}>
              DIAL 3 {dialsLocked[2] ? '✓' : '...'}
            </div>
          </div>

          {stage === 'jackpot_vault' ? (
            <div className="vault-winner-reveal">
              <img
                src={winnerAvatar}
                alt={winnerHandle}
                className="vault-winner-avatar"
              />
              <div style={{ fontSize: 32, fontWeight: 900, color: '#fef08a', letterSpacing: 2, textShadow: '0 0 20px #fbbf24' }}>
                @{winnerHandle}
              </div>
              <div style={{ color: '#4ade80', fontSize: 13, fontWeight: 900, display: 'flex', alignItems: 'center', gap: 5 }}>
                <CheckCircle2 size={15} /> GANADOR OFICIAL CERTIFICADO
              </div>
            </div>
          ) : (
            <div className="vault-scramble-text">{displayName}</div>
          )}
        </div>
      </div>

      {/* Action Controls */}
      {stage === 'jackpot_vault' && (
        <div style={{ position: 'absolute', bottom: 24, zIndex: 50, display: 'flex', gap: 12 }}>
          <button
            onClick={startVaultSequence}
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
            <RotateCcw size={14} /> Reabrir Bóveda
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
              VER CERTIFICADO Y DETALLES →
            </button>
          )}
        </div>
      )}
    </div>
  );
};
