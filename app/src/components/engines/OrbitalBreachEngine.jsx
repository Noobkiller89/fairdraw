import React, { useState, useEffect, useRef } from 'react';
import { ShieldCheck, Cpu, Terminal, CheckCircle2, RotateCcw, Crosshair } from 'lucide-react';
import { playLaserScan, playHighTechBeep, playMatrixGlitch, playStampLock, playPulse, playCasinoTick } from '../../audioFX';
import './OrbitalBreachEngine.css';

export const OrbitalBreachEngine = ({
  names = [],
  winner = null,
  onDone,
  onReplay,
  brandLogo,
  isAI = true,
  totalComments = 0
}) => {
  const [stage, setStage] = useState('sat_scan'); // 'sat_scan' -> 'biometric_lock' -> 'breached'
  const [displayName, setDisplayName] = useState('SAT_LINK: ACQUIRING...');
  const [telemetry, setTelemetry] = useState({
    coords: '0.1807° S, 78.4678° W',
    entropy: '0.9998',
    packets: '14,850 NODES',
    matchConfidence: '99.9%'
  });
  const canvasRef = useRef(null);

  const winnerHandle = (winner?.user || names[0] || 'erickl.rm89').replace('@', '');
  const winnerAvatar = winner?.avatar || `https://api.dicebear.com/7.x/avataaars/svg?seed=${winnerHandle}&backgroundColor=b6e3f4`;

  // 1. 3D Rotating Wireframe Globe Canvas with Satellite Targeting Ray
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    let rot = 0;
    let animId;

    const renderGlobe = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const cx = canvas.width / 2;
      const cy = canvas.height / 2;
      const r = Math.min(canvas.width, canvas.height) * 0.35;

      // Outer Ring
      ctx.strokeStyle = 'rgba(34, 197, 94, 0.25)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();

      // Rotating Longitudes
      for (let i = 0; i < 6; i++) {
        const angle = rot + (i * Math.PI) / 6;
        const xRad = Math.cos(angle) * r;
        ctx.beginPath();
        ctx.ellipse(cx, cy, Math.abs(xRad), r, 0, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(34, 197, 94, 0.15)';
        ctx.stroke();
      }

      // Latitudes
      for (let y = -0.7; y <= 0.7; y += 0.35) {
        const yr = Math.sqrt(1 - y * y) * r;
        ctx.beginPath();
        ctx.ellipse(cx, cy + y * r, yr, yr * 0.2, 0, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(34, 197, 94, 0.12)';
        ctx.stroke();
      }

      rot += 0.008;
      animId = requestAnimationFrame(renderGlobe);
    };

    renderGlobe();
    return () => cancelAnimationFrame(animId);
  }, []);

  // 2. Sequence Controller
  const startOrbitalSequence = () => {
    setStage('sat_scan');
    playPulse(50);
    playLaserScan();
    let step = 0;

    // Fast Sat Scan (0 - 1.8s)
    const interval = setInterval(() => {
      step++;
      const current = names[step % names.length] || `TARGET_${step}`;
      setDisplayName(`[TARGET] @${current.replace('@', '')}`);
      setTelemetry(prev => ({
        ...prev,
        entropy: (0.998 + Math.random() * 0.0019).toFixed(4),
        coords: `${(Math.random() * 80).toFixed(4)}° N, ${(Math.random() * 180).toFixed(4)}° W`
      }));
      if (step % 2 === 0) playHighTechBeep(1300 + (step % 4) * 140);
    }, 65);

    // Biometric Lock & EMP Breach (1.8s - 2.8s)
    const lockTimer = setTimeout(() => {
      clearInterval(interval);
      setStage('biometric_lock');
      playMatrixGlitch();

      let slowStep = 0;
      const slowInterval = setInterval(() => {
        slowStep++;
        playHighTechBeep(1600 + slowStep * 100);

        if (slowStep >= 4) {
          clearInterval(slowInterval);
          // 100% Target Breached
          setStage('breached');
          setDisplayName(`@${winnerHandle}`);
          playStampLock();
          playMatrixGlitch();
        } else {
          const slowCand = names[(slowStep * 3) % names.length] || `node_${slowStep}`;
          setDisplayName(`@${slowCand.replace('@', '')}`);
        }
      }, 160);
    }, 1800);

    return () => {
      clearInterval(interval);
      clearTimeout(lockTimer);
    };
  };

  useEffect(() => {
    const cleanup = startOrbitalSequence();
    return () => cleanup?.();
  }, [names, winnerHandle]);

  return (
    <div className="orbital-engine-root">
      <div className="orbital-crt-lines" />
      <canvas ref={canvasRef} className="orbital-globe-canvas" />

      {/* Tactical HUD Box */}
      <div className="orbital-hud-box">
        {/* Reticle Target Window */}
        <div className="orbital-target-window">
          {stage === 'breached' ? (
            <div className="orbital-winner-reveal">
              <img
                src={winnerAvatar}
                alt={winnerHandle}
                className="orbital-winner-avatar"
              />
              <div style={{ fontSize: 32, fontWeight: 900, color: '#4ade80', letterSpacing: 2, textShadow: '0 0 25px #22c55e' }}>
                @{winnerHandle}
              </div>
              <div style={{ fontSize: 13, color: '#86efac', display: 'flex', alignItems: 'center', gap: 6, fontWeight: 800 }}>
                <CheckCircle2 size={15} /> IDENTIFICACIÓN BIOMÉTRICA CERTIFICADA
              </div>
            </div>
          ) : (
            <div className="orbital-scramble-text">{displayName}</div>
          )}
        </div>

        {/* Telemetry Matrix */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 11, color: '#86efac', textAlign: 'left', borderTop: '1px solid rgba(34, 197, 94, 0.3)', paddingTop: 10 }}>
          <div>COORD: <span style={{ color: '#fff' }}>{telemetry.coords}</span></div>
          <div>ENTROPÍA: <span style={{ color: '#fff' }}>{telemetry.entropy}</span></div>
          <div>MUESTRAS: <span style={{ color: '#fff' }}>{totalComments > 0 ? totalComments.toLocaleString() : '14,850'}</span></div>
          <div>ESTADO: <span style={{ color: '#4ade80' }}>100% ANTI-BOT OK</span></div>
        </div>

        {/* Action Controls */}
        {stage === 'breached' && (
          <div style={{ display: 'flex', gap: 12, justifyContent: 'center', marginTop: 22 }}>
            <button
              onClick={startOrbitalSequence}
              style={{
                background: 'rgba(34, 197, 94, 0.15)',
                color: '#4ade80',
                border: '1px solid rgba(34, 197, 94, 0.4)',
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
              <RotateCcw size={14} /> Escanear de Nuevo
            </button>

            {onDone && (
              <button
                onClick={onDone}
                style={{
                  background: 'linear-gradient(135deg, #22c55e 0%, #15803d 100%)',
                  color: '#fff',
                  border: '2px solid #86efac',
                  borderRadius: 14,
                  padding: '10px 24px',
                  fontSize: 14,
                  fontWeight: 900,
                  cursor: 'pointer',
                  letterSpacing: 1,
                  boxShadow: '0 0 25px rgba(34, 197, 94, 0.7)'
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
