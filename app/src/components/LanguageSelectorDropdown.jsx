import React, { useState, useEffect, useRef } from 'react';
import { ChevronDown } from 'lucide-react';

export const LANGS = [
  { code: 'es', label: 'ES', flag: 'es' },
  { code: 'en', label: 'EN', flag: 'us' },
  { code: 'pt', label: 'PT', flag: 'br' },
  { code: 'ru', label: 'RU', flag: 'ru' },
  { code: 'ar', label: 'AR', flag: 'ae' },
];

export const flagUrl = (code) => `https://flagcdn.com/20x15/${code}.png`;

export default function LanguageSelectorDropdown({ currentLang, onChange, align = 'right' }) {
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, []);

  const currentObj = LANGS.find(l => l.code === currentLang) || LANGS[0];

  // Adjust positioning for LTR/RTL
  const isRtl = document.documentElement.dir === 'rtl';
  const resolvedAlign = align === 'right' 
    ? (isRtl ? { left: 0 } : { right: 0 }) 
    : (isRtl ? { right: 0 } : { left: 0 });

  return (
    <div ref={dropdownRef} style={{ position: 'relative', display: 'inline-block' }}>
      <button
        onClick={() => setIsOpen(!isOpen)}
        style={{
          background: 'rgba(255, 255, 255, 0.05)',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          borderRadius: 12,
          padding: '8px 14px',
          color: '#fff',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          fontSize: 13,
          fontWeight: 600,
          transition: 'all 0.2s'
        }}
        onMouseEnter={e => e.currentTarget.style.background = 'rgba(255, 255, 255, 0.08)'}
        onMouseLeave={e => e.currentTarget.style.background = 'rgba(255, 255, 255, 0.05)'}
      >
        <img src={flagUrl(currentObj.flag)} alt={currentObj.label} width={18} height={13} style={{ borderRadius: 2 }} />
        <span>{currentObj.label}</span>
        <ChevronDown size={14} style={{ transform: isOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s', opacity: 0.6 }} />
      </button>

      {isOpen && (
        <div 
          className="language-dropdown-menu"
          style={{
            ...resolvedAlign
          }}
        >
          {LANGS.map(l => (
            <button
              key={l.code}
              onClick={() => {
                onChange(l.code);
                setIsOpen(false);
              }}
              style={{
                background: l.code === currentLang ? 'rgba(255, 255, 255, 0.08)' : 'transparent',
                border: 'none',
                borderRadius: 8,
                padding: '8px 12px',
                color: '#fff',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                fontSize: 13,
                textAlign: 'left',
                width: '100%',
                transition: 'background 0.2s',
                direction: 'ltr' // Always keep flags left aligned within dropdown items for clean UI
              }}
              onMouseEnter={e => e.currentTarget.style.background = 'rgba(255, 255, 255, 0.05)'}
              onMouseLeave={e => {
                if (l.code !== currentLang) {
                  e.currentTarget.style.background = 'transparent';
                } else {
                  e.currentTarget.style.background = 'rgba(255, 255, 255, 0.08)';
                }
              }}
            >
              <img src={flagUrl(l.flag)} alt={l.label} width={18} height={13} style={{ borderRadius: 2 }} />
              <span style={{ fontWeight: l.code === currentLang ? 700 : 400 }}>{l.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
