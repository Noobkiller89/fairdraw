import React, { useState, useEffect } from 'react';
import { X, Trash2, ShieldAlert, Sparkles, Loader2, User, Download } from 'lucide-react';
import { useTranslation } from '../i18n.jsx';
import { doc, getDoc, collection, query, where, getDocs } from 'firebase/firestore';
import { db, secureFetch } from '../firebase.js';

const LOCAL_TRANSLATIONS = {
  es: {
    title: 'Configuración de Cuenta',
    diamonds: 'Saldo disponible',
    guestWarning: 'Estás navegando como Invitado. Inicia sesión con Google para guardar tu progreso.',
    dangerZone: 'Zona de Peligro',
    dangerDesc: 'Una vez que elimines tu cuenta, no hay vuelta atrás. Por favor, asegúrate.',
    deleteBtn: 'Eliminar mi cuenta permanentemente',
    deleteAction: 'Eliminar Cuenta',
    confirmTitle: '¿Confirmar eliminación permanente?',
    confirmWarning: '¡ATENCIÓN! Esta acción es irreversible. Se eliminará tu cuenta de autenticación, tu saldo de 💎 diamantes, tu historial completo de sorteos y todos tus certificados emitidos de forma permanente de nuestros servidores.',
    confirmType: 'Por favor, escribe ELIMINAR para confirmar:',
    confirmPlaceholder: 'ELIMINAR',
    cancel: 'Cancelar',
    deleting: 'Eliminando cuenta...',
    errorTitle: 'Error al eliminar',
    errorDesc: 'No se pudo eliminar la cuenta. Por favor, inténtalo de nuevo.',
    success: 'Cuenta eliminada correctamente.',
    exportTitle: 'Privacidad y Datos',
    exportDesc: 'Descarga una copia completa de toda tu información personal almacenada en nuestros servidores (perfil, créditos, sorteos y pagos) en un archivo formato JSON.',
    exportBtn: 'Exportar mis datos (JSON)',
    exporting: 'Generando archivo...',
    exportRateLimit: 'Debes esperar 30 segundos entre cada exportación de datos.'
  },
  en: {
    title: 'Account Settings',
    diamonds: 'Available Balance',
    guestWarning: 'You are browsing as a Guest. Log in with Google to save your progress.',
    dangerZone: 'Danger Zone',
    dangerDesc: 'Once you delete your account, there is no going back. Please be sure.',
    deleteBtn: 'Permanently delete my account',
    deleteAction: 'Delete Account',
    confirmTitle: 'Confirm permanent deletion?',
    confirmWarning: 'ATTENTION! This action is irreversible. Your authentication account, diamond balance, entire raffle history, and all issued certificates will be permanently deleted from our servers.',
    confirmType: 'Please type DELETE to confirm:',
    confirmPlaceholder: 'DELETE',
    cancel: 'Cancel',
    deleting: 'Deleting account...',
    errorTitle: 'Deletion failed',
    errorDesc: 'Could not delete the account. Please try again.',
    success: 'Account successfully deleted.',
    exportTitle: 'Privacy & Data',
    exportDesc: 'Download a complete copy of all your personal information stored on our servers (profile, credits, raffles, and payments) in JSON format.',
    exportBtn: 'Export my data (JSON)',
    exporting: 'Generating file...',
    exportRateLimit: 'You must wait 30 seconds between each data export.'
  },
  pt: {
    title: 'Configurações de Conta',
    diamonds: 'Saldo disponível',
    guestWarning: 'Você está navegando como Convidado. Faça login com o Google para salvar seu progresso.',
    dangerZone: 'Zona de Perigo',
    dangerDesc: 'Depois de excluir sua conta, não há volta. Por favor, tenha certeza.',
    deleteBtn: 'Excluir minha conta permanentemente',
    deleteAction: 'Excluir Conta',
    confirmTitle: 'Confirmar exclusão permanente?',
    confirmWarning: 'ATENÇÃO! Esta ação é irreversível. Sua conta de autenticação, saldo de diamantes, histórico de sorteios e todos os certificados emitidos serão excluídos permanentemente de nossos servidores.',
    confirmType: 'Por favor, digite EXCLUIR para confirmar:',
    confirmPlaceholder: 'EXCLUIR',
    cancel: 'Cancelar',
    deleting: 'Excluindo conta...',
    errorTitle: 'Erro ao excluir',
    errorDesc: 'Não foi possível excluir a conta. Por favor, tente novamente.',
    success: 'Conta excluída com sucesso.',
    exportTitle: 'Privacidade e Dados',
    exportDesc: 'Baixe uma cópia completa de todas as suas informações pessoais armazenadas em nossos servidores (perfil, créditos, sorteios e pagamentos) no formato JSON.',
    exportBtn: 'Exportar meus dados (JSON)',
    exporting: 'Gerando arquivo...',
    exportRateLimit: 'Você deve esperar 30 segundos entre cada exportação de dados.'
  },
  ru: {
    title: 'Настройки аккаунта',
    diamonds: 'Доступный баланс',
    guestWarning: 'Вы вошли как Гость. Войдите через Google, чтобы сохранить прогресс.',
    dangerZone: 'Опасная зона',
    dangerDesc: 'После удаления аккаунта пути назад не будет. Пожалуйста, будьте уверены.',
    deleteBtn: 'Удалить мой аккаунт навсегда',
    deleteAction: 'Удалить аккаунт',
    confirmTitle: 'Подтвердить безвозвратное удаление?',
    confirmWarning: 'ВНИМАНИЕ! Это действие необратимо. Ваш аккаунт, баланс 💎 алмазов, история розыгрышей и выданные сертификаты будут навсегда удалены с наших серверов.',
    confirmType: 'Пожалуйста, введите УДАЛИТЬ для подтверждения:',
    confirmPlaceholder: 'УДАЛИТЬ',
    cancel: 'Отмена',
    deleting: 'Удаление аккаунта...',
    errorTitle: 'Ошибка удаления',
    errorDesc: 'Не удалось удалить аккаунт. Пожалуйста, попробуйте еще раз.',
    success: 'Аккаунт успешно удален.',
    exportTitle: 'Конфиденциальность и данные',
    exportDesc: 'Загрузите полную копию вашей личной информации, хранящейся на наших серверах (профиль, баланс, розыгрыши и платежи), в формате JSON.',
    exportBtn: 'Экспорт моих данных (JSON)',
    exporting: 'Создание файла...',
    exportRateLimit: 'Вы должны подождать 30 секунд между экспортом данных.'
  },
  ar: {
    title: 'إعدادات الحساب',
    diamonds: 'الرصيد المتاح',
    guestWarning: 'أنت تتصفح كضيف. سجل الدخول باستخدام Google لحفظ تقدمك.',
    dangerZone: 'منطقة الخطر',
    dangerDesc: 'بمجرد حذف حسابك، لن تتمكن من التراجع عن ذلك. يرجى التأكد.',
    deleteBtn: 'حذف حسابي نهائياً',
    deleteAction: 'حذف الحساب',
    confirmTitle: 'تأكيد الحذف النهائي؟',
    confirmWarning: 'انتباه! هذا الإجراء غير قابل للتراجع. سيتم حذف حساب المصادقة الخاص بك، ورصيد الماس الخاص بك، وتاريخ السحب الكامل الخاص بك، وجميع الشهادات الصادرة بشكل دائم من خوادمنا.',
    confirmType: 'يرجى كتابة "حذف" للتأكيد:',
    confirmPlaceholder: 'حذف',
    cancel: 'إلغاء',
    deleting: 'جاري حذف الحساب...',
    errorTitle: 'فشل الحذف',
    errorDesc: 'تعذر حذف الحساب. يرجى المحاولة مرة أخرى.',
    success: 'تم حذف الحساب بنجاح.',
    exportTitle: 'الخصوصية والبيانات',
    exportDesc: 'قم بتنزيل نسخة كاملة من جميع معلوماتك الشخصية المخزنة على خوادمنا (الملف الشخصي، الرصيد، السحوبات، والمدفوعات) بصيغة JSON.',
    exportBtn: 'تصدير بياناتي (JSON)',
    exporting: 'جاري إنشاء الملف...',
    exportRateLimit: 'يجب عليك الانتظار 30 ثانية بين كل عملية تصدير للبيانات.'
  }
};

