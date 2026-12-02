import React, { useState, useEffect } from 'react';
import { db } from '../firebase.js';
import { collection, query, where, orderBy, getDocs, limit } from 'firebase/firestore';
import { Loader2, ArrowLeft, Calendar, BookOpen, Clock } from 'lucide-react';
import DOMPurify from 'dompurify';

// ── Lightweight Markdown to HTML Parser with DOMPurify Sanitization ──────────
function renderMarkdown(md) {
  if (!md) return '';
  
  // Convert Markdown syntax to HTML while preserving valid raw HTML
  let html = md
    // Headers
    .replace(/^### (.*$)/gim, '<h3>$1</h3>')
    .replace(/^## (.*$)/gim, '<h2>$1</h2>')
    .replace(/^# (.*$)/gim, '<h1>$1</h1>')
    // Bold
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    // Italic
    .replace(/\*(.*?)\*/g, '<em>$1</em>')
    // Blockquotes
    .replace(/^\> (.*$)/gim, '<blockquote>$1</blockquote>')
    // Links: [text](url)
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer" class="blog-link">$1</a>')
    // Unordered Lists
    .replace(/^\- (.*$)/gim, '<li>$1</li>')
    // Paragraphs & newlines
    .split(/\n\n+/)
    .map(p => {
      p = p.trim();
      if (/^<(h\d|li|blockquote|div|p|ul|ol|img|pre|span)/i.test(p)) return p;
      if (p.startsWith('<li>')) return `<ul>${p}</ul>`;
      return `<p>${p.replace(/\n/g, '<br />')}</p>`;
    })
    .join('\n');

  // DOMPurify handles all XSS filtering, ensuring ONLY safe HTML tags are rendered.
  // This fully protects against malicious scripts if the database is compromised.
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'strong', 'em', 'blockquote', 'ul', 'ol', 'li', 'a', 'br', 'img', 'div', 'span', 'code', 'pre'],
    ALLOWED_ATTR: ['href', 'target', 'rel', 'class', 'src', 'alt', 'title', 'width', 'height', 'style']
  });
}

