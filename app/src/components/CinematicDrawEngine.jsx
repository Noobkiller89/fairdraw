import React, { useState } from 'react';
import { Volume2, VolumeX, RotateCcw, Award, Sparkles, X } from 'lucide-react';
import { setAudioMuted, getAudioMuted, playHighTechBeep } from '../audioFX';

// The 6 Brand-New AAA Engines
import { FUTHolographicEngine } from './engines/FUTHolographicEngine';
import { CosmicPortalEngine } from './engines/CosmicPortalEngine';
import { SpaceXDropEngine } from './engines/SpaceXDropEngine';
import { OrbitalBreachEngine } from './engines/OrbitalBreachEngine';
import { VegasVaultEngine } from './engines/VegasVaultEngine';
import { F1PhotoFinishEngine } from './engines/F1PhotoFinishEngine';

// Backup Legacy Engines
import { CasinoEngine } from './engines/CasinoEngine';
import { CyberMatrixEngine } from './engines/CyberMatrixEngine';
import { GoldLuxuryEngine } from './engines/GoldLuxuryEngine';
import { NeonSynthwaveEngine } from './engines/NeonSynthwaveEngine';
import { SportsArenaEngine } from './engines/SportsArenaEngine';
import { GlassAuroraEngine } from './engines/GlassAuroraEngine';

// Primary 6 AAA Cinematic Themes for Director HUD & Pickers
export const CINEMATIC_THEMES = {
  fut: {
    name: 'FUT Holographic Walkout',
    shortName: '🎴 FUT Walkout',
    badge: '🎴 Carta 3D Foil & Estadio',
    accent: '#fbbf24',
    accentGlow: 'rgba(251, 191, 36, 0.45)',
  },
  cosmic: {
    name: 'Doctor Strange Cosmic Portal',
    shortName: '🌌 Portal Cósmico',
    badge: '🌌 Chispas Místicas & Supernova',
    accent: '#f97316',
    accentGlow: 'rgba(249, 115, 22, 0.45)',
  },
  spacex: {
    name: 'SpaceX Atmospheric Re-entry',
    shortName: '🚀 SpaceX Drop',
    badge: '🚀 Cápsula al Rojo Vivo & Impacto',
    accent: '#ef4444',
    accentGlow: 'rgba(239, 68, 68, 0.45)',
  },
  orbital: {
    name: 'Cyberpunk Orbital Sat-Lock',
    shortName: '🛰️ Sat-Lock 2077',
    badge: '🛰️ Zoom Satelital & Malla Facial',
    accent: '#22c55e',
    accentGlow: 'rgba(34, 197, 94, 0.45)',
  },
  vault: {
    name: 'Vegas High Roller Bank Vault',
    shortName: '🏦 Bóveda Oro',
    badge: '🏦 Bóveda 3D & Cascada de Oro',
    accent: '#ffd700',
    accentGlow: 'rgba(255, 215, 0, 0.45)',
  },
  f1: {
    name: 'Formula 1 Photo Finish',
    shortName: '🏎️ F1 Gran Premio',
    badge: '🏎️ Semáforo F1 & Chispas a 350km/h',
    accent: '#facc15',
    accentGlow: 'rgba(250, 204, 21, 0.45)',
  },
};

/**
 * Master Dispatcher for 6 Bespoke AAA Visual Animation Engines with Universal Director HUD
 */
