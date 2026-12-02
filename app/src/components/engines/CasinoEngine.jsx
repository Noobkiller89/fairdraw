import React, { useState, useEffect, useRef } from 'react';
import { Trophy, Crown, Sparkles, CheckCircle2, RotateCcw } from 'lucide-react';
import { playCasinoTick, playCasinoJackpot, playStampLock, playPulse, playMechanicalLever, playReelClunk, playTensionRiser } from '../../audioFX';
import './CasinoEngine.css';

export const CasinoEngine = ({
  names = [],
  winner = null,
  onDone,
  onReplay,
  brandLogo,
  isAI = false,
  totalComments = 0
}) => {
  const [stage, setStage] = useState('spin'); // 'spin' -> 'locking' -> 'jackpot'
  const [leverPulled, setLeverPulled] = useState(false);
  const [reel1Symbol, setReel1Symbol] = useState('💎');
  const [reel3Symbol, setReel3Symbol] = useState('👑');
  const [currentDisplay, setCurrentDisplay] = useState('@...');
  const [payoutCount, setPayoutCount] = useState(0);
  const canvasRef = useRef(null);
  const coinsRef = useRef([]);

  const winnerHandle = (winner?.user || names[0] || 'erickl.rm89').replace('@', '');
  const winnerAvatar = winner?.avatar || `https://api.dicebear.com/7.x/avataaars/svg?seed=${winnerHandle}&backgroundColor=b6e3f4`;

  // Trigger Lever & Spin Flow
  const triggerSpinSequence = () => {
    setStage('spin');
    setPayoutCount(0);
    setLeverPulled(false);

    playMechanicalLever();
    playTensionRiser(2.4);

    setTimeout(() => {
      setLeverPulled(true);
      playPulse(60);
    }, 150);

    const symbols = ['💎', '👑', '7️⃣', '🍒', '🔔', '⭐', '🍀'];
    let tickCount = 0;

    // Fast Spin Phase (0 - 2.0s)
    const spinInterval = setInterval(() => {
      tickCount++;
      setReel1Symbol(symbols[tickCount % symbols.length]);
      setReel3Symbol(symbols[(tickCount + 3) % symbols.length]);
      
      const randomName = names[tickCount % names.length] || `participante_${tickCount}`;
      setCurrentDisplay(`@${randomName.replace('@', '')}`);

      if (tickCount % 2 === 0) {
        playCasinoTick(1.2 + (tickCount % 4) * 0.1);
      }
    }, 65);

    // Deceleration & Staggered Reel Lock-in (2.0s - 2.8s)
    const lockTimer = setTimeout(() => {
      clearInterval(spinInterval);
      setStage('locking');
      setReel1Symbol('👑');
      playReelClunk(160);

      let step = 0;
      const slowInterval = setInterval(() => {
        step++;
        playCasinoTick(0.8 - step * 0.08);

        if (step === 3) {
          setReel3Symbol('👑');
          playReelClunk(140);
        }

        if (step > 6) {
          clearInterval(slowInterval);
          // Lock center reel on Winner!
          setCurrentDisplay(`@${winnerHandle}`);
          setStage('jackpot');
          playStampLock();
          playCasinoJackpot();

          // Payout Counter Increment
          let val = 0;
          const payoutInterval = setInterval(() => {
            val += 37;
            if (val >= 777) {
              setPayoutCount(777);
              clearInterval(payoutInterval);
            } else {
              setPayoutCount(val);
            }
          }, 35);
        } else {
          const slowCand = names[(step * 3) % names.length] || `user_${step}`;
          setCurrentDisplay(`@${slowCand.replace('@', '')}`);
        }
      }, 150);
    }, 2000);

    return () => {
      clearInterval(spinInterval);
      clearTimeout(lockTimer);
    };
  };

  useEffect(() => {
    const cleanup = triggerSpinSequence();
    return () => cleanup?.();
  }, [names, winnerHandle]);

  // 2. Physics Canvas: 3D Embossed Gold Coins & Streamers
  useEffect(() => {
    if (stage !== 'jackpot') return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    const coins = [];
    for (let i = 0; i < 140; i++) {
      coins.push({
        x: Math.random() * canvas.width,
        y: -40 - Math.random() * 500,
        vx: (Math.random() - 0.5) * 8,
        vy: 5 + Math.random() * 9,
        radius: 14 + Math.random() * 14,
        rot: Math.random() * Math.PI,
        vRot: (Math.random() - 0.5) * 0.25,
        color: ['#fbbf24', '#f59e0b', '#ffd700', '#fef08a', '#dc2626'][i % 5],
        symbol: ['$', '★', '7', '💎'][i % 4]
      });
    }
    coinsRef.current = coins;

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
        ctx.scale(1, Math.abs(Math.sin(c.rot * 2)));

        ctx.beginPath();
        ctx.arc(0, 0, c.radius, 0, Math.PI * 2);
        ctx.fillStyle = c.color;
        ctx.shadowColor = '#fbbf24';
        ctx.shadowBlur = 12;
        ctx.fill();

        ctx.strokeStyle = '#78350f';
        ctx.lineWidth = 2.5;
        ctx.stroke();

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

  return (
    <div className="casino-engine-root">
      {/* Vegas Light Beams */}
      <div className="casino-spotlights">
        <div className="casino-beam casino-beam-1" />
        <div className="casino-beam casino-beam-2" />
      </div>

      {/* Gold Coin Shower Canvas */}
      {stage === 'jackpot' && <canvas ref={canvasRef} className="casino-coins-canvas" />}

      {/* 3D Cabinet */}
      <div className="casino-cabinet">
        {/* Top Sirens */}
        {stage === 'jackpot' && (
          <div className="casino-siren-rig">
            <div className="casino-siren" />
            <div className="casino-siren" />
          </div>
        )}

        {/* Marquee Header */}
        <div className="casino-header">
          <div className="casino-title-badge">
            <span className="casino-title-text">
              {stage === 'jackpot' ? '🎉 JACKPOT 777 WINNER 🎉' : '🎰 VEGAS ROYALE SLOTS 🎰'}
            </span>
          </div>
          <div className="casino-lights-row">
            {[...Array(16)].map((_, i) => (
              <div key={i} className="casino-bulb" />
            ))}
          </div>
        </div>

        {/* 3-Reel Window */}
        <div className="casino-reels-window">
          <div className="casino-reel-glass" />
          <div className="casino-payline" />

          {/* Left Reel */}
          <div className="casino-reel">
            <div className="casino-symbol-drum">
              <span>{reel1Symbol}</span>
            </div>
          </div>

          {/* Center Reel (Candidates / Winner) */}
          <div className="casino-reel casino-reel-center">
            {stage === 'jackpot' ? (
              <div className="casino-winner-box">
                <img
                  src={winnerAvatar}
                  alt={winnerHandle}
                  className="casino-winner-avatar"
                />
                <div style={{ color: '#fbbf24', fontWeight: 900, fontSize: 24, textShadow: '0 0 15px #fbbf24' }}>
                  @{winnerHandle}
                </div>
              </div>
            ) : (
              <div className="casino-candidate-text">{currentDisplay}</div>
            )}
          </div>

          {/* Right Reel */}
          <div className="casino-reel">
            <div className="casino-symbol-drum">
              <span>{reel3Symbol}</span>
            </div>
          </div>
        </div>

        {/* Mechanical Pull Lever */}
        <div className="casino-lever-wrapper" onClick={triggerSpinSequence} title="¡Tira de la palanca!">
          <div className="casino-lever-base" />
          <div className={`casino-lever-stick ${leverPulled ? 'casino-lever-pulled' : ''}`} />
          <div className="casino-lever-ball" />
        </div>

        {/* Digital Payout Meter */}
        <div className="casino-payout-meter">
          <span>TICKETS: {totalComments > 0 ? totalComments.toLocaleString() : '14,850'}</span>
          <span>PREMIO: {stage === 'jackpot' ? `${payoutCount} 💎 DIAMANTES` : 'GIRANDO...'}</span>
          <span>{isAI ? '✦ IA AUDITADA' : '✦ 100% AZAR'}</span>
        </div>

        {/* Action Buttons */}
        {stage === 'jackpot' && (
          <div style={{ display: 'flex', gap: 12, justifyContent: 'center', marginTop: 20 }}>
            <button
              onClick={triggerSpinSequence}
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
              <RotateCcw size={16} /> Repetir Tiro
            </button>

            {onDone && (
              <button
                onClick={onDone}
                style={{
                  background: 'linear-gradient(180deg, #22c55e 0%, #15803d 100%)',
                  color: '#fff',
                  border: '2px solid #86efac',
                  borderRadius: 14,
                  padding: '12px 28px',
                  fontSize: 15,
                  fontWeight: 900,
                  cursor: 'pointer',
                  boxShadow: '0 0 25px rgba(34, 197, 94, 0.7)',
                  letterSpacing: 1
                }}
              >
                🏆 VER CERTIFICADO OFICIAL →
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
