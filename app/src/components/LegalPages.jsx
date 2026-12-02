import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { useTranslation } from '../i18n.jsx';
import LanguageSelectorDropdown from './LanguageSelectorDropdown.jsx';

const LegalContainer = ({ title, children, onClose }) => {
  const { t, lang, setLang } = useTranslation();
  const isArabic = lang === 'ar';
  
  return (
  <div style={{ minHeight: '100vh', background: '#020617', color: '#fff', fontFamily: 'Inter, sans-serif', direction: isArabic ? 'rtl' : 'ltr' }}>
    <div style={{ maxWidth: 800, margin: '0 auto', padding: '40px 24px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 32, flexWrap: 'wrap', gap: 16 }}>
        <button 
          onClick={onClose}
          style={{ background: 'none', border: 'none', color: '#4ade80', display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 14, fontWeight: 700, padding: 0 }}
        >
          <ArrowLeft size={16} style={{ transform: isArabic ? 'rotate(180deg)' : 'none' }} /> {t('nav.back') || 'Volver'}
        </button>
        
        <LanguageSelectorDropdown currentLang={lang} onChange={setLang} />
      </div>
      
      <h1 style={{ fontSize: 32, fontWeight: 900, marginBottom: 40, letterSpacing: '-0.02em', textAlign: 'start' }}>{title}</h1>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 24, fontSize: 15, lineHeight: 1.6, color: 'rgba(255,255,255,0.8)', textAlign: 'start' }}>
        {children}
      </div>
    </div>
  </div>
  );
};


export const PrivacyPolicy = ({ onClose }) => {
  const { t } = useTranslation();
  return (
    <LegalContainer title={t('legal.privacy.title')} onClose={onClose}>
      <section>
        <h2 style={{ fontSize: 20, fontWeight: 800, color: '#fff', marginBottom: 12 }}>{t('legal.privacy.s1')}</h2>
        <p>{t('legal.privacy.s1_p')}</p>
      </section>
      
      <section>
        <h2 style={{ fontSize: 20, fontWeight: 800, color: '#fff', marginBottom: 12 }}>{t('legal.privacy.s2')}</h2>
        <p>{t('legal.privacy.p1')}</p>
      </section>

      <section>
        <h2 style={{ fontSize: 20, fontWeight: 800, color: '#fff', marginBottom: 12 }}>{t('legal.privacy.s3')}</h2>
        <p>{t('legal.privacy.p2')}</p>
      </section>

      <section>
        <h2 style={{ fontSize: 20, fontWeight: 800, color: '#fff', marginBottom: 12 }}>{t('legal.privacy.s4')}</h2>
        <p>{t('legal.privacy.p3')}</p>
      </section>
    </LegalContainer>
  );
};

export const TermsOfService = ({ onClose }) => {
  const { t } = useTranslation();
  return (
    <LegalContainer title={t('legal.terms.title')} onClose={onClose}>
      <section>
        <h2 style={{ fontSize: 20, fontWeight: 800, color: '#fff', marginBottom: 12 }}>{t('legal.terms.s1')}</h2>
        <p>{t('legal.terms.p1')}</p>
      </section>

      <section>
        <h2 style={{ fontSize: 20, fontWeight: 800, color: '#fff', marginBottom: 12 }}>{t('legal.terms.s2')}</h2>
        <p>{t('legal.terms.p2')}</p>
      </section>

      <section>
        <h2 style={{ fontSize: 20, fontWeight: 800, color: '#fff', marginBottom: 12 }}>{t('legal.terms.s3')}</h2>
        <p>{t('legal.terms.s3_p')}</p>
      </section>

      <section>
        <h2 style={{ fontSize: 20, fontWeight: 800, color: '#fff', marginBottom: 12 }}>{t('legal.terms.s4')}</h2>
        <p>{t('legal.terms.s4_p')}</p>
      </section>
    </LegalContainer>
  );
};
