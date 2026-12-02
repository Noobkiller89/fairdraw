import React, { useState } from 'react';
import { ShieldCheck, ExternalLink, Loader2 } from 'lucide-react';
import { useTranslation } from '../i18n.jsx';

export default function TermsModal({ onAccept, isLoading }) {
  const { t } = useTranslation();
  const [birthDate, setBirthDate] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [acceptedPrivacy, setAcceptedPrivacy] = useState(false);
  const [dataConsent, setDataConsent] = useState(false);

  const calculateAge = (dateStr) => {
    if (!dateStr) return 0;
    const today = new Date();
    const birthDateObj = new Date(dateStr);
    let age = today.getFullYear() - birthDateObj.getFullYear();
    const m = today.getMonth() - birthDateObj.getMonth();
    if (m < 0 || (m === 0 && today.getDate() < birthDateObj.getDate())) {
      age--;
    }
    return age;
  };

  const age = calculateAge(birthDate);
  const isEligible = birthDate && age >= 13;

  const handleSubmit = (e) => {
    e.preventDefault();
    if (acceptedTerms && acceptedPrivacy && dataConsent && isEligible) {
      onAccept({
        birthDate,
        termsVersion: '2.4',
        privacyVersion: '1.2',
        dataConsent: true
      });
    }
  };

  return (
    <div style={{
      position: 'fixed',
      inset: 0,
      background: 'rgba(3, 7, 18, 0.9)',
      backdropFilter: 'blur(20px)',
      zIndex: 9999,
      display: 'flex',
      justifyContent: 'center',
      alignItems: 'center',
      padding: '20px 16px',
      overflowY: 'auto',
      fontFamily: 'Inter, system-ui, sans-serif'
    }}>
      <div className="reveal-anim" style={{
        background: 'linear-gradient(145deg, rgba(17, 24, 39, 0.95), rgba(31, 41, 55, 0.95))',
        border: '1px solid rgba(255, 255, 255, 0.08)',
        boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.7), 0 0 50px rgba(34, 197, 94, 0.08)',
        borderRadius: '32px',
        padding: '36px 28px',
        width: '100%',
        maxWidth: '480px',
        textAlign: 'center',
        position: 'relative',
        boxSizing: 'border-box'
      }}>
        {/* Decorative Top Glow */}
        <div style={{
          position: 'absolute',
          top: '-15%',
          left: '50%',
          transform: 'translateX(-50%)',
          width: '70%',
          height: '140px',
          background: 'radial-gradient(ellipse at center, rgba(34, 197, 94, 0.12) 0%, rgba(34, 197, 94, 0) 70%)',
          pointerEvents: 'none',
          borderRadius: '50%'
        }} />

        {/* Shield Icon Container */}
        <div style={{
          width: '68px',
          height: '68px',
          borderRadius: '22px',
          background: 'linear-gradient(135deg, rgba(34, 197, 94, 0.15), rgba(16, 185, 129, 0.05))',
          border: '1px solid rgba(34, 197, 94, 0.25)',
          color: '#4ade80',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          margin: '0 auto 20px',
          boxShadow: '0 0 25px rgba(34, 197, 94, 0.15)',
          animation: 'pulseGlow 3s ease-in-out infinite'
        }}>
          <ShieldCheck size={36} style={{ filter: 'drop-shadow(0 2px 8px rgba(34, 197, 94, 0.3))' }} />
        </div>

        <h2 style={{
          color: '#fff',
          fontWeight: 800,
          fontSize: '24px',
          marginBottom: '10px',
          letterSpacing: '-0.03em',
          lineHeight: '1.2'
        }}>
          {t('terms.modal.title')}
        </h2>
        
        <p style={{
          color: 'rgba(156, 163, 175, 0.8)',
          fontSize: '14px',
          lineHeight: '1.6',
          marginBottom: '28px',
          padding: '0 8px'
        }}>
          {t('terms.modal.desc')}
        </p>

        <form onSubmit={handleSubmit} style={{ textAlign: 'start', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          
          {/* Field: Date of Birth */}
          <div style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
            padding: '18px',
            borderRadius: '20px',
            background: 'rgba(255, 255, 255, 0.02)',
            border: '1px solid rgba(255, 255, 255, 0.04)',
            transition: 'border-color 0.2s ease'
          }}>
            <label style={{ color: 'rgba(243, 244, 246, 0.95)', fontSize: '13px', fontWeight: 600 }}>
              {t('terms.modal.birth_date')}
            </label>
            <input
              type="date"
              required
              value={birthDate}
              onChange={(e) => setBirthDate(e.target.value)}
              style={{
                background: 'rgba(255, 255, 255, 0.04)',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                borderRadius: '10px',
                padding: '10px 14px',
                color: '#fff',
                fontSize: '14px',
                outline: 'none',
                width: '100%',
                boxSizing: 'border-box',
                transition: 'all 0.2s ease',
                colorScheme: 'dark'
              }}
              onFocus={(e) => {
                e.target.style.borderColor = 'rgba(34, 197, 94, 0.4)';
                e.target.style.boxShadow = '0 0 0 3px rgba(34, 197, 94, 0.1)';
                e.target.style.background = 'rgba(255, 255, 255, 0.06)';
              }}
              onBlur={(e) => {
                e.target.style.borderColor = 'rgba(255, 255, 255, 0.08)';
                e.target.style.boxShadow = 'none';
                e.target.style.background = 'rgba(255, 255, 255, 0.04)';
              }}
            />
            {birthDate && !isEligible && (
              <span style={{ 
                color: '#f87171', 
                fontSize: '12px', 
                marginTop: '4px', 
                display: 'flex', 
                alignItems: 'center', 
                gap: '6px',
                fontWeight: 500
              }}>
                ⚠️ {t('terms.modal.coppa_warn')}
              </span>
            )}
          </div>

          {/* Checkbox 1: Terms and Conditions */}
          <label style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: '12px',
            cursor: 'pointer',
            padding: '16px',
            borderRadius: '20px',
            background: acceptedTerms ? 'rgba(34, 197, 94, 0.03)' : 'rgba(255, 255, 255, 0.02)',
            border: acceptedTerms ? '1px solid rgba(34, 197, 94, 0.25)' : '1px solid rgba(255, 255, 255, 0.04)',
            transition: 'all 0.25s cubic-bezier(0.4, 0, 0.2, 1)'
          }}>
            <input
              type="checkbox"
              checked={acceptedTerms}
              onChange={(e) => setAcceptedTerms(e.target.checked)}
              style={{
                position: 'absolute',
                opacity: 0,
                width: 0,
                height: 0
              }}
            />
            <div style={{
              width: '20px',
              height: '20px',
              borderRadius: '6px',
              border: acceptedTerms ? '2px solid #22c55e' : '2px solid rgba(255, 255, 255, 0.2)',
              background: acceptedTerms ? '#22c55e' : 'transparent',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'all 0.2s ease',
              flexShrink: 0,
              marginTop: '1px'
            }}>
              {acceptedTerms && (
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#000" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              )}
            </div>
            <span style={{ color: 'rgba(229, 231, 235, 0.9)', fontSize: '13px', lineHeight: '1.5', userSelect: 'none' }}>
              {t('terms.modal.accept_terms')}{' '}
              <a href="/?page=terms" target="_blank" rel="noreferrer" style={{ color: '#4ade80', textDecoration: 'underline', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                {t('terms.modal.terms_link')} <ExternalLink size={12} style={{ opacity: 0.8 }} />
              </a>
            </span>
          </label>

          {/* Checkbox 2: Privacy Policy */}
          <label style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: '12px',
            cursor: 'pointer',
            padding: '16px',
            borderRadius: '20px',
            background: acceptedPrivacy ? 'rgba(34, 197, 94, 0.03)' : 'rgba(255, 255, 255, 0.02)',
            border: acceptedPrivacy ? '1px solid rgba(34, 197, 94, 0.25)' : '1px solid rgba(255, 255, 255, 0.04)',
            transition: 'all 0.25s cubic-bezier(0.4, 0, 0.2, 1)'
          }}>
            <input
              type="checkbox"
              checked={acceptedPrivacy}
              onChange={(e) => setAcceptedPrivacy(e.target.checked)}
              style={{
                position: 'absolute',
                opacity: 0,
                width: 0,
                height: 0
              }}
            />
            <div style={{
              width: '20px',
              height: '20px',
              borderRadius: '6px',
              border: acceptedPrivacy ? '2px solid #22c55e' : '2px solid rgba(255, 255, 255, 0.2)',
              background: acceptedPrivacy ? '#22c55e' : 'transparent',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'all 0.2s ease',
              flexShrink: 0,
              marginTop: '1px'
            }}>
              {acceptedPrivacy && (
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#000" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              )}
            </div>
            <span style={{ color: 'rgba(229, 231, 235, 0.9)', fontSize: '13px', lineHeight: '1.5', userSelect: 'none' }}>
              {t('terms.modal.accept_privacy')}{' '}
              <a href="/?page=privacy" target="_blank" rel="noreferrer" style={{ color: '#4ade80', textDecoration: 'underline', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                {t('terms.modal.privacy_link')} <ExternalLink size={12} style={{ opacity: 0.8 }} />
              </a>
            </span>
          </label>

          {/* Checkbox 3: GDPR Consent */}
          <label style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: '12px',
            cursor: 'pointer',
            padding: '16px',
            borderRadius: '20px',
            background: dataConsent ? 'rgba(34, 197, 94, 0.03)' : 'rgba(255, 255, 255, 0.02)',
            border: dataConsent ? '1px solid rgba(34, 197, 94, 0.25)' : '1px solid rgba(255, 255, 255, 0.04)',
            transition: 'all 0.25s cubic-bezier(0.4, 0, 0.2, 1)'
          }}>
            <input
              type="checkbox"
              checked={dataConsent}
              onChange={(e) => setDataConsent(e.target.checked)}
              style={{
                position: 'absolute',
                opacity: 0,
                width: 0,
                height: 0
              }}
            />
            <div style={{
              width: '20px',
              height: '20px',
              borderRadius: '6px',
              border: dataConsent ? '2px solid #22c55e' : '2px solid rgba(255, 255, 255, 0.2)',
              background: dataConsent ? '#22c55e' : 'transparent',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'all 0.2s ease',
              flexShrink: 0,
              marginTop: '1px'
            }}>
              {dataConsent && (
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#000" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              )}
            </div>
            <span style={{ color: 'rgba(229, 231, 235, 0.9)', fontSize: '13px', lineHeight: '1.5', userSelect: 'none' }}>
              {t('terms.modal.data_consent')}
            </span>
          </label>

          {/* Submit Button */}
          <button
            type="submit"
            disabled={!acceptedTerms || !acceptedPrivacy || !dataConsent || !isEligible || isLoading}
            style={{
              marginTop: '8px',
              width: '100%',
              padding: '16px',
              borderRadius: '16px',
              border: 'none',
              background: (acceptedTerms && acceptedPrivacy && dataConsent && isEligible) 
                ? 'linear-gradient(135deg, #22c55e, #10b981)' 
                : 'rgba(255, 255, 255, 0.04)',
              color: (acceptedTerms && acceptedPrivacy && dataConsent && isEligible) ? '#070a13' : 'rgba(255, 255, 255, 0.25)',
              fontWeight: 800,
              fontSize: '15px',
              cursor: (acceptedTerms && acceptedPrivacy && dataConsent && isEligible) ? 'pointer' : 'not-allowed',
              boxShadow: (acceptedTerms && acceptedPrivacy && dataConsent && isEligible) 
                ? '0 10px 25px -5px rgba(34, 197, 94, 0.3), 0 8px 10px -6px rgba(34, 197, 94, 0.3)' 
                : 'none',
              transition: 'all 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px'
            }}
          >
            {isLoading ? <Loader2 className="spin" size={18} /> : t('terms.modal.btn')}
          </button>
        </form>
      </div>

      {/* Embedded animation keyframes and helper classes */}
      <style>{`
        @keyframes pulseGlow {
          0% { box-shadow: 0 0 25px rgba(34, 197, 94, 0.15); }
          50% { box-shadow: 0 0 35px rgba(34, 197, 94, 0.35); }
          100% { box-shadow: 0 0 25px rgba(34, 197, 94, 0.15); }
        }
        .reveal-anim {
          animation: reveal 0.4s cubic-bezier(0.16, 1, 0.3, 1);
        }
        @keyframes reveal {
          from {
            opacity: 0;
            transform: scale(0.95) translateY(10px);
          }
          to {
            opacity: 1;
            transform: scale(1) translateY(0);
          }
        }
        .spin {
          animation: spin 1s linear infinite;
        }
        @keyframes spin {
          to { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  );
}
