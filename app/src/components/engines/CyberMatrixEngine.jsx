import React, { useState, useEffect, useRef } from 'react';
import { ShieldCheck, Cpu, Terminal, Zap, CheckCircle2, RotateCcw } from 'lucide-react';
import { playHighTechBeep, playMatrixGlitch, playStampLock, playLaserScan, playTensionRiser } from '../../audioFX';
import './CyberMatrixEngine.css';

export const CyberMatrixEngine = ({
  names = [],
  winner = null,
  onDone,
  onReplay,
  brandLogo,
  isAI = true,
  totalComments = 0
}) => {
  const [stage, setStage] = useState('scanning'); // 'scanning' -> 'decrypting' -> 'verified'
  const [displayText, setDisplayText] = useState('INIT_NEURAL_LINK...');
  const [telemetry, setTelemetry] = useState({
    entropy: '0.9984',
    packets: '14,850',
    botPurity: '100% PURGE OK',
    hash: '0x7F...A9C'
  });
  const canvasRef = useRef(null);

  const winnerHandle = (winner?.user || names[0] || 'erickl.rm89').replace('@', '');
  const winnerAvatar = winner?.avatar || `https://api.dicebear.com/7.x/avataaars/svg?seed=${winnerHandle}&backgroundColor=b6e3f4`;

  // 1. Dual-Layer 3D Depth Matrix Digital Rain Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    const chars = '0123456789ABCDEFｦｱｳｴｵｶｷｹｺｻｼｽｾｿﾀﾂﾃﾅﾆﾇﾈﾊﾋﾎﾏﾐﾑﾒﾓﾔﾕﾗﾘﾜ';
    const fontSize = 15;
    const columns = Math.floor(canvas.width / fontSize);
    const drops = new Array(columns).fill(1);
    const bgDrops = new Array(Math.floor(columns / 2)).fill(1);

    let animId;
    const drawMatrix = () => {
      ctx.fillStyle = 'rgba(2, 7, 4, 0.09)';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Background dim rain (slower for 3D depth)
      ctx.fillStyle = 'rgba(34, 197, 94, 0.2)';
      ctx.font = `${fontSize * 0.8}px monospace`;
      for (let i = 0; i < bgDrops.length; i++) {
        const text = chars.charAt(Math.floor(Math.random() * chars.length));
        ctx.fillText(text, i * fontSize * 2, bgDrops[i] * fontSize);
        if (bgDrops[i] * fontSize > canvas.height && Math.random() > 0.985) {
          bgDrops[i] = 0;
        }
        bgDrops[i] += 0.5;
      }

      // Foreground bright rain
      ctx.fillStyle = '#22c55e';
      ctx.font = `${fontSize}px monospace`;
      for (let i = 0; i < drops.length; i++) {
        const text = chars.charAt(Math.floor(Math.random() * chars.length));
        ctx.fillText(text, i * fontSize, drops[i] * fontSize);
        if (drops[i] * fontSize > canvas.height && Math.random() > 0.975) {
          drops[i] = 0;
        }
        drops[i]++;
      }

      animId = requestAnimationFrame(drawMatrix);
    };

    drawMatrix();
    return () => cancelAnimationFrame(animId);
  }, []);

  // 2. Sequence Controller
  const startDecryption = () => {
    setStage('scanning');
    let tick = 0;
    playLaserScan();
    playTensionRiser(2.0);

    const scanInterval = setInterval(() => {
      tick++;
      const randomCandidate = names[tick % names.length] || `NODE_${tick}`;
      setDisplayText(`[SCAN] @${randomCandidate.replace('@', '')}`);
      setTelemetry(prev => ({
        ...prev,
        entropy: (0.91 + Math.random() * 0.08).toFixed(4),
        packets: `${(tick * 380).toLocaleString()}`,
        hash: `0x${Math.floor(Math.random() * 0xffffff).toString(16).toUpperCase()}`
      }));

      if (tick % 3 === 0) playHighTechBeep(1200 + (tick % 5) * 160);
    }, 70);

    // Decrypt Phase (2.2s)
    const decryptTimer = setTimeout(() => {
      clearInterval(scanInterval);
      setStage('decrypting');
      playMatrixGlitch();

      const target = `@${winnerHandle}`;
      let revealed = '';
      let charIdx = 0;

      const decryptInterval = setInterval(() => {
        if (charIdx < target.length) {
          revealed += target[charIdx];
          const scrambledTail = Array(target.length - revealed.length)
            .fill(0)
            .map(() => '0123456789ABCDEF'[Math.floor(Math.random() * 16)])
            .join('');
          setDisplayText(`${revealed}${scrambledTail}`);
          charIdx++;
          playHighTechBeep(1700 + charIdx * 120);
        } else {
          clearInterval(decryptInterval);
          setDisplayText(`@${winnerHandle}`);
          setStage('verified');
          playStampLock();
          playMatrixGlitch();
        }
      }, 85);
    }, 2200);

    return () => {
      clearInterval(scanInterval);
      clearTimeout(decryptTimer);
    };
  };

  useEffect(() => {
    const cleanup = startDecryption();
    return () => cleanup?.();
  }, [names, winnerHandle]);

  return (
    <div className="cyber-engine-root">
      <canvas ref={canvasRef} className="cyber-matrix-canvas" />
      <div className="cyber-crt-overlay" />

      <div className="cyber-hud-frame">
        {/* Top Header */}
        <div className="cyber-hud-header">
          <div className="cyber-blink-tag">
            <div className="cyber-status-dot" />
            <span>QUANTUM AI CIPHER DECRYPTOR</span>
          </div>
          <span className="cyber-stamp">
            {stage === 'verified' ? 'ACCESS GRANTED 100%' : 'NEURAL AUDIT RUNNING'}
          </span>
        </div>

        {/* Biometric Chamber with Hologram Rings */}
        <div className="cyber-target-box">
          <div className="cyber-reticle-tl" />
          <div className="cyber-reticle-tr" />
          <div className="cyber-reticle-bl" />
          <div className="cyber-reticle-br" />
          <div className="cyber-ring-outer" />
          <div className="cyber-ring-inner" />
          {stage !== 'verified' && <div className="cyber-laser-bar" />}

          {stage === 'verified' ? (
            <div className="cyber-decrypted-box">
              <img
                src={winnerAvatar}
                alt={winnerHandle}
                className="cyber-avatar-ring"
              />
              <div style={{ fontSize: 28, fontWeight: 900, letterSpacing: 2, color: '#4ade80' }}>
                @{winnerHandle}
              </div>
              <div style={{ fontSize: 12, color: '#86efac', display: 'flex', alignItems: 'center', gap: 6 }}>
                <CheckCircle2 size={14} /> CERTIFICACIÓN CUÁNTICA APROBADA
              </div>
            </div>
          ) : (
            <div className="cyber-scramble-text">{displayText}</div>
          )}
        </div>

        {/* Audio Spectrum Visualizer */}
        <div className="cyber-spectrum-row">
          {[...Array(28)].map((_, i) => (
            <div
              key={i}
              className="cyber-spectrum-bar"
              style={{ animationDelay: `${(i % 7) * 0.06}s` }}
            />
          ))}
        </div>

        {/* Telemetry Grid */}
        <div className="cyber-telemetry-grid" style={{ marginTop: 12 }}>
          <div>ENTROPÍA CUÁNTICA: <strong style={{ color: '#fff' }}>{telemetry.entropy}</strong></div>
          <div>MUESTRAS AUDITADAS: <strong style={{ color: '#fff' }}>{totalComments > 0 ? totalComments.toLocaleString() : telemetry.packets}</strong></div>
          <div>BOT & SPAM PURGE: <strong style={{ color: '#4ade80' }}>{telemetry.botPurity}</strong></div>
          <div>LEDGER HASH: <strong style={{ color: '#fff' }}>{telemetry.hash}</strong></div>
        </div>

        {/* Action Controls */}
        {stage === 'verified' && (
          <div style={{ display: 'flex', gap: 12, justifyContent: 'center', marginTop: 20 }}>
            <button
              onClick={startDecryption}
              style={{
                background: 'rgba(34, 197, 94, 0.1)',
                color: '#86efac',
                border: '1px solid rgba(34, 197, 94, 0.3)',
                borderRadius: 12,
                padding: '12px 20px',
                fontSize: 13,
                fontWeight: 800,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                letterSpacing: 1
              }}
            >
              <RotateCcw size={15} /> RE-SCANEAR
            </button>

            {onDone && (
              <button
                onClick={onDone}
                style={{
                  background: 'rgba(34, 197, 94, 0.25)',
                  color: '#4ade80',
                  border: '2px solid #22c55e',
                  borderRadius: 12,
                  padding: '12px 28px',
                  fontSize: 14,
                  fontWeight: 900,
                  cursor: 'pointer',
                  letterSpacing: 2,
                  boxShadow: '0 0 30px rgba(34, 197, 94, 0.6)'
                }}
              >
                [ VER REGISTRO & AUDITORÍA ] →
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