export default function SettingsModal({ onClose, user, coins, onDeleted }) {
  const { lang } = useTranslation();
  const t = (key) => {
    return LOCAL_TRANSLATIONS[lang]?.[key] || LOCAL_TRANSLATIONS['es'][key];
  };

  const [showConfirm, setShowConfirm] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState('');
  const [exportCooldown, setExportCooldown] = useState(0);

  const isGuest = !user || user.isGuest;
  const isArabic = lang === 'ar';

  useEffect(() => {
    const lastExport = sessionStorage.getItem('last_data_export_time');
    if (lastExport) {
      const elapsed = Date.now() - parseInt(lastExport, 10);
      if (elapsed < 30000) {
        const remaining = Math.ceil((30000 - elapsed) / 1000);
        setExportCooldown(remaining);
      }
    }
  }, []);

  useEffect(() => {
    if (exportCooldown <= 0) return;
    const timer = setInterval(() => {
      setExportCooldown(prev => {
        if (prev <= 1) {
          clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [exportCooldown]);

  const handleExportData = async () => {
    const lastExport = sessionStorage.getItem('last_data_export_time');
    if (lastExport) {
      const elapsed = Date.now() - parseInt(lastExport, 10);
      if (elapsed < 30000) {
        alert(t('exportRateLimit'));
        return;
      }
    }

    setIsExporting(true);
    try {
      // 1. Get user profile
      const userRef = doc(db, 'users', user.uid);
      const userSnap = await getDoc(userRef);
      const userData = userSnap.exists() ? userSnap.data() : {};

      // 2. Get user's raffles (safely decrypted from backend)
      const CF_BASE = import.meta.env.VITE_CF_BASE || 'https://us-central1-fairdrawapp.cloudfunctions.net';
      const sorteosResp = await secureFetch(`${CF_BASE}/getUserSorteos`);
      if (!sorteosResp.ok) throw new Error(`getUserSorteos failed: ${sorteosResp.status}`);
      const sorteosData = await sorteosResp.json();
      const sorteosList = sorteosData.sorteos || [];

      // 3. Get user's payments
      const paymentsRef = collection(db, 'payments');
      const paymentsQuery = query(paymentsRef, where('uid', '==', user.uid));
      const paymentsSnap = await getDocs(paymentsQuery);
      const paymentsList = [];
      paymentsSnap.forEach(d => {
        paymentsList.push({ id: d.id, ...d.data() });
      });

      // Helper to convert Firestore Timestamps to ISO strings recursively
      function convertTimestamps(obj) {
        if (!obj || typeof obj !== 'object') return obj;
        const newObj = Array.isArray(obj) ? [] : {};
        for (let k in obj) {
          const val = obj[k];
          if (val && typeof val === 'object' && typeof val.toMillis === 'function') {
            newObj[k] = new Date(val.toMillis()).toISOString();
          } else if (val && typeof val === 'object') {
            newObj[k] = convertTimestamps(val);
          } else {
            newObj[k] = val;
          }
        }
        return newObj;
      }

      // Assemble full data export
      const fullExport = {
        exportedAt: new Date().toISOString(),
        user: {
          uid: user.uid,
          name: user.name,
          email: user.email,
          avatar: user.avatar,
          ...userData
        },
        sorteos: sorteosList,
        payments: paymentsList
      };

      const cleanExport = convertTimestamps(fullExport);
      
      const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(cleanExport, null, 2));
      const downloadAnchor = document.createElement('a');
      downloadAnchor.setAttribute("href", dataStr);
      downloadAnchor.setAttribute("download", `fairdraw_data_${user.uid.slice(0, 8)}.json`);
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();

      // Set cooldown
      sessionStorage.setItem('last_data_export_time', Date.now().toString());
      setExportCooldown(30);
    } catch (err) {
      console.error('[ExportData] Error:', err);
      alert('Error al exportar datos personales.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleDelete = async () => {
    const requiredPhrase = t('confirmPlaceholder');
    if (confirmText.trim().toUpperCase() !== requiredPhrase) return;

    setIsDeleting(true);
    setError('');

    try {
      const CF_BASE = import.meta.env.VITE_CF_BASE || 'https://us-central1-fairdrawapp.cloudfunctions.net';
      const resp = await secureFetch(`${CF_BASE}/deleteAccount`, {
        method: 'POST',
        body: JSON.stringify({ confirm: true })
      });

      if (!resp.ok) {
        const errData = await resp.json().catch(() => ({}));
        throw new Error(errData.error || `HTTP error ${resp.status}`);
      }

      // Success - Trigger logout on client side and inform parent
      alert(t('success'));
      if (onDeleted) {
        onDeleted();
      }
    } catch (err) {
      console.error('[Settings] Error deleting account:', err);
      setError(t('errorDesc'));
      setIsDeleting(false);
    }
  };

  return (
    <div 
      style={{
        position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
        zIndex: 1000, display: 'flex', justifyContent: 'center',
        background: 'rgba(2, 6, 23, 0.75)', backdropFilter: 'blur(20px)',
        padding: '40px 16px', overflowY: 'auto', transition: 'all 0.3s ease',
        direction: isArabic ? 'rtl' : 'ltr'
      }}
      onClick={e => e.target === e.currentTarget && onClose()}
    >
      <div 
        style={{
          width: '100%', maxWidth: 500,
          margin: 'auto',
          background: 'rgba(15, 23, 42, 0.65)',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          borderRadius: 24, padding: 32,
          boxShadow: '0 20px 50px rgba(0, 0, 0, 0.4)',
          position: 'relative', overflow: 'hidden',
          fontFamily: 'Inter, sans-serif', color: '#fff'
        }}
      >
        {/* Glow effect */}
        <div style={{
          position: 'absolute', top: -50, right: -50,
          width: 150, height: 150, borderRadius: '50%',
          background: 'rgba(34, 197, 94, 0.1)', filter: 'blur(40px)',
          pointerEvents: 'none'
        }} />

        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 28 }}>
          <h2 style={{ fontSize: 22, fontWeight: 900, letterSpacing: '-0.02em', display: 'flex', alignItems: 'center', gap: 10 }}>
            <span>⚙️</span> {t('title')}
          </h2>
          <button 
            onClick={onClose}
            style={{
              background: 'rgba(255, 255, 255, 0.05)', border: 'none',
              borderRadius: '50%', width: 36, height: 36,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              color: 'rgba(255, 255, 255, 0.6)', cursor: 'pointer',
              transition: 'all 0.2s ease'
            }}
            onMouseEnter={e => e.currentTarget.style.background = 'rgba(255, 255, 255, 0.1)'}
            onMouseLeave={e => e.currentTarget.style.background = 'rgba(255, 255, 255, 0.05)'}
          >
            <X size={18} />
          </button>
        </div>

        {/* Content */}
        {!showConfirm ? (
          <div>
            {/* User Profile Info Card */}
            <div style={{
              background: 'rgba(255, 255, 255, 0.03)',
              border: '1px solid rgba(255, 255, 255, 0.05)',
              borderRadius: 16, padding: 20, marginBottom: 24,
              display: 'flex', alignItems: 'center', gap: 16
            }}>
              {user.avatar ? (
                <img src={user.avatar} alt="Avatar" style={{ width: 56, height: 56, borderRadius: '50%', border: '2px solid rgba(34, 197, 94, 0.3)' }} />
              ) : (
                <div style={{ width: 56, height: 56, borderRadius: '50%', background: 'rgba(34, 197, 94, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <User size={28} color="#4ade80" />
                </div>
              )}
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 800, fontSize: 16, color: '#fff' }}>{user.name || 'Invitado'}</div>
                <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.4)', marginTop: 2 }}>{user.email || 'guest@fairdrawapp.com'}</div>
              </div>
            </div>

            {/* Stats Card */}
            {!isGuest && (
              <div style={{
                background: 'rgba(34, 197, 94, 0.04)',
                border: '1px solid rgba(34, 197, 94, 0.1)',
                borderRadius: 16, padding: 20, marginBottom: 32,
                display: 'flex', justifyContent: 'space-between', alignItems: 'center'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span style={{ fontSize: 20 }}>💎</span>
                  <span style={{ fontSize: 14, color: 'rgba(255,255,255,0.8)', fontWeight: 600 }}>{t('diamonds')}</span>
                </div>
                <div style={{ fontSize: 24, fontWeight: 900, color: '#4ade80' }}>
                  {coins === null ? '…' : coins}
                </div>
              </div>
            )}

            {/* Guest warning block */}
            {isGuest && (
              <div style={{
                background: 'rgba(251, 191, 36, 0.05)',
                border: '1px solid rgba(251, 191, 36, 0.15)',
                borderRadius: 16, padding: 16, color: '#fbbf24',
                fontSize: 13, lineHeight: 1.5, display: 'flex', gap: 10, marginBottom: 32
              }}>
                <ShieldAlert size={20} style={{ flexShrink: 0 }} />
                <span>{t('guestWarning')}</span>
              </div>
            )}

            {/* Export data block */}
            {!isGuest && (
              <div style={{
                border: '1px solid rgba(255, 255, 255, 0.08)',
                background: 'rgba(255, 255, 255, 0.02)',
                borderRadius: 20, padding: 24, marginBottom: 24
              }}>
                <h3 style={{
                  color: '#4ade80', fontSize: 15, fontWeight: 800,
                  display: 'flex', alignItems: 'center', gap: 8, margin: '0 0 8px 0'
                }}>
                  <Download size={16} /> {t('exportTitle')}
                </h3>
                <p style={{ fontSize: 13, color: 'rgba(255,255,255,0.5)', lineHeight: 1.5, margin: '0 0 20px 0' }}>
                  {t('exportDesc')}
                </p>
                {exportCooldown > 0 && (
                  <div style={{ fontSize: 12, color: '#fbbf24', marginBottom: 12, fontWeight: 600 }}>
                    ⚠️ {t('exportRateLimit')}
                  </div>
                )}
                <button
                  onClick={handleExportData}
                  disabled={isExporting || exportCooldown > 0}
                  style={{
                    width: '100%', background: (isExporting || exportCooldown > 0) ? 'rgba(255, 255, 255, 0.03)' : 'rgba(34, 197, 94, 0.1)',
                    border: (isExporting || exportCooldown > 0) ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid rgba(34, 197, 94, 0.25)',
                    borderRadius: 12, padding: '12px 16px', color: (isExporting || exportCooldown > 0) ? 'rgba(255, 255, 255, 0.3)' : '#4ade80',
                    fontSize: 13, fontWeight: 700, cursor: (isExporting || exportCooldown > 0) ? 'not-allowed' : 'pointer',
                    transition: 'all 0.2s ease', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8
                  }}
                  onMouseEnter={e => {
                    if (!isExporting && exportCooldown === 0) {
                      e.currentTarget.style.background = 'rgba(34, 197, 94, 0.18)';
                      e.currentTarget.style.borderColor = 'rgba(34, 197, 94, 0.4)';
                    }
                  }}
                  onMouseLeave={e => {
                    if (!isExporting && exportCooldown === 0) {
                      e.currentTarget.style.background = 'rgba(34, 197, 94, 0.1)';
                      e.currentTarget.style.borderColor = 'rgba(34, 197, 94, 0.25)';
                    }
                  }}
                >
                  {isExporting ? (
                    <>
                      <Loader2 size={16} className="spin" />
                      {t('exporting')}
                    </>
                  ) : (
                    <>
                      <Download size={16} />
                      {t('exportBtn')} {exportCooldown > 0 ? `(${exportCooldown}s)` : ''}
                    </>
                  )}
                </button>
              </div>
            )}

            {/* Danger Zone */}
            {!isGuest && (
              <div style={{
                border: '1px solid rgba(239, 68, 68, 0.2)',
                background: 'rgba(239, 68, 68, 0.02)',
                borderRadius: 20, padding: 24
              }}>
                <h3 style={{
                  color: '#ef4444', fontSize: 15, fontWeight: 800,
                  display: 'flex', alignItems: 'center', gap: 8, margin: '0 0 8px 0'
                }}>
                  <Trash2 size={16} /> {t('dangerZone')}
                </h3>
                <p style={{ fontSize: 13, color: 'rgba(255,255,255,0.5)', lineHeight: 1.5, margin: '0 0 20px 0' }}>
                  {t('dangerDesc')}
                </p>
                <button
                  onClick={() => setShowConfirm(true)}
                  style={{
                    width: '100%', background: 'rgba(239, 68, 68, 0.1)',
                    border: '1px solid rgba(239, 68, 68, 0.25)',
                    borderRadius: 12, padding: '12px 16px', color: '#f87171',
                    fontSize: 13, fontWeight: 700, cursor: 'pointer',
                    transition: 'all 0.2s ease', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8
                  }}
                  onMouseEnter={e => {
                    e.currentTarget.style.background = 'rgba(239, 68, 68, 0.18)';
                    e.currentTarget.style.borderColor = 'rgba(239, 68, 68, 0.4)';
                  }}
                  onMouseLeave={e => {
                    e.currentTarget.style.background = 'rgba(239, 68, 68, 0.1)';
                    e.currentTarget.style.borderColor = 'rgba(239, 68, 68, 0.25)';
                  }}
                >
                  {t('deleteBtn')}
                </button>
              </div>
            )}
          </div>
        ) : (
          /* Confirmation View inside the modal */
          <div>
            <div style={{
              background: 'rgba(239, 68, 68, 0.06)',
              border: '1px solid rgba(239, 68, 68, 0.15)',
              borderRadius: 16, padding: 18, color: '#f87171',
              fontSize: 13, lineHeight: 1.5, display: 'flex', gap: 12, marginBottom: 24
            }}>
              <ShieldAlert size={24} style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                <strong style={{ fontWeight: 800, display: 'block', marginBottom: 4 }}>{t('confirmTitle')}</strong>
                {t('confirmWarning')}
              </div>
            </div>

            {error && (
              <div style={{
                background: 'rgba(239, 68, 68, 0.1)',
                border: '1px solid rgba(239, 68, 68, 0.2)',
                borderRadius: 12, padding: 14, color: '#f87171',
                fontSize: 13, marginBottom: 18
              }}>
                <strong>{t('errorTitle')}</strong>: {error}
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 28 }}>
              <label style={{ fontSize: 13, fontWeight: 700, color: 'rgba(255,255,255,0.7)' }}>
                {t('confirmType')}
              </label>
              <input
                type="text"
                value={confirmText}
                onChange={e => setConfirmText(e.target.value)}
                placeholder={t('confirmPlaceholder')}
                disabled={isDeleting}
                style={{
                  background: 'rgba(255,255,255,0.03)',
                  border: '1px solid rgba(255,255,255,0.1)',
                  borderRadius: 12, padding: '14px 16px', color: '#fff',
                  fontSize: 14, outline: 'none', fontWeight: 800, textAlign: 'center',
                  letterSpacing: '0.1em', transition: 'all 0.2s'
                }}
              />
            </div>

            <div style={{ display: 'flex', gap: 12 }}>
              <button
                onClick={() => { setShowConfirm(false); setConfirmText(''); setError(''); }}
                disabled={isDeleting}
                style={{
                  flex: 1, background: 'rgba(255,255,255,0.05)',
                  border: '1px solid rgba(255,255,255,0.08)',
                  borderRadius: 14, padding: 14, color: 'rgba(255,255,255,0.8)',
                  fontSize: 14, fontWeight: 700, cursor: 'pointer',
                  transition: 'all 0.2s'
                }}
                onMouseEnter={e => { if(!isDeleting) e.currentTarget.style.background = 'rgba(255,255,255,0.08)'; }}
                onMouseLeave={e => { if(!isDeleting) e.currentTarget.style.background = 'rgba(255,255,255,0.05)'; }}
              >
                {t('cancel')}
              </button>

              <button
                onClick={handleDelete}
                disabled={isDeleting || confirmText.trim().toUpperCase() !== t('confirmPlaceholder')}
                style={{
                  flex: 1.5,
                  background: confirmText.trim().toUpperCase() === t('confirmPlaceholder') ? '#ef4444' : 'rgba(239, 68, 68, 0.2)',
                  color: confirmText.trim().toUpperCase() === t('confirmPlaceholder') ? '#fff' : 'rgba(255,255,255,0.4)',
                  border: 'none',
                  borderRadius: 14, padding: 14,
                  fontSize: 14, fontWeight: 900, cursor: (isDeleting || confirmText.trim().toUpperCase() !== t('confirmPlaceholder')) ? 'not-allowed' : 'pointer',
                  transition: 'all 0.2s',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8
                }}
              >
                {isDeleting ? (
                  <>
                    <Loader2 size={16} className="spin" />
                    {t('deleting')}
                  </>
                ) : (
                  <>
                    <Trash2 size={16} />
                    {t('deleteAction')}
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