export const CinematicDrawEngine = ({
  names = [],
  winner = null,
  onDone = () => {},
  theme = 'fut',
  brandLogo = null,
  isAI = false,
  aiPrompt = '',
  totalComments = 0,
}) => {
  const [activeTheme, setActiveTheme] = useState(theme || 'fut');
  const [replayKey, setReplayKey] = useState(0);
  const [isMuted, setIsMuted] = useState(getAudioMuted());

  const handleReplay = () => {
    playHighTechBeep(1400);
    setReplayKey(prev => prev + 1);
  };

  const handleSelectTheme = (newTheme) => {
    playHighTechBeep(1750);
    setActiveTheme(newTheme);
    setReplayKey(prev => prev + 1);
  };

  const handleToggleAudio = () => {
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    setAudioMuted(nextMuted);
    if (!nextMuted) playHighTechBeep(1600);
  };

  const normalizedTheme = String(activeTheme || 'fut').toLowerCase();

  const renderCurrentEngine = () => {
    switch (normalizedTheme) {
      // 1. FUT 3D Holographic Foil Walkout
      case 'fut':
      case 'fifa':
      case 'card':
        return (
          <FUTHolographicEngine
            key={`fut-${replayKey}`}
            names={names}
            winner={winner}
            onDone={onDone}
            onReplay={handleReplay}
            brandLogo={brandLogo}
            isAI={isAI}
            totalComments={totalComments}
          />
        );

      // 2. Cosmic Singularity Doctor Strange Portal
      case 'cosmic':
      case 'portal':
      case 'marvel':
        return (
          <CosmicPortalEngine
            key={`cosmic-${replayKey}`}
            names={names}
            winner={winner}
            onDone={onDone}
            onReplay={handleReplay}
            brandLogo={brandLogo}
            isAI={isAI}
            totalComments={totalComments}
          />
        );

      // 3. SpaceX Atmospheric Re-entry Drop
      case 'spacex':
      case 'drop':
      case 'meteor':
        return (
          <SpaceXDropEngine
            key={`spacex-${replayKey}`}
            names={names}
            winner={winner}
            onDone={onDone}
            onReplay={handleReplay}
            brandLogo={brandLogo}
            isAI={isAI}
            totalComments={totalComments}
          />
        );

      // 4. Cyberpunk Orbital Sat-Lock & Neural Breach
      case 'orbital':
      case 'satlock':
      case 'cyberpunk':
      case 'cyber':
      case 'matrix':
        return (
          <OrbitalBreachEngine
            key={`orbital-${replayKey}`}
            names={names}
            winner={winner}
            onDone={onDone}
            onReplay={handleReplay}
            brandLogo={brandLogo}
            isAI={isAI}
            totalComments={totalComments}
          />
        );

      // 5. Vegas High Roller Bank Vault
      case 'vault':
      case 'bank':
      case 'heist':
      case 'casino':
        return (
          <VegasVaultEngine
            key={`vault-${replayKey}`}
            names={names}
            winner={winner}
            onDone={onDone}
            onReplay={handleReplay}
            brandLogo={brandLogo}
            isAI={isAI}
            totalComments={totalComments}
          />
        );

      // 6. Formula 1 Photo Finish Grand Prix
      case 'f1':
      case 'race':
      case 'grandprix':
      case 'sports':
      case 'arena':
        return (
          <F1PhotoFinishEngine
            key={`f1-${replayKey}`}
            names={names}
            winner={winner}
            onDone={onDone}
            onReplay={handleReplay}
            brandLogo={brandLogo}
            isAI={isAI}
            totalComments={totalComments}
          />
        );

      // Fallback Aliases to Legacy Engines if specifically requested
      case 'neon':
      case 'synthwave':
        return (
          <NeonSynthwaveEngine
            key={`neon-${replayKey}`}
            names={names}
            winner={winner}
            onDone={onDone}
            onReplay={handleReplay}
            brandLogo={brandLogo}
            isAI={isAI}
            totalComments={totalComments}
          />
        );

      case 'glass':
      case 'aurora':
        return (
          <GlassAuroraEngine
            key={`glass-${replayKey}`}
            names={names}
            winner={winner}
            onDone={onDone}
            onReplay={handleReplay}
            brandLogo={brandLogo}
            isAI={isAI}
            totalComments={totalComments}
          />
        );

      case 'gold':
      default:
        return (
          <FUTHolographicEngine
            key={`fut-def-${replayKey}`}
            names={names}
            winner={winner}
            onDone={onDone}
            onReplay={handleReplay}
            brandLogo={brandLogo}
            isAI={isAI}
            totalComments={totalComments}
          />
        );
    }
  };

  return (
    <div style={{ position: 'relative', width: '100vw', height: '100vh', overflow: 'hidden' }}>
      {/* 🎬 Floating Universal Director HUD (Top Pill) */}
      <div
        style={{
          position: 'fixed',
          top: 14,
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 100000,
          background: 'rgba(10, 14, 23, 0.78)',
          backdropFilter: 'blur(28px)',
          WebkitBackdropFilter: 'blur(28px)',
          border: '1px solid rgba(255, 255, 255, 0.16)',
          borderRadius: 999,
          padding: '6px 10px',
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          boxShadow: '0 20px 50px rgba(0,0,0,0.85), inset 0 1px 1px rgba(255,255,255,0.2)',
          maxWidth: '96vw',
          overflowX: 'auto',
        }}
      >
        {/* 6 AAA Theme Selector Pills */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          {Object.entries(CINEMATIC_THEMES).map(([key, meta]) => {
            const isSelected = normalizedTheme === key || (key === 'fut' && normalizedTheme === 'gold') || (key === 'orbital' && normalizedTheme === 'cyber') || (key === 'vault' && normalizedTheme === 'casino') || (key === 'f1' && normalizedTheme === 'sports');
            return (
              <button
                key={key}
                onClick={() => handleSelectTheme(key)}
                style={{
                  padding: '7px 12px',
                  borderRadius: 999,
                  border: isSelected ? `1.5px solid ${meta.accent}` : '1px solid rgba(255,255,255,0.08)',
                  background: isSelected ? `${meta.accent}25` : 'rgba(255,255,255,0.04)',
                  color: isSelected ? meta.accent : '#94a3b8',
                  fontSize: 12,
                  fontWeight: 800,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5,
                  boxShadow: isSelected ? `0 0 15px ${meta.accentGlow}` : 'none',
                  transition: 'all 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
                }}
              >
                {meta.shortName}
              </button>
            );
          })}
        </div>

        {/* Vertical Divider */}
        <div style={{ width: 1, height: 22, background: 'rgba(255,255,255,0.15)', margin: '0 4px' }} />

        {/* 🔄 Quick Replay Button */}
        <button
          onClick={handleReplay}
          title="Repetir animación de sorteo"
          style={{
            padding: '7px 12px',
            borderRadius: 999,
            background: 'rgba(255,255,255,0.08)',
            border: '1px solid rgba(255,255,255,0.18)',
            color: '#fff',
            fontSize: 12,
            fontWeight: 800,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: 5,
            whiteSpace: 'nowrap',
          }}
        >
          <RotateCcw size={13} /> Girar
        </button>

        {/* 🔊 Audio Toggle Button */}
        <button
          onClick={handleToggleAudio}
          title={isMuted ? 'Activar sonido' : 'Silenciar sonido'}
          style={{
            width: 32,
            height: 32,
            borderRadius: '50%',
            background: isMuted ? 'rgba(239, 68, 68, 0.2)' : 'rgba(34, 197, 94, 0.2)',
            border: isMuted ? '1px solid rgba(239, 68, 68, 0.4)' : '1px solid rgba(34, 197, 94, 0.4)',
            color: isMuted ? '#f87171' : '#4ade80',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {isMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}
        </button>

        {/* ✕ Close / Done Button */}
        {onDone && (
          <button
            onClick={onDone}
            title="Finalizar o ver certificado"
            style={{
              width: 32,
              height: 32,
              borderRadius: '50%',
              background: 'rgba(255, 255, 255, 0.1)',
              border: '1px solid rgba(255, 255, 255, 0.2)',
              color: '#fff',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <X size={16} />
          </button>
        )}
      </div>

      {/* Render Active Engine */}
      {renderCurrentEngine()}
    </div>
  );
};


