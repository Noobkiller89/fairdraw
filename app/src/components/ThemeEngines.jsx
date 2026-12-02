import React from 'react';
import { CinematicDrawEngine, CINEMATIC_THEMES } from './CinematicDrawEngine';
import './ThemeEngines.css';

// Master Export
export { CinematicDrawEngine, CINEMATIC_THEMES };

// Backward-compatible ParticleBackground
export const ParticleBackground = ({ theme = 'gold' }) => {
  return null; // Handled directly by CinematicDrawEngine Canvas
};

// 1. Matrix / Cyber Spin
export const MatrixSpin = ({ names, onDone, color, brandLogo, isAI, totalComments }) => {
  return (
    <CinematicDrawEngine
      names={names}
      onDone={onDone}
      theme="cyber"
      brandLogo={brandLogo}
      isAI={isAI}
      totalComments={totalComments}
    />
  );
};

// 2. Casino Slot Machine Spin
export const SlotMachineSpin = ({ names, onDone, color, brandLogo, isAI, totalComments }) => {
  return (
    <CinematicDrawEngine
      names={names}
      onDone={onDone}
      theme="casino"
      brandLogo={brandLogo}
      isAI={isAI}
      totalComments={totalComments}
    />
  );
};

// 3. Gold Pedestal Reveal
export const GoldSpin = ({ names, onDone, color, brandLogo, isAI, totalComments }) => {
  return (
    <CinematicDrawEngine
      names={names}
      onDone={onDone}
      theme="gold"
      brandLogo={brandLogo}
      isAI={isAI}
      totalComments={totalComments}
    />
  );
};

// 4. Glass Flip Spin
export const GlassSpin = ({ names, onDone, color, brandLogo, isAI, totalComments }) => {
  return (
    <CinematicDrawEngine
      names={names}
      onDone={onDone}
      theme="glass"
      brandLogo={brandLogo}
      isAI={isAI}
      totalComments={totalComments}
    />
  );
};

// 5. Sports Jumbotron Spin
export const SportsSpin = ({ names, onDone, color, brandLogo, isAI, totalComments }) => {
  return (
    <CinematicDrawEngine
      names={names}
      onDone={onDone}
      theme="sports"
      brandLogo={brandLogo}
      isAI={isAI}
      totalComments={totalComments}
    />
  );
};

// 6. Neon Club Spin
export const NeonSpin = ({ names, onDone, color, brandLogo, isAI, totalComments }) => {
  return (
    <CinematicDrawEngine
      names={names}
      onDone={onDone}
      theme="neon"
      brandLogo={brandLogo}
      isAI={isAI}
      totalComments={totalComments}
    />
  );
};
