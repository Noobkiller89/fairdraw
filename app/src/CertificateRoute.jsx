import React, { useEffect, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from './firebase';
import { Loader2 } from 'lucide-react';
import WinnerCard from './components/WinnerCard';
import { useTranslation } from './i18n.jsx';

export const CertificateRoute = ({ runId }) => {
  const { t } = useTranslation();
  const [sorteo, setSorteo] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    // [FS-1] Leer de public_certs (solo datos públicos seguros) en lugar de sorteos
    const docRef = doc(db, 'public_certs', runId);
    getDoc(docRef)
      .then(docSnap => {
        if (!docSnap.exists()) setError(t('cert.error_not_found') || 'Certificado no encontrado o ID inválido.');
        else setSorteo(docSnap.data());
      })
      .catch(e => setError(e.message));
  }, [runId]);

  if (error) {
    return (
      <div style={{ minHeight: '100vh', background: '#09090b', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <p style={{ color: '#f87171' }}>{error}</p>
      </div>
    );
  }

  if (!sorteo) {
    return (
      <div style={{ minHeight: '100vh', background: '#09090b', display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 16 }}>
        <Loader2 size={32} color="#a78bfa" className="spin" />
        <p style={{ color: 'rgba(255,255,255,0.4)', fontSize: 13, textTransform: 'uppercase', letterSpacing: '0.1em' }}>{t('cert.checking_blockchain') || 'Verificando en Blockchain...'}</p>
      </div>
    );
  }

  const winnerName = sorteo.winnerUsername || sorteo.winners?.[0]?.user || t('winner.unknown') || 'Desconocido';
  const displayWinners = (sorteo.winners && sorteo.winners.length > 0)
    ? sorteo.winners
    : [{ user: winnerName, avatar: `https://api.dicebear.com/7.x/avataaars/svg?seed=${winnerName}&backgroundColor=b6e3f4` }];

  return (
    <div style={{
      minHeight: '100vh',
      background: '#000',
      padding: '24px 12px 40px 12px',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      width: '100%',
      boxSizing: 'border-box',
      overflowX: 'hidden',
    }}>
      <WinnerCard
        winners={displayWinners}
        isAI={sorteo.isAI}
        aiPrompt={sorteo.prompt}
        runId={runId}
        postUrl={null}
        creatorName={null}
        theme={sorteo.theme}
        brandLogo={sorteo.brandLogo}
        sponsors={sorteo.sponsors}
        isPublic={sorteo.isPublic !== undefined ? sorteo.isPublic : true}
        platform={sorteo.platform}
        completedAt={sorteo.completedAt || null}
        raffleName={sorteo.raffleName || sorteo.name}
        totalComments={sorteo.totalComments || 0}
      />

      {/* Share button — full width on mobile */}
      <div style={{ marginTop: 28, width: '100%', maxWidth: 480, padding: '0 4px', boxSizing: 'border-box' }}>
        <button
          onClick={() => {
            if (navigator.share) {
              navigator.share({ title: t('cert.share_title') || 'Ganador FairDraw', text: t('cert.share_text') || '¡Tenemos ganador en FairDraw!', url: window.location.href }).catch(() => {});
            } else {
              navigator.clipboard.writeText(window.location.href);
              alert(t('win.copied') || '¡Link copiado!');
            }
          }}
          style={{
            width: '100%',
            background: 'rgba(255,255,255,0.1)',
            backdropFilter: 'blur(10px)',
            border: '1px solid rgba(255,255,255,0.3)',
            borderRadius: 14,
            padding: '16px',
            color: '#fff',
            cursor: 'pointer',
            fontWeight: 700,
            fontSize: 15,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
          }}
        >
          {t('win.share') || '🔗 Compartir Resultado'}
        </button>
      </div>
    </div>
  );
};

export default CertificateRoute;
