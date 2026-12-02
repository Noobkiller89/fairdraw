import { Composition, useCurrentFrame, useVideoConfig, interpolate, spring } from 'remotion';
import React from 'react';

const BRAND = { green: '#133A1B', gold: '#C5A059', danger: '#E53E3E', bg: '#0d2612' };

const FairDrawScene = ({ phrases = [], brand = 'FairDraw' }) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const progress = frame / durationInFrames;
  const phraseIndex = Math.min(Math.floor(progress * phrases.length), phrases.length - 1);
  const phrase = phrases[phraseIndex] || '';
  const opacity = interpolate(
    frame % Math.floor(durationInFrames / phrases.length),
    [0, 8, Math.floor(durationInFrames / phrases.length) - 8, Math.floor(durationInFrames / phrases.length)],
    [0, 1, 1, 0]
  );
  return (
    <div style={{ width: 1080, height: 1920, background: `radial-gradient(ellipse at 50% 0%, rgba(197,160,89,0.12), transparent 60%), ${BRAND.bg}`, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', fontFamily: 'sans-serif', overflow: 'hidden' }}>
      <div style={{ color: BRAND.gold, fontSize: 52, fontWeight: 900, letterSpacing: 8, textTransform: 'uppercase', marginBottom: 40, opacity: 0.9 }}>{brand}</div>
      <div style={{ width: 160, height: 3, background: BRAND.gold, borderRadius: 2, marginBottom: 60 }} />
      <div style={{ color: '#fff', fontSize: 68, fontWeight: 800, textAlign: 'center', maxWidth: 900, lineHeight: 1.2, opacity, padding: '0 60px', textShadow: '0 4px 24px rgba(0,0,0,0.6)' }}>{phrase}</div>
      <div style={{ color: BRAND.gold, fontSize: 28, fontWeight: 700, marginTop: 80, letterSpacing: 4, textTransform: 'uppercase', opacity: 0.85 }}>fairdrawapp.com</div>
    </div>
  );
};

export const RemotionRoot = () => (
  <Composition id="FairDrawComposition" component={FairDrawScene} durationInFrames={900} fps={30} width={1080} height={1920} defaultProps={{ phrases: ['FairDraw', 'Sorteos con IA'], brand: 'FairDraw' }} />
);