export default function BlogView({ currentSlug, onNavigate, lang, onClose }) {
  const [posts, setPosts] = useState([]);
  const [activePost, setActivePost] = useState(null);
  const [loading, setLoading] = useState(true);

  // Fetch posts for the current language
  useEffect(() => {
    async function fetchPosts() {
      setLoading(true);
      try {
        const blogRef = collection(db, 'blog');
        const q = query(
          blogRef,
          where('language', '==', lang),
          where('status', '==', 'published'),
          limit(20)
        );
        const querySnap = await getDocs(q);
        let fetched = querySnap.docs.map(d => ({ id: d.id, ...d.data() }));

        // Fallback to Spanish if no posts found in the requested language
        if (fetched.length === 0 && lang !== 'es') {
          const qFallback = query(
            blogRef,
            where('language', '==', 'es'),
            where('status', '==', 'published'),
            limit(20)
          );
          const fallbackSnap = await getDocs(qFallback);
          fetched = fallbackSnap.docs.map(d => ({ id: d.id, ...d.data() }));
        }

        // Client-side sort by createdAt desc
        fetched.sort((a, b) => {
          const dateA = a.createdAt?.toDate ? a.createdAt.toDate() : new Date(a.createdAt || 0);
          const dateB = b.createdAt?.toDate ? b.createdAt.toDate() : new Date(b.createdAt || 0);
          return dateB - dateA;
        });
        setPosts(fetched);

        // If a specific post slug is active, find it
        if (currentSlug) {
          let post = fetched.find(p => p.slug === currentSlug);
          if (!post) {
            // Si no se encuentra por el slug en este idioma (ej. cambió el idioma),
            // buscamos el post con ese slug en CUALQUIER idioma para obtener su translationGroupId
            const globalSnap = await getDocs(query(blogRef, where('slug', '==', currentSlug), limit(1)));
            if (!globalSnap.empty) {
              const matchedDoc = globalSnap.docs[0];
              const matchedData = { id: matchedDoc.id, ...matchedDoc.data() };
              const groupId = matchedData.translationGroupId || matchedDoc.id;
              
              // Buscamos directamente en Firestore si hay alguna traducción de este grupo en el idioma actual
              const transSnap = await getDocs(
                query(
                  blogRef,
                  where('translationGroupId', '==', groupId),
                  where('language', '==', lang),
                  where('status', '==', 'published'),
                  limit(1)
                )
              );
              
              let translatedPost = null;
              if (!transSnap.empty) {
                translatedPost = { id: transSnap.docs[0].id, ...transSnap.docs[0].data() };
              } else if (matchedData.language === lang) {
                translatedPost = matchedData;
              }
              
              if (translatedPost) {
                post = translatedPost;
                // Redirigir de manera transparente al slug correspondiente en el nuevo idioma
                if (translatedPost.slug !== currentSlug) {
                  onNavigate(translatedPost.slug);
                }
              } else {
                // Fallback: Si no hay traducción en el idioma seleccionado, mostramos el post en su idioma original
                post = matchedData;
              }
            }
          }
          setActivePost(post || null);
        } else {
          setActivePost(null);
        }
      } catch (err) {
        console.error('Error fetching blog posts:', err);
      } finally {
        setLoading(false);
      }
    }
    fetchPosts();
  }, [lang, currentSlug]);

  // Actualizar metadatos del documento (SEO dinámico del lado del cliente)
  useEffect(() => {
    if (activePost) {
      const prevTitle = document.title;
      const metaDescriptionEl = document.querySelector('meta[name="description"]');
      const prevDescription = metaDescriptionEl ? metaDescriptionEl.getAttribute('content') : '';

      // Usar metaTitle si existe, de lo contrario fallback a title
      document.title = activePost.metaTitle || `${activePost.title} | FairDraw Blog`;

      // Usar metaDescription si existe, de lo contrario fallback a summary
      if (metaDescriptionEl) {
        metaDescriptionEl.setAttribute('content', activePost.metaDescription || activePost.summary || '');
      }

      return () => {
        document.title = prevTitle;
        if (metaDescriptionEl) {
          metaDescriptionEl.setAttribute('content', prevDescription);
        }
      };
    }
  }, [activePost]);

  const handlePostClick = (slug) => {
    onNavigate(slug);
  };

  const handleBackToList = () => {
    onNavigate(null);
  };

  // Translations dictionary
  const t = {
    es: {
      title: 'Blog de FairDraw',
      subtitle: 'Noticias, trucos y consejos para realizar sorteos transparentes con Inteligencia Artificial.',
      readMore: 'Leer artículo →',
      back: 'Volver al listado',
      noPosts: 'No hay artículos publicados en español por el momento.',
      publishedOn: 'Publicado el',
      readTime: '2 min de lectura',
      newsAndArticles: 'NOTICIAS Y ARTÍCULOS',
    },
    en: {
      title: 'FairDraw Blog',
      subtitle: 'News, tips, and guides on running transparent social media giveaways with AI.',
      readMore: 'Read Article →',
      back: 'Back to list',
      noPosts: 'No published articles in English at the moment.',
      publishedOn: 'Published on',
      readTime: '2 min read',
      newsAndArticles: 'NEWS & ARTICLES',
    },
    pt: {
      title: 'Blog do FairDraw',
      subtitle: 'Notícias, dicas e guias para realizar sorteios transparentes com IA.',
      readMore: 'Ler artigo →',
      back: 'Voltar ao listado',
      noPosts: 'Não há artigos publicados em português no momento.',
      publishedOn: 'Publicado em',
      readTime: '2 min de leitura',
      newsAndArticles: 'NOTÍCIAS E ARTIGOS',
    },
    ru: {
      title: 'Блог FairDraw',
      subtitle: 'Новости, советы и руководства по проведению честных розыгрышей с помощью ИИ.',
      readMore: 'Читать статью →',
      back: 'Назад к списку',
      noPosts: 'На данный момент нет опубликованных статей на русском языке.',
      publishedOn: 'Опубликовано',
      readTime: '2 мин чтения',
      newsAndArticles: 'НОВОСТИ И СТАТЬИ',
    },
    ar: {
      title: 'مدونة FairDraw',
      subtitle: 'أخبار ونصائح وأدلة حول إجراء سحوبات شفافة وعادلة باستخدام الذكاء الاصطناعي.',
      readMore: 'اقرأ المقال ←',
      back: 'العودة للقائمة',
      noPosts: 'لا توجد مقالات منشورة باللغة العربية حالياً.',
      publishedOn: 'نُشر في',
      readTime: 'دقيقتان للقراءة',
      newsAndArticles: 'أخبار ومقالات',
    }
  };

  const texts = t[lang] || t.es;

  if (loading) {
    return (
      <div style={{ display: 'flex', minHeight: '60vh', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
          <Loader2 size={36} color="#22c55e" className="spin" />
        </div>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: 900, margin: '0 auto', padding: '40px 24px 80px', color: '#fff', textAlign: 'left' }}>
      <style>{`
        .blog-grid {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
          gap: 24px;
          margin-top: 32px;
        }
        .blog-card {
          background: rgba(255, 255, 255, 0.02);
          border: 1px solid rgba(255, 255, 255, 0.06);
          border-radius: 18px;
          overflow: hidden;
          transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
          cursor: pointer;
          display: flex;
          flex-direction: column;
        }
        .blog-card:hover {
          transform: translateY(-5px);
          border-color: rgba(34, 197, 94, 0.35);
          background: rgba(34, 197, 94, 0.02);
          box-shadow: 0 12px 30px rgba(0, 0, 0, 0.3);
        }
        .blog-img-container {
          width: 100%;
          height: 160px;
          background: linear-gradient(135deg, #1e293b, #0f172a);
          position: relative;
          overflow: hidden;
        }
        .blog-img {
          width: 100%;
          height: 100%;
          object-fit: cover;
          transition: transform 0.5s ease;
        }
        .blog-card:hover .blog-img {
          transform: scale(1.05);
        }
        .blog-content {
          padding: 20px;
          display: flex;
          flex-direction: column;
          flex-grow: 1;
        }
        .blog-date {
          font-size: 11px;
          color: rgba(255, 255, 255, 0.4);
          margin-bottom: 8px;
          display: flex;
          align-items: center;
          gap: 6px;
        }
        .blog-title {
          font-size: 16px;
          fontWeight: 800;
          color: #fff;
          margin: 0 0 10px 0;
          line-height: 1.4;
        }
        .blog-desc {
          font-size: 13px;
          color: rgba(255, 255, 255, 0.5);
          line-height: 1.5;
          margin-bottom: 16px;
          flex-grow: 1;
        }
        .blog-readmore {
          color: #22c55e;
          font-size: 12px;
          font-weight: 700;
          display: inline-flex;
          align-items: center;
          gap: 4px;
        }
        .blog-article {
          animation: fadeIn 0.4s ease;
        }
        .blog-article-header {
          margin-bottom: 32px;
          border-bottom: 1px solid rgba(255,255,255,0.06);
          padding-bottom: 24px;
        }
        .blog-article-title {
          font-size: clamp(24px, 5vw, 42px);
          font-weight: 900;
          color: #fff;
          margin: 16px 0 12px 0;
          line-height: 1.15;
          letter-spacing: -0.02em;
        }
        .blog-article-meta {
          display: flex;
          gap: 20px;
          font-size: 13px;
          color: rgba(255, 255, 255, 0.4);
          flex-wrap: wrap;
        }
        .blog-article-content {
          font-size: 16px;
          line-height: 1.75;
          color: rgba(255, 255, 255, 0.8);
        }
        .blog-article-content p {
          margin-bottom: 20px;
        }
        .blog-article-content h2 {
          font-size: 22px;
          font-weight: 800;
          color: #fff;
          margin: 36px 0 16px 0;
        }
        .blog-article-content h3 {
          font-size: 18px;
          font-weight: 700;
          color: #fff;
          margin: 28px 0 12px 0;
        }
        .blog-article-content blockquote {
          border-left: 4px solid #22c55e;
          background: rgba(34, 197, 94, 0.04);
          padding: 16px 20px;
          margin: 24px 0;
          border-radius: 0 12px 12px 0;
          color: rgba(255, 255, 255, 0.7);
        }
        .blog-article-content ul {
          margin-bottom: 24px;
          padding-left: 20px;
        }
        .blog-article-content li {
          margin-bottom: 8px;
        }
        .blog-link {
          color: #22c55e;
          text-decoration: underline;
        }
        .blog-link:hover {
          color: #4ade80;
        }
        @keyframes fadeIn {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: translateY(0); }
        }
      `}</style>

      {activePost ? (
        // ── DETALLE DE ARTÍCULO ──────────────────────────────────────────────
        <article className="blog-article">
          <button 
            onClick={handleBackToList}
            style={{
              background: 'none', border: 'none', color: 'rgba(255, 255, 255, 0.5)',
              cursor: 'pointer', fontSize: 13, display: 'flex', alignItems: 'center', gap: 6,
              padding: '8px 0', marginBottom: 24, fontWeight: 600, transition: '0.2s'
            }}
            onMouseOver={e => e.currentTarget.style.color = '#fff'}
            onMouseOut={e => e.currentTarget.style.color = 'rgba(255, 255, 255, 0.5)'}
          >
            <ArrowLeft size={16} /> {texts.back}
          </button>

          <div className="blog-article-header">
            {activePost.imageUrl && (
              <div style={{ width: '100%', height: 320, borderRadius: 24, overflow: 'hidden', marginBottom: 28, border: '1px solid rgba(255,255,255,0.06)' }}>
                <img src={activePost.imageUrl} alt={activePost.imageAlt || activePost.title} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              </div>
            )}
            
            <div className="blog-article-meta">
              <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <Calendar size={14} />
                {texts.publishedOn} {activePost.createdAt?.toDate ? activePost.createdAt.toDate().toLocaleDateString() : new Date().toLocaleDateString()}
              </span>
              <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <Clock size={14} />
                {texts.readTime}
              </span>
            </div>
            
            <h1 className="blog-article-title">{activePost.title}</h1>
          </div>

          <div 
            className="blog-article-content"
            dangerouslySetInnerHTML={{ __html: renderMarkdown(activePost.content) }}
          />
        </article>
      ) : (
        // ── LISTADO DE ARTÍCULOS ─────────────────────────────────────────────
        <div>
          {/* Header */}
          <div style={{ marginBottom: 40, position: 'relative' }}>
            <button 
              onClick={onClose}
              style={{
                position: 'absolute', right: 0, top: 0, background: 'rgba(255,255,255,0.05)',
                border: '1px solid rgba(255,255,255,0.1)', borderRadius: 12, width: 36, height: 36,
                display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', cursor: 'pointer',
              }}
            >
              ✕
            </button>
            <span style={{ background: 'rgba(34,197,94,0.1)', color: '#4ade80', padding: '4px 14px', borderRadius: 99, fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.1em', border: '1px solid rgba(34,197,94,0.2)' }}>
              {texts.newsAndArticles || 'NEWS & ARTICLES'}
            </span>
            <h1 style={{ fontSize: 36, fontWeight: 900, marginTop: 14, marginBottom: 8, color: '#fff' }}>
              {texts.title}
            </h1>
            <p style={{ color: 'rgba(255,255,255,0.5)', fontSize: 15, maxWidth: 600, lineHeight: 1.5 }}>
              {texts.subtitle}
            </p>
          </div>

          {posts.length === 0 ? (
            <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px dashed rgba(255,255,255,0.1)', padding: '48px 24px', borderRadius: 20, textAlign: 'center', color: 'rgba(255,255,255,0.4)' }}>
              <BookOpen size={40} style={{ margin: '0 auto 16px', opacity: 0.5 }} />
              <p>{texts.noPosts}</p>
            </div>
          ) : (
            <div className="blog-grid">
              {posts.map(p => (
                <div key={p.id} className="blog-card" onClick={() => handlePostClick(p.slug)}>
                  <div className="blog-img-container">
                    {p.imageUrl ? (
                      <img src={p.imageUrl} alt={p.imageAlt || p.title} className="blog-img" />
                    ) : (
                      <div style={{ width: '100%', height: '100%', background: 'linear-gradient(135deg, rgba(34,197,94,0.15), rgba(34,197,94,0.02))' }} />
                    )}
                  </div>
                  <div className="blog-content">
                    <div className="blog-date">
                      <Calendar size={12} />
                      {p.createdAt?.toDate ? p.createdAt.toDate().toLocaleDateString() : new Date().toLocaleDateString()}
                    </div>
                    <h3 className="blog-title">{p.title}</h3>
                    <p className="blog-desc">
                      {p.summary || (p.content ? p.content.slice(0, 100) + '...' : '')}
                    </p>
                    <span className="blog-readmore">
                      {texts.readMore}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
