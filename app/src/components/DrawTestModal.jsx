import React, { useState } from 'react';
import { Sparkles, Trophy, Play, X, Zap, Cpu, Flame, ShieldCheck, Crown } from 'lucide-react';
import { CINEMATIC_THEMES } from './CinematicDrawEngine';

export const DrawTestModal = ({ isOpen, onClose, onLaunchDemo }) => {
  const [selectedTheme, setSelectedTheme] = useState('fut');
  const [customWinner, setCustomWinner] = useState('@erickl.rm89');
  const [isAI, setIsAI] = useState(true);
  const [commentCount, setCommentCount] = useState(14850);

  if (!isOpen) return null;

  const mockCandidates = [
    '@sofia_travels', '@david.fit', '@carlos_89', '@mariia_g',
    '@alex_gamer', '@laura_bakes', '@juan_perez', '@jess_design',
    '@esteban_q', '@ana_valle', customWinner || '@erickl.rm89'
  ];

  const handleStart = () => {
    onLaunchDemo({
      theme: selectedTheme,
      isAI,
      winner: customWinner || '@erickl.rm89',
      candidates: mockCandidates,
      totalComments: commentCount,
      aiPrompt: isAI ? 'El comentario más creativo y entusiasta del sorteo' : ''
    });
    onClose();
  };

  const themeKeys = Object.keys(CINEMATIC_THEMES);

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 99999,
        background: 'rgba(0, 0, 0, 0.85)',
        backdropFilter: 'blur(20px)',
        WebkitBackdropFilter: 'blur(20px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
        animation: 'fadeIn 0.25s ease-out',
      }}
    >
      <div
        style={{
          background: '#0c0e14',
          border: '1px solid rgba(251, 191, 36, 0.3)',
          borderRadius: 24,
          maxWidth: 580,
          width: '100%',
          padding: '28px 24px',
          boxShadow: '0 25px 80px rgba(0, 0, 0, 0.9), 0 0 40px rgba(251, 191, 36, 0.15)',
          position: 'relative',
          color: '#ffffff',
          fontFamily: 'Inter, system-ui, sans-serif',
        }}
      >
        {/* Close Button */}
        <button
          onClick={onClose}
          style={{
            position: 'absolute',
            top: 20,
            right: 20,
            background: 'rgba(255,255,255,0.08)',
            border: 'none',
            borderRadius: '50%',
            width: 36,
            height: 36,
            color: '#fff',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <X size={18} />
        </button>

        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
          <Crown size={28} color="#fbbf24" />
          <h2 style={{ fontSize: 22, fontWeight: 900, margin: 0, letterSpacing: '-0.02em' }}>
            Laboratorio de Animaciones de Sorteo
          </h2>
        </div>
        <p style={{ fontSize: 13, color: '#94a3b8', margin: '0 0 20px 0' }}>
          Prueba el nuevo motor cinematográfico 3D de 3 fases en tiempo real con cualquier tema.
        </p>

        {/* 1. Theme Selector */}
        <div style={{ marginBottom: 18 }}>
          <label style={{ display: 'block', fontSize: 12, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.08em', color: '#fbbf24', marginBottom: 10 }}>
            Elige la Temática Visual:
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 10 }}>
            {themeKeys.map(k => {
              const th = CINEMATIC_THEMES[k];
              const isSelected = selectedTheme === k;
              return (
                <button
                  key={k}
                  onClick={() => setSelectedTheme(k)}
                  style={{
                    padding: '12px 14px',
                    borderRadius: 14,
                    border: isSelected ? `2px solid ${th.accent}` : '1px solid rgba(255,255,255,0.1)',
                    background: isSelected ? `${th.accent}15` : 'rgba(255,255,255,0.04)',
                    color: '#fff',
                    textAlign: 'left',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                    transition: 'all 0.2s ease',
                    boxShadow: isSelected ? `0 0 20px ${th.accentGlow}` : 'none',
                  }}
                >
                  <span style={{ fontSize: 13, fontWeight: 800, color: isSelected ? th.accent : '#fff' }}>
                    {th.name}
                  </span>
                  <span style={{ fontSize: 11, opacity: 0.6 }}>{th.badge}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Winner Handle & Comments */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 18 }}>
          <div>
            <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: '#94a3b8', marginBottom: 6 }}>
              Usuario Ganador (Simulado):
            </label>
            <input
              type="text"
              value={customWinner}
              onChange={(e) => setCustomWinner(e.target.value)}
              placeholder="@usuario_ganador"
              style={{
                width: '100%',
                padding: '10px 14px',
                borderRadius: 12,
                background: 'rgba(255,255,255,0.06)',
                border: '1px solid rgba(255,255,255,0.15)',
                color: '#fff',
                fontSize: 14,
                fontWeight: 700,
                outline: 'none',
                boxSizing: 'border-box',
              }}
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: '#94a3b8', marginBottom: 6 }}>
              Total Comentarios (Fase 1):
            </label>
            <input
              type="number"
              value={commentCount}
              onChange={(e) => setCommentCount(Number(e.target.value) || 1000)}
              style={{
                width: '100%',
                padding: '10px 14px',
                borderRadius: 12,
                background: 'rgba(255,255,255,0.06)',
                border: '1px solid rgba(255,255,255,0.15)',
                color: '#fff',
                fontSize: 14,
                fontWeight: 700,
                outline: 'none',
                boxSizing: 'border-box',
              }}
            />
          </div>
        </div>

        {/* 3. Mode Toggle */}
        <div style={{ display: 'flex', gap: 10, marginBottom: 24 }}>
          <button
            onClick={() => setIsAI(true)}
            style={{
              flex: 1,
              padding: '10px',
              borderRadius: 12,
              border: isAI ? '2px solid #22c55e' : '1px solid rgba(255,255,255,0.1)',
              background: isAI ? 'rgba(34,197,94,0.15)' : 'rgba(255,255,255,0.04)',
              color: isAI ? '#4ade80' : '#94a3b8',
              fontWeight: 800,
              fontSize: 12,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
            }}
          >
            <Cpu size={15} /> Sorteo con IA
          </button>
          <button
            onClick={() => setIsAI(false)}
            style={{
              flex: 1,
              padding: '10px',
              borderRadius: 12,
              border: !isAI ? '2px solid #38bdf8' : '1px solid rgba(255,255,255,0.1)',
              background: !isAI ? 'rgba(56,189,248,0.15)' : 'rgba(255,255,255,0.04)',
              color: !isAI ? '#38bdf8' : '#94a3b8',
              fontWeight: 800,
              fontSize: 12,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
            }}
          >
            <ShieldCheck size={15} /> Sorteo Tradicional
          </button>
        </div>

        {/* 4. Launch CTA Button */}
        <button
          onClick={handleStart}
          style={{
            width: '100%',
            padding: '16px 24px',
            borderRadius: 16,
            border: 'none',
            background: 'linear-gradient(135deg, #fbbf24 0%, #d97706 100%)',
            color: '#000',
            fontSize: 15,
            fontWeight: 900,
            letterSpacing: '0.04em',
            textTransform: 'uppercase',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 10,
            boxShadow: '0 10px 30px rgba(251, 191, 36, 0.4)',
            transition: 'transform 0.15s ease, box-shadow 0.15s ease',
          }}
          onMouseDown={(e) => (e.currentTarget.style.transform = 'scale(0.98)')}
          onMouseUp={(e) => (e.currentTarget.style.transform = 'scale(1)')}
        >
          <Play size={20} fill="#000" />
          ▶ Iniciar Animación de Sorteo en Vivo
        </button>
      </div>
    </div>
  );
};

export default DrawTestModal;
