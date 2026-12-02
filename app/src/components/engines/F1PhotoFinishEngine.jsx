import React, { useState, useEffect, useRef } from 'react';
import { Flag, Trophy, Zap, CheckCircle2, RotateCcw } from 'lucide-react';
import { playF1EngineRoar, playStadiumHorn, playStampLock, playPulse, playCasinoTick } from '../../audioFX';
import './F1PhotoFinishEngine.css';

export const F1PhotoFinishEngine = ({
  names = [],
  winner = null,
  onDone,
  onReplay,
  brandLogo,
  isAI = false,
  totalComments = 0
}) => {
  const [stage, setStage] = useState('grid_lights'); // 'grid_lights' -> 'racing_sprint' -> 'photo_finish'
  const [redLights, setRedLights] = useState(0);
  const [displayName, setDisplayName] = useState('@...');
  const canvasRef = useRef(null);

  const winnerHandle = (winner?.user || names[0] || 'erickl.rm89').replace('@', '');
  const winnerAvatar = winner?.avatar || `https://api.dicebear.com/7.x/avataaars/svg?seed=${winnerHandle}&backgroundColor=b6e3f4`;

  // 1. High-Speed Racing Speed Lines Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    const streaks = [];
    for (let i = 0; i < 70; i++) {
      streaks.push({
        x: Math.random() * canvas.width,
        y: Math.random() * canvas.height,
        len: 40 + Math.random() * 120,
        speed: 15 + Math.random() * 25,
        color: ['#ef4444', '#facc15', '#ffffff', '#dc2626'][i % 4]
      });
    }

    let animId;
    const renderStreaks = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      streaks.forEach(s => {
        s.x -= s.speed;
        if (s.x < -150) {
          s.x = canvas.width + 150;
          s.y = Math.random() * canvas.height;
        }

        ctx.strokeStyle = s.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(s.x + s.len, s.y);
        ctx.stroke();
      });

      animId = requestAnimationFrame(renderStreaks);
    };

    renderStreaks();
    return () => cancelAnimationFrame(animId);
  }, []);

  // 2. Sequence Controller: 5 Red Lights -> 350 km/h Sprint -> Photo Finish
  const startF1Sequence = () => {
    setStage('grid_lights');
    setRedLights(0);
    playPulse(60);

    // 5 Red Lights Sequence
    const l1 = setTimeout(() => { setRedLights(1); playCasinoTick(0.8); }, 300);
    const l2 = setTimeout(() => { setRedLights(2); playCasinoTick(1.0); }, 600);
    const l3 = setTimeout(() => { setRedLights(3); playCasinoTick(1.2); }, 900);
    const l4 = setTimeout(() => { setRedLights(4); playCasinoTick(1.4); }, 1200);
    const l5 = setTimeout(() => { setRedLights(5); playCasinoTick(1.6); }, 1500);

    // LIGHTS OUT & SPRINT (1.8s)
    let sprintInterval;
    const sprintTimer = setTimeout(() => {
      setRedLights(6); // 6 = GREEN
      setStage('racing_sprint');
      playF1EngineRoar();

      let step = 0;
      sprintInterval = setInterval(() => {
        step++;
        const current = names[step % names.length] || `driver_${step}`;
        setDisplayName(`@${current.replace('@', '')}`);
        if (step % 2 === 0) playCasinoTick(1.3 + (step % 3) * 0.15);
      }, 55);
    }, 1800);

    // Photo Finish Winner Lock (2.8s)
    const winTimer = setTimeout(() => {
      clearInterval(sprintInterval);
      setStage('photo_finish');
      setDisplayName(`@${winnerHandle}`);
      playStampLock();
      playStadiumHorn();
    }, 2800);

    return () => {
      clearTimeout(l1);
      clearTimeout(l2);
      clearTimeout(l3);
      clearTimeout(l4);
      clearTimeout(l5);
      clearTimeout(sprintTimer);
      clearTimeout(winTimer);
      clearInterval(sprintInterval);
    };
  };

  useEffect(() => {
    const cleanup = startF1Sequence();
    return () => cleanup?.();
  }, [names, winnerHandle]);

  return (
    <div className="f1-engine-root">
      {/* 350 km/h Speed Lines Canvas */}
      <canvas ref={canvasRef} className="f1-speed-canvas" />

      {/* Starting Lights 5-Row Rig */}
      <div className="f1-start-lights-row">
        {[1, 2, 3, 4, 5].map((idx) => {
          const isRed = redLights >= idx && redLights < 6;
          const isGreen = redLights === 6;
          return (
            <div
              key={idx}
              className={`f1-light-bulb ${isRed ? 'f1-light-red' : ''} ${isGreen ? 'f1-light-green' : ''}`}
            />
          );
        })}
      </div>

      {/* Grand Prix Telemetry Card */}
      <div className="f1-telemetry-card">
        {stage === 'photo_finish' ? (
          <div className="f1-winner-reveal">
            <img
              src={winnerAvatar}
              alt={winnerHandle}
              className="f1-winner-avatar"
            />
            <div style={{ fontSize: 36, fontWeight: 900, color: '#facc15', letterSpacing: 2, textShadow: '0 0 25px #eab308' }}>
              @{winnerHandle}
            </div>
            <div style={{ color: '#4ade80', fontSize: 13, fontWeight: 900, letterSpacing: 2, display: 'flex', alignItems: 'center', gap: 6 }}>
              <CheckCircle2 size={16} /> GANADOR OFICIAL CERTIFICADO
            </div>
          </div>
        ) : (
          <div className="f1-scramble-text">{displayName}</div>
        )}

        {/* Action Controls */}
        {stage === 'photo_finish' && (
          <div style={{ display: 'flex', gap: 12, justifyContent: 'center', marginTop: 26 }}>
            <button
              onClick={startF1Sequence}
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
              <RotateCcw size={14} /> Correr de Nuevo
            </button>

            {onDone && (
              <button
                onClick={onDone}
                style={{
                  background: 'linear-gradient(180deg, #ef4444 0%, #b91c1c 100%)',
                  color: '#fff',
                  border: '2px solid #fca5a5',
                  borderRadius: 14,
                  padding: '10px 24px',
                  fontSize: 14,
                  fontWeight: 900,
                  cursor: 'pointer',
                  letterSpacing: 1,
                  boxShadow: '0 0 25px rgba(239, 68, 68, 0.7)'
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
