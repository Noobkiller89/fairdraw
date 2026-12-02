import React, { useEffect, useRef, useState } from 'react';
import { db } from '../firebase.js';
import { collection, query, where, orderBy, getDocs, limit } from 'firebase/firestore';
import { useTranslation } from '../i18n.jsx';
import { ChevronDown, X } from 'lucide-react';
import './LandingPage.css';

import LanguageSelectorDropdown from './LanguageSelectorDropdown.jsx';


// ── Hook para Scroll Reveal ──────────────────────────────────────────────────
const useReveal = (deps = []) => {
  useEffect(() => {
    const observer = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('active');
        }
      });
    }, { threshold: 0.1 });

    document.querySelectorAll('.reveal').forEach(el => observer.observe(el));
    return () => observer.disconnect();
  }, deps);
};

// ── Contenido ────────────────────────────────────────────────────────────────
const CONTENT = {
  es: {
    hero: {
      tag: 'Sorteos 100% Transparentes',
      h1a: 'Elegí el ganador de tu sorteo en',
      h1b: 'Instagram y TikTok con IA',
      sub: 'FairDraw extrae todos los comentarios de tu publicación y usa Inteligencia Artificial para elegir al ganador más justo. Sin trampas, con certificado verificable.',
      cta: 'Entrar con Google',
    },
    how: {
      tag: 'Cómo funciona',
      h2: 'Tu sorteo en 3 pasos simples',
      steps: [
        { icon: '🔗', h3: '1. Pegá el link', p: 'Copia la URL de tu post de Instagram o TikTok y pégala en FairDraw. Extraemos automáticamente hasta 50,000 comentarios.' },
        { icon: '🤖', h3: '2. Activá la IA', p: 'La Inteligencia Artificial de FairDraw AI analiza cada comentario según tu criterio: el más gracioso, el más creativo, el que más @menciones tiene.' },
        { icon: '🏆', h3: '3. Anunciá al ganador', p: 'Compartí el certificado oficial de sorteo con tu audiencia. Cada resultado incluye el motivo de la elección y es 100% verificable.' },
      ],
    },
    features: {
      tag: 'Funcionalidades',
      h2: 'La herramienta de sorteos más completa',
      items: [
        { icon: '🧠', h3: 'Sorteo con IA', p: 'FairDraw AI analiza los comentarios y elige al ganador más relevante según tu criterio personalizado.' },
        { icon: '🎰', h3: 'Sorteo aleatorio justo', p: 'Algoritmo de selección aleatoria certificada. Podés filtrar por @menciones, palabras clave y comentarios únicos.' },
        { icon: '📜', h3: 'Certificado oficial', p: 'Cada sorteo genera un certificado verificable con fecha, URL y lista de participantes.' },
        { icon: '🔒', h3: 'Sin acceso a tu cuenta', p: 'Solo necesitamos la URL pública. Nunca pedimos tu contraseña de Instagram o TikTok.' },
        { icon: '⚡', h3: 'Hasta 50,000 comentarios', p: 'Extrae comentarios masivos de publicaciones virales. Soporta reels, TikToks y posts regulares.' },
        { icon: '🌐', h3: '5 idiomas', p: 'Disponible en Español, Inglés, Portugués, Ruso y Árabe. La IA responde en el idioma que elijas.' },
      ],
    },
    faq: {
      tag: 'FAQ',
      h2: 'Preguntas frecuentes',
      items: [
        { q: '¿Cómo hago un sorteo en Instagram de forma transparente?', a: 'Con FairDraw, pegás el link de tu post, la herramienta extrae todos los comentarios y elige al ganador de forma aleatoria o con IA. El resultado incluye un certificado verificable que podés mostrar a tu audiencia.' },
        { q: '¿Funciona con TikTok?', a: 'Sí. FairDraw soporta posts de Instagram (reels, fotos) y videos de TikTok. Solo necesitás la URL pública del video o publicación.' },
        { q: '¿Qué significa sorteo con IA?', a: 'En lugar de elegir al azar, la Inteligencia Artificial analiza el contenido de cada comentario y selecciona al ganador según tu criterio: el comentario más gracioso, el más creativo, el que mejor respondió a tu pregunta.' },
        { q: '¿Necesito la contraseña de Instagram?', a: 'No. FairDraw accede solo a los comentarios públicos de tu publicación. Nunca solicitamos credenciales de tu cuenta de Instagram o TikTok.' },
        { q: '¿Cuál es el costo de los sorteos?', a: 'Con tu suscripción activa (desde $3/mes para el Plan Basic), tenés 1 sorteo estándar (al azar) diario incluido. Sorteos adicionales o aquellos que superen el límite de comentarios de tu plan consumen diamantes. Los sorteos con IA consumen diamantes (de 1 a 22 💎) según el volumen del post.' },
      ],
    },
    blogSection: {
      tag: 'Blog Oficial',
      h2: 'Últimas guías y noticias',
      p: 'Aprende cómo hacer sorteos transparentes, trucos de crecimiento en Instagram y TikTok, y cómo sacar el máximo provecho de la Inteligencia Artificial.',
      cta: 'Ir al Blog →',
    },
    footer: {
      tagline: 'Sorteos transparentes para creadores de contenido. FairDraw (también buscado como Fair Draw o Fair Draw App) es la herramienta de comment picker definitiva.',
      rights: '© 2025 FairDraw. Todos los derechos reservados.',
    },
  },
  en: {
    hero: {
      tag: '100% Fair Giveaways',
      h1a: 'Pick your Instagram & TikTok',
      h1b: 'giveaway winner with AI',
      sub: 'FairDraw extracts all comments from your post and uses FairDraw AI AI to pick the most deserving winner. Transparent, verifiable, and fraud-proof.',
      cta: 'Login with Google',
    },
    how: {
      tag: 'How it works',
      h2: 'Run your giveaway in 3 simple steps',
      steps: [
        { icon: '🔗', h3: '1. Paste the link', p: 'Copy the URL of your Instagram or TikTok post and paste it into FairDraw. We extract up to 50,000 comments.' },
        { icon: '🤖', h3: '2. Enable AI', p: "FairDraw AI AI analyzes every comment based on your custom criteria: the funniest, most creative, or the most unique." },
        { icon: '🏆', h3: '3. Announce the winner', p: 'Share the official giveaway certificate with your audience. Fully verifiable and professional.' },
      ],
    },
    features: {
      tag: 'Features',
      h2: 'The most complete social raffle tool',
      items: [
        { icon: '🧠', h3: 'AI-powered selection', p: 'FairDraw AI analyzes comments and picks the most relevant winner based on your custom prompt.' },
        { icon: '🎰', h3: 'Fair random draw', p: 'Certified random selection algorithm. Filter by @mentions, keywords, and unique comments.' },
        { icon: '📜', h3: 'Official certificate', p: 'Every giveaway generates a verifiable certificate with date, URL, and participant list.' },
        { icon: '🔒', h3: 'No account access', p: 'We only need the public URL. We never ask for your Instagram or TikTok password.' },
        { icon: '⚡', h3: 'Up to 50,000 comments', p: 'Extract massive comment pools from viral posts. Supports reels, TikToks, and posts.' },
        { icon: '🌐', h3: '5 languages', p: 'Available in Spanish, English, Portuguese, Russian, and Arabic.' },
      ],
    },
    faq: {
      tag: 'FAQ',
      h2: 'Frequently Asked Questions',
      items: [
        { q: 'How do I run a transparent Instagram giveaway?', a: 'With FairDraw, paste your post link, the tool extracts all comments and picks a winner randomly or with AI. The result includes a verifiable certificate.' },
        { q: 'Does it work with TikTok?', a: 'Yes. FairDraw supports Instagram and TikTok. You just need the public URL of the video or post.' },
        { q: 'What is an AI giveaway?', a: 'Instead of random selection, AI analyzes each comment and selects the winner based on your criteria (e.g. funniest or most creative).' },
        { q: 'Do I need my Instagram password?', a: "No. FairDraw only accesses public comments. We never ask for your credentials." },
        { q: 'How much does it cost?', a: 'With an active subscription (starting at $3/mo for the Basic Plan), you get 1 standard (random) draw daily included. Additional draws or draws exceeding your plan\'s comment limit consume diamonds. AI draws consume diamonds (from 1 to 22 💎) based on the post comment volume.' },
      ],
    },
    blogSection: {
      tag: 'Official Blog',
      h2: 'Latest guides & news',
      p: 'Learn how to run transparent giveaways, growth hacks for Instagram & TikTok, and how to make the most out of AI.',
      cta: 'Go to Blog →',
    },
    footer: {
      tagline: 'Transparent giveaways for creators. FairDraw (also searched as Fair Draw or Fair Draw App) is the ultimate comment picker tool.',
      rights: '© 2025 FairDraw. All rights reserved.',
    },
  },
  pt: {
    hero: {
      tag: 'Sorteios 100% Transparentes',
      h1a: 'Escolha o vencedor do seu sorteio no',
      h1b: 'Instagram e TikTok com IA',
      sub: 'FairDraw extrai todos os comentários da sua publicação e usa Inteligência Artificial para escolher o vencedor mais justo. Sem trapaças, com certificado verificável.',
      cta: 'Entrar com o Google',
    },
    how: {
      tag: 'Como funciona',
      h2: 'Seu sorteio em 3 passos simples',
      steps: [
        { icon: '🔗', h3: '1. Cole o link', p: 'Copie a URL do seu post do Instagram ou TikTok e cole no FairDraw. Extraímos automaticamente até 50.000 comentários.' },
        { icon: '🤖', h3: '2. Ative a IA', p: 'A Inteligência Artificial do FairDraw analisa cada comentário segundo o seu critério: o mais engraçado, o mais criativo, o que tem mais @menções.' },
        { icon: '🏆', h3: '3. Anuncie o vencedor', p: 'Compartilhe o certificado oficial do sorteio com a sua audiência. Cada resultado inclui o motivo da escolha e é 100% verificável.' },
      ],
    },
    features: {
      tag: 'Funcionalidades',
      h2: 'A ferramenta de sorteios mais completa',
      items: [
        { icon: '🧠', h3: 'Sorteio com IA', p: 'A IA do FairDraw analisa os comentários e escolhe o vencedor mais relevante de acordo com o seu critério personalizado.' },
        { icon: '🎰', h3: 'Sorteio aleatório justo', p: 'Algoritmo de seleção aleatória certificada. Você pode filtrar por @menções, palavras-chave e comentários únicos.' },
        { icon: '📜', h3: 'Certificado oficial', p: 'Cada sorteio gera um certificado verificável com data, URL e lista de participantes.' },
        { icon: '🔒', h3: 'Sem acesso à sua conta', p: 'Apenas precisamos da URL pública. Nunca pedimos a sua senha do Instagram ou TikTok.' },
        { icon: '⚡', h3: 'Até 50.000 comentários', p: 'Extraia comentários em massa de publicações virais. Suporta reels, TikToks e posts normais.' },
        { icon: '🌐', h3: '5 idiomas', p: 'Disponível em Espanhol, Inglês, Português, Russo e Árabe. A IA responde no idioma que você escolher.' },
      ],
    },
    faq: {
      tag: 'FAQ',
      h2: 'Perguntas frequentes',
      items: [
        { q: 'Como faço um sorteio no Instagram de forma transparente?', a: 'Com o FairDraw, você cola o link do seu post, a ferramenta extrai todos os comentários e escolhe o vencedor de forma aleatória ou com IA. O resultado inclui um certificado verificável para mostrar à sua audiência.' },
        { q: 'Funciona com o TikTok?', a: 'Sim. O FairDraw suporta posts do Instagram (reels, fotos) e vídeos do TikTok. Você só precisa da URL pública do vídeo ou publicação.' },
        { q: 'O que significa sorteio com IA?', a: 'Em vez de escolher ao azar, a Inteligência Artificial analisa o conteúdo de cada comentário e seleciona o vencedor de acordo com o seu critério: o mais engraçado, o mais criativo, o que respondeu melhor à sua pergunta.' },
        { q: 'Preciso da senha do Instagram?', a: 'Não. O FairDraw acessa apenas os comentários públicos do seu post. Nunca solicitamos credenciais da sua conta do Instagram ou TikTok.' },
        { q: 'Qual é o custo dos sorteios?', a: 'Com a sua assinatura ativa (a partir de $3/mês para o Plano Basic), você tem 1 sorteio padrão (aleatório) diário incluído. Sorteios adicionais ou que superem o limite de comentários do seu plano consomem diamantes. Sorteios com IA consomem diamantes (de 1 a 22 💎) com base no volume.' },
      ],
    },
    blogSection: {
      tag: 'Blog Oficial',
      h2: 'Guias e notícias recentes',
      p: 'Aprenda a realizar sorteios transparentes, truques de crescimento no Instagram e TikTok, e como aproveitar ao máximo a IA.',
      cta: 'Ir para o Blog →',
    },
    footer: {
      tagline: 'Sorteios transparentes para criadores de conteúdo. FairDraw (também buscado como Fair Draw ou Fair Draw App) é o comment picker definitivo.',
      rights: '© 2025 FairDraw. Todos os direitos reservados.',
    },
  },
  ru: {
    hero: {
      tag: '100% прозрачные розыгрыши',
      h1a: 'Выберите победителя вашего розыгрыша в',
      h1b: 'Instagram и TikTok с помощью ИИ',
      sub: 'FairDraw импортирует все комментарии к вашему посту и использует искусственный интеллект для выбора самого справедливого победителя. Без обмана, с проверяемым сертификатом.',
      cta: 'Войти через Google',
    },
    how: {
      tag: 'Как это работает',
      h2: 'Ваш розыгрыш за 3 простых шага',
      steps: [
        { icon: '🔗', h3: '1. Вставьте ссылку', p: 'Скопируйте URL вашего поста в Instagram или TikTok и вставьте его в FairDraw. Мы автоматически извлечем до 50 000 комментариев.' },
        { icon: '🤖', h3: '2. Активируйте ИИ', p: 'Искусственный интеллект FairDraw анализирует каждый комментарий по вашему критерию: самый смешной, самый креативный или с наибольшим количеством упоминаний.' },
        { icon: '🏆', h3: '3. Объявите победителя', p: 'Поделитесь официальным сертификатом розыгрыша со своей аудиторией. Каждый результат содержит обоснование выбора и на 100% проверяем.' },
      ],
    },
    features: {
      tag: 'Возможности',
      h2: 'Самый полный инструмент для розыгрышей',
      items: [
        { icon: '🧠', h3: 'Розыгрыш с ИИ', p: 'ИИ FairDraw анализирует комментарии и выбирает наиболее подходящего победителя в соответствии с вашими критериями.' },
        { icon: '🎰', h3: 'Честный случайный выбор', p: 'Сертифицированный алгоритм случайного выбора. Вы можете фильтровать по упоминаниям, ключевым словам и уникальным комментариям.' },
        { icon: '📜', h3: 'Официальный сертификат', p: 'Каждый розыгрыш генерирует проверяемый сертификат с датой, URL и списком участников.' },
        { icon: '🔒', h3: 'Без доступа к аккаунту', p: 'Нам нужен только публичный URL. Мы никогда не запрашиваем ваш пароль от Instagram или TikTok.' },
        { icon: '⚡', h3: 'До 50 000 комментариев', p: 'Извлечение огромного количества комментариев из вирусных постов. Поддерживает reels, TikTok-видео и обычные публикации.' },
        { icon: '🌐', h3: '5 языков', p: 'Доступно на испанском, английском, португальском, русском и арабском языках. ИИ отвечает на выбранном вами языке.' },
      ],
    },
    faq: {
      tag: 'FAQ',
      h2: 'Часто задаваемые вопросы',
      items: [
        { q: 'Как провести прозрачный розыгрыш в Instagram?', a: 'С FairDraw вы вставляете ссылку на свой пост, система извлекает все комментарии и выбирает победителя случайно или с помощью ИИ. Результат включает проверяемый сертификат, который можно показать аудитории.' },
        { q: 'Работает ли это с TikTok?', a: 'Да. FairDraw поддерживает публикации в Instagram (reels, фото) и видео в TikTok. Вам нужна только публичная ссылка.' },
        { q: 'Что значит розыгрыш с ИИ?', a: 'Вместо случайного выбора искусственный интеллект анализирует текст каждого комментария и выбирает победителя по вашему запросу: самый смешной, самый творческий или тот, кто лучше всех ответил на вопрос.' },
        { q: 'Нужен ли мне пароль от Instagram?', a: 'Нет. FairDraw обращается только к публичным комментариям. Мы никогда не просим ваши учетные данные.' },
        { q: 'Какова стоимость розыгрышей?', a: 'С активной подпиской (от $3/мес за тариф Basic) вам доступен 1 стандартный розыгрыш в день. Дополнительные розыгрыши или розыгрыши, превышающие лимит комментариев вашего тарифа, расходуют бриллианты. Розыгрыши с ИИ расходуют бриллианты (от 1 до 22 💎) в зависимости от объема.' },
      ],
    },
    blogSection: {
      tag: 'Официальный блог',
      h2: 'Последние руководства и новости',
      p: 'Узнайте, как проводить честные розыгрыши, секреты продвижения в Instagram и TikTok и как эффективно использовать ИИ.',
      cta: 'Перейти в блог →',
    },
    footer: {
      tagline: 'Прозрачные розыгрыши для авторов контента. FairDraw (также ищут как Fair Draw или Fair Draw App) — это идеальный рандомайзер комментариев.',
      rights: '© 2025 FairDraw. Все права защищены.',
    },
  },
  ar: {
    hero: {
      tag: 'سحوبات عادلة 100%',
      h1a: 'اختر الفائز في سحبك على',
      h1b: 'إنستغرام وتيك توك بالذكاء الاصطناعي',
      sub: 'يقوم FairDraw باستخراج جميع التعليقات من منشورك ويستخدم الذكاء الاصطناعي لاختيار الفائز الأكثر استحقاقاً. بدون تلاعب، مع شهادة قابلة للتحقق.',
      cta: 'الدخول باستخدام Google',
    },
    how: {
      tag: 'كيف يعمل',
      h2: 'سحبك في 3 خطوات بسيطة',
      steps: [
        { icon: '🔗', h3: '1. الصق الرابط', p: 'انسخ رابط منشورك على إنستغرام أو تيك توك والصقه في FairDraw. سنقوم باستخراج ما يصل إلى 50,000 تعليق تلقائياً.' },
        { icon: '🤖', h3: '2. فعّل الذكاء الاصطناعي', p: 'يقوم الذكاء الاصطناعي بتحليل كل تعليق وفقاً لمعاييرك: الأكثر طرافة، الأكثر إبداعاً، أو الذي يحتوي على أكبر عدد من الإشارات (@mention).' },
        { icon: '🏆', h3: '3. أعلن الفائز', p: 'شارك شهادة السحب الرسمية مع جمهورك. تتضمن كل نتيجة سبب الاختيار وهي قابلة للتحقق بنسبة 100%.' },
      ],
    },
    features: {
      tag: 'الميزات',
      h2: 'الأداة الأكثر تكاملاً لإجراء السحوبات',
      items: [
        { icon: '🧠', h3: 'سحب بالذكاء الاصطناعي', p: 'يقوم الذكاء الاصطناعي بتحليل التعليقات واختيار الفائز الأكثر ملاءمة وفقاً لمعاييرك المخصصة.' },
        { icon: '🎰', h3: 'سحب عشوائي عادل', p: 'خوارزمية اختيار عشوائي معتمدة. يمكنك التصفية حسب الإشارات، الكلمات المفتاحية، والتعليقات الفريدة.' },
        { icon: '📜', h3: 'شهادة رسمية', p: 'ينتج عن كل سحب شهادة قابلة للتحقق تحتوي على التاريخ، الرابط، وقائمة المشاركين.' },
        { icon: '🔒', h3: 'بدون الوصول لحسابك', p: 'نحتاج فقط إلى الرابط العام. لا نطلب أبداً كلمة مرور حسابك على إنستغرام أو تيك توك.' },
        { icon: '⚡', h3: 'حتى 50,000 تعليق', p: 'استخراج كميات هائلة من التعليقات للمنشورات الشائعة. يدعم المقاطع القصيرة (Reels)، مقاطع تيك توك، والمنشورات العادية.' },
        { icon: '🌐', h3: '5 لغات', p: 'متاح باللغات الإسبانية، الإنجليزية، البرتغالية، الروسية، والعربية. يجيب الذكاء الاصطناعي باللغة التي تختارها.' },
      ],
    },
    faq: {
      tag: 'الأسئلة الشائعة',
      h2: 'الأسئلة الشائعة',
      items: [
        { q: 'كيف يمكنني إجراء سحب شفاف على إنستغرام؟', a: 'باستخدام FairDraw، تقوم بلصق رابط منشورك، وتقوم الأداة باستخراج جميع التعليقات واختيار الفائز عشوائياً أو بالذكاء الاصطناعي. تتضمن النتيجة شهادة قابلة للتحقق لعرضها لجمهورك.' },
        { q: 'هل يعمل مع تيك توك؟', a: 'نعم. يدعم FairDraw منشورات إنستغرام (Reels، الصور) ومقاطع فيديو تيك توك. تحتاج فقط إلى الرابط العام للمقطع أو المنشور.' },
        { q: 'ماذا يعني السحب بالذكاء الاصطناعي؟', a: 'بدلاً من الاختيار العشوائي، يقوم الذكاء الاصطناعي بتحليل نص كل تعليق واختيار الفائز بناءً على معاييرك: التعليق الأكثر طرافة، الأكثر إبداعاً، أو الذي قدم أفضل إجابة على سؤالك.' },
        { q: 'هل أحتاج إلى كلمة مرور حساب إنستغرام الخاص بي؟', a: 'لا. لا يصل FairDraw إلا إلى التعليقات العامة لمنشورك. لا نطلب أبداً بيانات اعتماد حسابك على إنستغرام أو تيك توك.' },
        { q: 'ما هي تكلفة السحوبات؟', a: 'مع اشتрак نشط (يبدأ من 3 دولارات شهرياً لخطة Basic)، يتضمن اشتراكك سحبًا قياسيًا واحدًا يوميًا. تستهلك السحوبات الإضافية أو التي تتجاوز حد التعليقات الخاص بخطتك الماس. تستهلك سحوبات الذكاء الاصطناعي الماس (من 1 إلى 22 💎) بناءً على حجم منشورك.' },
      ],
    },
    blogSection: {
      tag: 'المدونة الرسمية',
      h2: 'آخر الأخبار والأدلة',
      p: 'تعرف على كيفية إجراء سحوبات شفافة، وحيل النمو على إنستغرام وتيك توك، وكيفية الاستفادة القصوى من الذكاء الاصطناعي.',
      cta: 'الانتقال إلى المدونة ←',
    },
    footer: {
      tagline: 'سحوبات شفافة لصانعي المحتوى. FairDraw (المعروف أيضاً باسم Fair Draw أو Fair Draw App) هو أداة سحب التعليقات المثالية.',
      rights: '© 2025 FairDraw. جميع الحقوق محفوظة.',
    },
  },
};

const getContent = (lang) => CONTENT[lang] || CONTENT.es;

const getBlogUrl = () => {
  return '/blog';
};

export default function SEOLandingPage({ onLogin, onLoginApple, onOpenTestModal, isLoading, lang, setLang, error, onErrorClose }) {
  const c = getContent(lang);
  const { t } = useTranslation();
  const [latestPosts, setLatestPosts] = useState([]);
  const [openFaq, setOpenFaq] = React.useState(null);
  const [url, setUrl] = React.useState('');
  const [platform, setPlatform] = React.useState(null);
  const [selectedRange, setSelectedRange] = React.useState('30k');

  const path = typeof window !== 'undefined' ? window.location.pathname.toLowerCase() : '';
  const isInstagramPath = path.includes('instagram');
  const isTiktokPath = path.includes('tiktok');

  let h1a = c.hero.h1a;
  let h1b = c.hero.h1b;
  let sub = c.hero.sub;

  if (isInstagramPath) {
    const igH1a = {
      es: 'Elegí el ganador de tu sorteo en',
      en: 'Pick your',
      pt: 'Escolha o vencedor do seu sorteio no',
      ru: 'Выберите победителя вашего розыгрыша в',
      ar: 'اختر الفائز في سحبك على'
    };
    const igH1b = {
      es: 'Instagram con IA',
      en: 'Instagram giveaway winner with AI',
      pt: 'Instagram com IA',
      ru: 'Instagram с помощью ИИ',
      ar: 'إنستغرام بالذكاء الاصطناعي'
    };
    const igSub = {
      es: 'FairDraw extrae todos los comentarios de tu publicación de Instagram y usa Inteligencia Artificial para elegir al ganador más justo. Sin trampas, con certificado verificable.',
      en: 'FairDraw extracts all comments from your Instagram post and uses AI to pick the most deserving winner. Transparent, verifiable, and fraud-proof.',
      pt: 'FairDraw extrai todos os comentários da sua publicação do Instagram e usa Inteligência Artificial para escolher o vencedor mais justo. Sem trapaças, com certificado verificável.',
      ru: 'FairDraw импортирует все комментарии к вашему посту в Instagram и использует искусственный интеллект для выбора самого справедливого победителя. Без обмана, с проверяемым сертификатом.',
      ar: 'يقوم FairDraw باستخراج جميع التعليقات من منشورك على إنستغرام ويستخدم الذكاء الاصطناعي لاختيار الفائز الأكثر استحقاقاً. بدون تلاعب، مع شهادة قابلة للتحقق.'
    };
    h1a = igH1a[lang] || igH1a.es;
    h1b = igH1b[lang] || igH1b.es;
    sub = igSub[lang] || igSub.es;
  } else if (isTiktokPath) {
    const ttH1a = {
      es: 'Elegí el ganador de tu sorteo en',
      en: 'Pick your',
      pt: 'Escolha o vencedor do seu sorteio no',
      ru: 'Выберите победителя вашего розыгрыша в',
      ar: 'اختر الفائز في سحبك على'
    };
    const ttH1b = {
      es: 'TikTok con IA',
      en: 'TikTok giveaway winner with AI',
      pt: 'TikTok com IA',
      ru: 'TikTok с помощью ИИ',
      ar: 'تيك توك بالذكاء الاصطناعي'
    };
    const ttSub = {
      es: 'FairDraw extrae todos los comentarios de tu publicación de TikTok y usa Inteligencia Artificial para elegir al ganador más justo. Sin trampas, con certificado verificable.',
      en: 'FairDraw extracts all comments from your TikTok post and uses AI to pick the most deserving winner. Transparent, verifiable, and fraud-proof.',
      pt: 'FairDraw extrai todos os comentários da sua publicação do TikTok e usa Inteligência Artificial para escolher o vencedor mais justo. Sem trapaças, com certificado verificável.',
      ru: 'FairDraw импортирует все комментарии к вашему посту в TikTok и использует искусственный интеллект для выбора самого справедливого победителя. Без обмана, с проверяемым сертификатом.',
      ar: 'يقوم FairDraw باستخراج جميع التعليقات من منشورك على تيك توك ويستخدم الذكاء الاصطناعي لاختيار الفائز الأكثر استحقاقاً. بدون تلاعب، مع شهادة قابلة للتحقق.'
    };
    h1a = ttH1a[lang] || ttH1a.es;
    h1b = ttH1b[lang] || ttH1b.es;
    sub = ttSub[lang] || ttSub.es;
  }

  useReveal([latestPosts]);

  const handleBlogClick = (e) => {
    e.preventDefault();
    window.history.pushState({}, '', '/blog');
    window.dispatchEvent(new Event('popstate'));
  };

  useEffect(() => {
    let isMounted = true;
    async function fetchLatestPosts() {
      try {
        const blogRef = collection(db, 'blog');
        const q = query(
          blogRef,
          where('language', '==', lang),
          where('status', '==', 'published'),
          limit(20)
        );
        const querySnap = await getDocs(q);
        if (isMounted) {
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
          setLatestPosts(fetched.slice(0, 3));
        }
      } catch (err) {
        console.warn('Error fetching landing latest posts:', err);
      }
    }
    fetchLatestPosts();
    return () => { isMounted = false; };
  }, [lang]);

  const handlePostClick = (slug, e) => {
    e.preventDefault();
    const prefix = lang === 'es' ? '' : `/${lang}`;
    window.history.pushState({}, '', `${prefix}/blog/${slug}`);
    window.dispatchEvent(new Event('popstate'));
  };

  React.useEffect(() => {
    const detect = (val) => {
      const low = val.toLowerCase();
      if (low.includes('instagram.com')) return 'instagram';
      if (low.includes('tiktok.com')) return 'tiktok';
      return null;
    };
    setPlatform(detect(url));
  }, [url]);

  const isLoginDisabled = isLoading;

  return (
    <div className="landing-wrapper">
      {/* ── Background Blobs ── */}
      <div className="aurora-bg">
        <div className="aurora-blob blob-1"></div>
        <div className="aurora-blob blob-2"></div>
        <div className="aurora-blob blob-3"></div>
      </div>

      {/* ── NAV ── */}
      <nav className="landing-nav" style={{
        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        padding: '16px 32px', position: 'sticky', top: 0, zIndex: 100,
      }}>
        <a href="/" style={{ display:'flex', alignItems:'center', gap:10, textDecoration:'none' }}>
          <img src="/favicon.png" alt="FairDraw" width={32} height={32} />
          <span style={{ fontWeight:900, fontSize:20, color:'#fff', fontStyle:'italic', textTransform:'uppercase' }}>FairDraw</span>
        </a>
        <div style={{ display:'flex', gap:14, alignItems:'center' }}>
          <button
            type="button"
            onClick={onOpenTestModal}
            className="hover-scale"
            style={{
              background: 'linear-gradient(135deg, #ec4899, #8b5cf6)',
              border: 'none',
              borderRadius: 99,
              padding: '6px 14px',
              color: '#fff',
              fontSize: 12,
              fontWeight: 800,
              cursor: 'pointer',
              boxShadow: '0 0 16px rgba(236,72,153,0.4)',
              display: 'flex',
              alignItems: 'center',
              gap: 6
            }}
          >
            <span>⚡</span>
            <span>Probar Animaciones</span>
          </button>
          <a href="/blog" onClick={handleBlogClick} style={{ color: 'rgba(255,255,255,0.8)', textDecoration: 'none', fontSize: 13, fontWeight: 700, transition: '0.2s' }} onMouseOver={e => e.currentTarget.style.color = '#fff'} onMouseOut={e => e.currentTarget.style.color = 'rgba(255,255,255,0.8)'}>{t('nav.blog') || 'Blog'}</a>
          <LanguageSelectorDropdown currentLang={lang} onChange={setLang} />
        </div>
      </nav>

      <div style={{ position: 'relative', zIndex: 1 }}>
        {/* ── HERO ── */}
        <header style={{ maxWidth: 1000, margin: '0 auto', padding: '90px 24px 80px', textAlign:'center' }}>
          {error && (
            <div style={{
              background: 'rgba(239, 68, 68, 0.15)',
              border: '1px solid rgba(239, 68, 68, 0.3)',
              color: '#f87171',
              padding: '16px 24px',
              borderRadius: '16px',
              fontSize: '14px',
              fontWeight: 600,
              maxWidth: '360px',
              margin: '0 auto 32px auto',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              textAlign: 'start',
              backdropFilter: 'blur(10px)'
            }}>
              <span>{error}</span>
              <button 
                onClick={onErrorClose}
                style={{ background: 'none', border: 'none', color: '#f87171', cursor: 'pointer', padding: 0, display: 'flex', alignItems: 'center' }}
              >
                <X size={18} />
              </button>
            </div>
          )}
          <div className="reveal" style={{ display: 'flex', justifyContent: 'center', marginBottom: 28 }}>
            <img 
              src="/favicon.png" 
              alt="FairDraw Logo" 
              style={{ 
                width: '220px', 
                height: '220px', 
                objectFit: 'contain', 
                filter: 'drop-shadow(0 15px 35px rgba(34,197,94,0.35))' 
              }} 
            />
          </div>
          <div className="reveal" style={{ marginBottom: 16 }}>
            <span style={{ background: 'rgba(34,197,94,0.1)', color: '#4ade80', padding: '4px 14px', borderRadius: 99, fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.1em', border: '1px solid rgba(34,197,94,0.2)' }}>
              {c.hero.tag}
            </span>
          </div>
          <h1 className="hero-title reveal reveal-delay-1" style={{ fontSize:'clamp(2.5rem, 8vw, 5rem)', fontWeight: 900, margin:'24px 0', letterSpacing: '-0.04em' }}>
            {h1a}<br />
            <span style={{ background:'linear-gradient(135deg,#4ade80,#22d3ee)', WebkitBackgroundClip:'text', WebkitTextFillColor:'transparent' }}>
              {h1b}
            </span>
          </h1>
          <p className="reveal reveal-delay-2" style={{ color: 'rgba(255,255,255,0.5)', fontSize: '1.2rem', maxWidth: 600, margin: '0 auto 48px', lineHeight: 1.6 }}>
            {sub}
          </p>
          <div className="reveal reveal-delay-3" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '16px', maxWidth: '520px', margin: '0 auto', width: '100%' }}>
            
            {/* Input URL for direct extraction */}
            <div style={{ position: 'relative', width: '100%' }}>
              <input
                type="text"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder={
                  isInstagramPath
                    ? (lang === 'es' ? 'Pega el enlace de Instagram...' : 'Paste Instagram link...')
                    : isTiktokPath
                      ? (lang === 'es' ? 'Pega el enlace de TikTok...' : 'Paste TikTok link...')
                      : (lang === 'es' ? 'Pega el enlace de Instagram o TikTok...' : 'Paste Instagram or TikTok link...')
                }
                style={{
                  width: '100%',
                  background: 'rgba(0,0,0,0.3)',
                  border: '2px solid rgba(255,255,255,0.1)',
                  padding: platform ? '18px 48px 18px 20px' : '18px 20px',
                  fontSize: '15px',
                  borderRadius: '16px',
                  color: '#fff',
                  outline: 'none',
                  boxSizing: 'border-box',
                  textAlign: 'left'
                }}
              />
              {platform && (
                <div style={{ position: 'absolute', right: 18, top: '50%', transform: 'translateY(-50%)', display: 'flex', alignItems: 'center', fontSize: 18 }}>
                  {platform === 'instagram' ? '📸' : '🎵'}
                </div>
              )}
            </div>

            {/* Dynamic Cost Estimator Widget */}
            {(() => {
                const ranges = [
                    { id: '300', label: '< 300', planKey: 'estimator.plan.rookie', std: 1, ai: 1 },
                    { id: '2k', label: '300 - 2k', planKey: 'estimator.plan.player', std: 1, ai: 1 },
                    { id: '5k', label: '2k - 5k', planKey: 'estimator.plan.pro', std: 3, ai: 4 },
                    { id: '15k', label: '5k - 15k', planKey: 'estimator.plan.star', std: 6, ai: 8 },
                    { id: '30k', label: '15k - 30k', planKey: 'estimator.plan.legend', std: 10, ai: 15 },
                    { id: '50k', label: '30k - 50k', planKey: 'estimator.plan.legend', std: 15, ai: 22 },
                    { id: 'over50k', label: '> 50k', planKey: 'estimator.plan.none', std: 15, ai: 22 }
                ];
                const currentRange = ranges.find(r => r.id === selectedRange) || ranges[4];
                const isNone = currentRange.planKey === 'estimator.plan.none';
                return (
                    <div style={{
                        width: '100%',
                        background: 'linear-gradient(135deg, rgba(255, 255, 255, 0.03) 0%, rgba(255, 255, 255, 0.01) 100%)',
                        backdropFilter: 'blur(16px)',
                        WebkitBackdropFilter: 'blur(16px)',
                        border: '1px solid rgba(255, 255, 255, 0.07)',
                        borderRadius: 24,
                        padding: '24px',
                        textAlign: 'left',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 20,
                        boxSizing: 'border-box',
                        boxShadow: '0 20px 40px rgba(0, 0, 0, 0.4), inset 0 1px 0 rgba(255, 255, 255, 0.05)',
                        position: 'relative',
                        overflow: 'hidden'
                    }}>
                        {/* Glow effect on the background */}
                        <div style={{
                            position: 'absolute',
                            width: '120px',
                            height: '120px',
                            background: isNone ? 'rgba(239, 68, 68, 0.08)' : 'rgba(34, 197, 94, 0.05)',
                            filter: 'blur(50px)',
                            top: '-30px',
                            right: '-30px',
                            borderRadius: '50%',
                            pointerEvents: 'none'
                        }} />

                        {/* Header */}
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                                <div style={{
                                    background: 'linear-gradient(135deg, #22c55e 0%, #10b981 100%)',
                                    borderRadius: 10,
                                    width: 28,
                                    height: 28,
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    boxShadow: '0 4px 12px rgba(34, 197, 94, 0.2)'
                                }}>
                                    <span style={{ fontSize: 13, filter: 'drop-shadow(0 1px 2px rgba(0,0,0,0.3))' }}>📊</span>
                                </div>
                                <span style={{ fontSize: 13, fontWeight: 800, color: 'rgba(255,255,255,0.9)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                                    {t('estimator.title') || 'Calculadora de Sorteos'}
                                </span>
                            </div>
                            
                            <span style={{
                                fontSize: 9,
                                fontWeight: 800,
                                background: 'rgba(255, 255, 255, 0.05)',
                                color: 'rgba(255, 255, 255, 0.5)',
                                padding: '3px 8px',
                                borderRadius: 20,
                                border: '1px solid rgba(255, 255, 255, 0.08)',
                                textTransform: 'uppercase',
                                letterSpacing: '0.05em'
                            }}>
                                API v2
                            </span>
                        </div>

                        {/* Range Pills Selector */}
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                            <span style={{ fontSize: 10, fontWeight: 700, color: 'rgba(255, 255, 255, 0.4)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 2 }}>
                                {lang === 'es' ? 'Selecciona tamaño del sorteo:' : 'Select giveaway size:'}
                            </span>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(85px, 1fr))', gap: 8 }}>
                                {ranges.map((r) => {
                                    const isSelected = selectedRange === r.id;
                                    return (
                                        <button
                                            key={r.id}
                                            type="button"
                                            onClick={() => setSelectedRange(r.id)}
                                            style={{
                                                padding: '8px 4px',
                                                borderRadius: 12,
                                                fontSize: 11,
                                                fontWeight: 800,
                                                border: isSelected 
                                                    ? '1px solid rgba(34, 197, 94, 0.4)' 
                                                    : '1px solid rgba(255, 255, 255, 0.05)',
                                                background: isSelected 
                                                    ? 'linear-gradient(135deg, rgba(34, 197, 94, 0.15) 0%, rgba(16, 185, 129, 0.06) 100%)' 
                                                    : 'rgba(255, 255, 255, 0.02)',
                                                color: isSelected ? '#4ade80' : 'rgba(255, 255, 255, 0.5)',
                                                cursor: 'pointer',
                                                boxShadow: isSelected ? '0 4px 15px rgba(34, 197, 94, 0.1)' : 'none',
                                                transform: isSelected ? 'scale(1.02)' : 'none',
                                                transition: 'all 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
                                                textAlign: 'center'
                                            }}
                                        >
                                            {r.label}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>

                        {/* Cost Display Cards */}
                        {selectedRange === 'over50k' ? (
                            <div style={{
                                background: 'linear-gradient(135deg, rgba(239, 68, 68, 0.08) 0%, rgba(239, 68, 68, 0.02) 100%)',
                                border: '1px solid rgba(239, 68, 68, 0.3)',
                                borderRadius: 16,
                                padding: '24px 20px',
                                textAlign: 'center',
                                color: '#fca5a5',
                                fontWeight: 700,
                                fontSize: 13,
                                lineHeight: 1.6,
                                width: '100%',
                                boxSizing: 'border-box',
                                boxShadow: '0 8px 20px rgba(239, 68, 68, 0.05)',
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: 8
                            }}>
                                <span style={{ fontSize: 24 }}>🏢</span>
                                <span>
                                    {t('estimator.over50k_msg') || 'Sorteo Masivo Detectado. Para extraer más de 50,000 comentarios, el costo es de X diamantes por cada 10,000 comentarios adicionales.'}
                                </span>
                            </div>
                        ) : (
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 12, marginTop: 4 }}>
                                {/* Standard Cost */}
                                <div style={{
                                    background: isNone 
                                        ? 'linear-gradient(135deg, rgba(239, 68, 68, 0.04) 0%, rgba(239, 68, 68, 0.01) 100%)'
                                        : 'linear-gradient(135deg, rgba(34, 197, 94, 0.05) 0%, rgba(16, 185, 129, 0.01) 100%)',
                                    border: isNone 
                                        ? '1px solid rgba(239, 68, 68, 0.15)' 
                                        : '1px solid rgba(34, 197, 94, 0.15)',
                                    borderRadius: 16,
                                    padding: '16px 14px',
                                    textAlign: 'center',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    justifyContent: 'space-between',
                                    minHeight: '135px',
                                    boxSizing: 'border-box',
                                    boxShadow: isNone ? 'none' : '0 8px 20px rgba(34, 197, 94, 0.03)'
                                }}>
                                    <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.4)', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 6 }}>
                                        {t('estimator.standard') || 'Sorteo Estándar'}
                                    </div>
                                    <div style={{ 
                                        fontSize: 20, 
                                        fontWeight: 900, 
                                        color: isNone ? '#fca5a5' : '#4ade80', 
                                        letterSpacing: '-0.02em', 
                                        textShadow: isNone ? 'none' : '0 0 10px rgba(74, 222, 128, 0.2)' 
                                    }}>
                                        {isNone ? t('estimator.standard.only_coins') : (t('estimator.free') || 'INCLUIDO 🌟')}
                                    </div>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: 2, marginTop: 8 }}>
                                        {!isNone && (
                                            <>
                                                <span style={{ fontSize: 10, fontWeight: 800, color: '#e6edf3' }}>
                                                    {t(currentRange.planKey)}
                                                </span>
                                                <span style={{ fontSize: 9, color: 'rgba(255,255,255,0.35)', fontStyle: 'italic', fontWeight: 600 }}>
                                                    {t('estimator.standard.one_daily')}
                                                </span>
                                            </>
                                        )}
                                        <span style={{ 
                                            fontSize: 9, 
                                            fontWeight: 800, 
                                            color: isNone ? '#ff8787' : '#a8ffb2', 
                                            background: isNone ? 'rgba(239, 68, 68, 0.08)' : 'rgba(74, 222, 128, 0.08)', 
                                            border: isNone ? '1px solid rgba(239,68,68,0.1)' : '1px solid rgba(74,222,128,0.1)',
                                            padding: '3px 8px', 
                                            borderRadius: 20, 
                                            alignSelf: 'center', 
                                            marginTop: 6,
                                            textTransform: 'uppercase',
                                            letterSpacing: '0.02em'
                                        }}>
                                            {isNone 
                                                ? t('estimator.standard.cost_label').replace('{count}', currentRange.std)
                                                : t('estimator.standard.extra_label').replace('{count}', currentRange.std)}
                                        </span>
                                    </div>
                                </div>

                                {/* AI Cost */}
                                <div style={{
                                    background: 'linear-gradient(135deg, rgba(167, 139, 250, 0.06) 0%, rgba(124, 58, 237, 0.02) 100%)',
                                    border: '1px solid rgba(167, 139, 250, 0.18)',
                                    borderRadius: 16,
                                    padding: '16px 14px',
                                    textAlign: 'center',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    justifyContent: 'space-between',
                                    minHeight: '135px',
                                    boxSizing: 'border-box',
                                    boxShadow: '0 8px 20px rgba(167, 139, 250, 0.03)'
                                }}>
                                    <div style={{ fontSize: 10, color: '#c084fc', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 6 }}>
                                        {t('estimator.ai') || 'Sorteo con IA'}
                                    </div>
                                    <div style={{ 
                                        fontSize: 22, 
                                        fontWeight: 900, 
                                        color: '#c084fc',
                                        textShadow: '0 0 10px rgba(167, 139, 250, 0.2)' 
                                    }}>
                                        {currentRange.ai} 💎
                                    </div>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: 3, marginTop: 8 }}>
                                        <span style={{ fontSize: 10, fontWeight: 800, color: '#c084fc' }}>
                                            {t('estimator.ai.always_consumes')}
                                        </span>
                                        <span style={{ 
                                            fontSize: 9, 
                                            color: 'rgba(167, 139, 250, 0.6)', 
                                            background: 'rgba(167, 139, 250, 0.08)',
                                            border: '1px solid rgba(167, 139, 250, 0.1)',
                                            padding: '3px 8px', 
                                            borderRadius: 20, 
                                            alignSelf: 'center', 
                                            marginTop: 4,
                                            fontWeight: 700,
                                            textTransform: 'uppercase',
                                            letterSpacing: '0.02em'
                                        }}>
                                            {t('estimator.ai.not_included')}
                                        </span>
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* Footer Separator & Note */}
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 4 }}>
                            <div style={{ height: '1px', background: 'rgba(255,255,255,0.06)' }} />
                            <div style={{ fontSize: 10, color: 'rgba(255, 255, 255, 0.35)', lineHeight: 1.5, display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                                <span style={{ fontSize: 12, filter: 'grayscale(0.3)' }}>💡</span>
                                <div>
                                    <strong style={{ color: 'rgba(255,255,255,0.6)' }}>{t('estimator.note_title') || 'Sorteos Estándar Incluidos'}</strong>: {t('estimator.note_desc') || 'Tu suscripción incluye 1 sorteo estándar diario dentro de tu límite de comentarios sin costo de diamantes. Sorteos adicionales o con IA consumen diamantes.'}
                                </div>
                            </div>
                        </div>
                    </div>
                );
            })()}

            <button 
              onClick={() => {
                if (url.includes('http') && platform) {
                  sessionStorage.setItem('pending_extraction_url', url);
                  sessionStorage.setItem('pending_extraction_platform', platform);
                }
                onLogin();
              }}
              disabled={isLoginDisabled || !url.includes('http') || !platform} 
              className="btn-premium"
              style={{ 
                width: '100%',
                border:'none', borderRadius:16,
                padding:'16px 32px', fontWeight:900, fontSize:16,
                background: (url.includes('http') && platform) ? '#4ade80' : 'rgba(255,255,255,0.05)',
                color: (url.includes('http') && platform) ? '#000' : 'rgba(255,255,255,0.2)',
                boxShadow: (isLoginDisabled || !url.includes('http') || !platform) ? 'none' : '0 10px 40px rgba(34,197,94,0.2)',
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
                opacity: isLoginDisabled ? 0.5 : 1,
                cursor: (url.includes('http') && platform) ? 'pointer' : 'not-allowed',
                transition: 'all 0.2s ease'
              }}
            >
              <span style={{ fontSize: '18px' }}>🚀</span> {t('url.btn.extract') || 'Sincronizar comentarios'}
            </button>

            <div style={{ display: 'flex', alignItems: 'center', width: '100%', margin: '10px 0' }}>
              <div style={{ flex: 1, height: '1px', background: 'rgba(255,255,255,0.1)' }}></div>
              <span style={{ padding: '0 12px', fontSize: '12px', color: 'rgba(255,255,255,0.3)', fontWeight: 600 }}>{lang === 'es' ? 'o inicia sesión directamente' : 'or login directly'}</span>
              <div style={{ flex: 1, height: '1px', background: 'rgba(255,255,255,0.1)' }}></div>
            </div>

            <div style={{ display: 'flex', gap: '12px', width: '100%' }}>
              <button onClick={onLogin} disabled={isLoginDisabled} className="btn-premium"
                style={{ 
                  flex: 1,
                  color:'#000', border:'none', borderRadius:16,
                  padding:'14px 20px', fontWeight:900, fontSize:14,
                  boxShadow: isLoginDisabled ? 'none' : '0 10px 40px rgba(34,197,94,0.1)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
                  opacity: isLoginDisabled ? 0.5 : 1,
                  cursor: isLoginDisabled ? 'not-allowed' : 'pointer',
                  transition: 'all 0.2s ease'
                }}>
                Google
              </button>
              
              <button onClick={onLoginApple} disabled={isLoginDisabled} className="btn-apple"
                style={{
                  flex: 1,
                  background: '#fff',
                  color: '#000',
                  border: '1px solid #000',
                  borderRadius: 16,
                  padding:'14px 20px',
                  fontWeight: 900,
                  fontSize: 14,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  transition: 'all 0.2s ease',
                  boxShadow: '0 10px 40px rgba(255,255,255,0.05)',
                  opacity: isLoginDisabled ? 0.5 : 1,
                  cursor: isLoginDisabled ? 'not-allowed' : 'pointer'
                }}>
                Apple
              </button>
            </div>

            {/* ⚡ Quick Animation Preview Button in Landing Hero */}
            <button
              type="button"
              onClick={onOpenTestModal}
              className="hover-scale pulse-glow"
              style={{
                width: '100%',
                padding: '15px 20px',
                borderRadius: 16,
                background: 'linear-gradient(135deg, rgba(236,72,153,0.18), rgba(139,92,246,0.22))',
                border: '1px solid rgba(236,72,153,0.45)',
                color: '#f472b6',
                fontWeight: 900,
                fontSize: 14,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                boxShadow: '0 4px 20px rgba(236,72,153,0.2)'
              }}
            >
              <span>🎬</span>
              <span>Probar Animaciones de Sorteo (6 Temas + IA + 3D)</span>
            </button>
            
            <div style={{ 
              color: 'rgba(255,255,255,0.3)', 
              fontSize: 13, 
              marginTop: 16, 
              display: 'flex', 
              gap: 16, 
              justifyContent: 'center', 
              flexWrap: 'wrap', 
              width: '100%', 
              maxWidth: '360px' 
            }}>
              <span>{t('landing.features.platforms')}</span>
              <span>{t('landing.features.no_passwords')}</span>
            </div>

            <p style={{ color: 'rgba(255, 255, 255, 0.4)', fontSize: '11px', marginTop: '16px', lineHeight: '1.4', maxWidth: '320px', textAlign: 'center' }}>
              {t('landing.login_consent.text1')}
              <a href="/?page=terms" target="_blank" rel="noreferrer" style={{ color: '#4ade80', textDecoration: 'underline' }}>
                {t('landing.login_consent.terms')}
              </a>
              {t('landing.login_consent.and')}
              <a href="/?page=privacy" target="_blank" rel="noreferrer" style={{ color: '#4ade80', textDecoration: 'underline' }}>
                {t('landing.login_consent.privacy')}
              </a>
              {t('landing.login_consent.text2')}
            </p>
          </div>
        </header>

        {/* ── HOW IT WORKS ── */}
        <section style={{ padding: '100px 24px' }}>
          <div style={{ maxWidth: 1000, margin: '0 auto' }}>
            <h2 className="reveal" style={{ fontSize: '2.5rem', fontWeight: 900, marginBottom: 48, textAlign:'center' }}>{c.how.h2}</h2>
            <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit,minmax(280px,1fr))', gap:32 }}>
              {c.how.steps.map((step, i) => (
                <article key={i} className={`glass-card reveal reveal-delay-${i+1}`} style={{ padding: 40, borderRadius: 24 }}>
                  <div style={{ fontSize:48, marginBottom:24 }}>{step.icon}</div>
                  <h3 style={{ fontSize: '1.4rem', fontWeight: 800, marginBottom: 12 }}>{step.h3}</h3>
                  <p style={{ color: 'rgba(255,255,255,0.5)', lineHeight: 1.7 }}>{step.p}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* ── FEATURES ── */}
        <section style={{ padding: '100px 24px', background: 'rgba(255,255,255,0.01)' }}>
          <div style={{ maxWidth: 1000, margin: '0 auto' }}>
            <h2 className="reveal" style={{ fontSize: '2.5rem', fontWeight: 900, marginBottom: 48, textAlign:'center' }}>{c.features.h2}</h2>
            <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit,minmax(280px,1fr))', gap:24 }}>
              {c.features.items.map((f, i) => (
                <div key={i} className="reveal" style={{ display:'flex', gap:20, padding: 24 }}>
                  <span style={{ fontSize:32 }}>{f.icon}</span>
                  <div>
                    <h3 style={{ fontSize: '1.1rem', fontWeight: 800, marginBottom: 8 }}>{f.h3}</h3>
                    <p style={{ color: 'rgba(255,255,255,0.4)', fontSize: '0.95rem', lineHeight: 1.6 }}>{f.p}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ── BLOG SECTION ── */}
        <section style={{ padding: '100px 24px', background: 'rgba(255,255,255,0.01)' }}>
          <div style={{ maxWidth: 1100, margin: '0 auto', textAlign: 'center' }}>
            <span className="reveal" style={{ background: 'rgba(34,197,94,0.1)', color: '#4ade80', padding: '4px 14px', borderRadius: 99, fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.1em', border: '1px solid rgba(34,197,94,0.2)' }}>
              {c.blogSection?.tag || 'BLOG'}
            </span>
            <h2 className="reveal" style={{ fontSize: '2.5rem', fontWeight: 900, color: '#fff', marginTop: 14, marginBottom: 12 }}>
              {c.blogSection?.h2}
            </h2>
            <p className="reveal" style={{ color: 'rgba(255,255,255,0.5)', fontSize: '1.05rem', maxWidth: 600, lineHeight: 1.6, margin: '0 auto 48px' }}>
              {c.blogSection?.p}
            </p>

            {latestPosts.length > 0 && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 32, marginBottom: 48, textAlign: 'left' }}>
                {latestPosts.map(post => (
                  <a 
                    key={post.id} 
                    href={`/blog/${post.slug}`}
                    onClick={(e) => handlePostClick(post.slug, e)}
                    style={{
                      background: 'rgba(255, 255, 255, 0.02)',
                      border: '1px solid rgba(255, 255, 255, 0.07)',
                      borderRadius: 20,
                      padding: 24,
                      textDecoration: 'none',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 16,
                      transition: 'all 0.3s ease',
                      position: 'relative',
                      overflow: 'hidden'
                    }}
                    className="blog-feed-card"
                  >
                    {post.imageUrl && (
                      <div style={{ width: '100%', height: 160, borderRadius: 12, overflow: 'hidden' }}>
                        <img src={post.imageUrl} alt={post.imageAlt || post.title} style={{ width: '100%', height: '100%', objectFit: 'cover', transition: 'transform 0.5s ease' }} />
                      </div>
                    )}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <span style={{ fontSize: 11, color: 'rgba(255, 255, 255, 0.4)' }}>
                        {post.createdAt?.toDate ? post.createdAt.toDate().toLocaleDateString() : new Date().toLocaleDateString()}
                      </span>
                      <h4 style={{ fontSize: 16, fontWeight: 800, color: '#fff', margin: 0, lineHeight: 1.4 }}>
                        {post.title}
                      </h4>
                      <p style={{ fontSize: 13, color: 'rgba(255, 255, 255, 0.5)', margin: 0, lineHeight: 1.5 }}>
                        {post.summary || (post.content ? post.content.slice(0, 80) + '...' : '')}
                      </p>
                    </div>
                    <span style={{ color: '#22c55e', fontSize: 12, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4, marginTop: 'auto' }}>
                      {lang === 'es' ? 'Leer artículo →' : lang === 'pt' ? 'Ler artigo →' : lang === 'ru' ? 'Читать статью →' : lang === 'ar' ? 'اقرأ المقال ←' : 'Read Article →'}
                    </span>
                  </a>
                ))}
              </div>
            )}

            <a 
              href="/blog"
              onClick={handleBlogClick}
              className="btn-premium reveal"
              style={{ 
                textDecoration: 'none',
                padding: '14px 28px',
                borderRadius: 16,
                fontWeight: 900,
                fontSize: 14,
                background: '#4ade80',
                color: '#000',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                boxShadow: '0 8px 30px rgba(34,197,94,0.25)',
                transition: 'all 0.2s ease',
                cursor: 'pointer'
              }}
            >
              {c.blogSection?.cta}
            </a>
          </div>
        </section>

        {/* ── FAQ ── */}
        <section style={{ padding: '100px 24px' }}>
          <div style={{ maxWidth: 800, margin: '0 auto' }}>
            <h2 className="reveal" style={{ fontSize: '2.5rem', fontWeight: 900, marginBottom: 48, textAlign:'center' }}>{c.faq.h2}</h2>
            <div style={{ display:'flex', flexDirection:'column', gap:16 }}>
              {c.faq.items.map((item, i) => (
                <div key={i} className="reveal glass-card" style={{ borderRadius: 16, overflow: 'hidden' }}>
                  <button 
                    onClick={() => setOpenFaq(openFaq===i?null:i)}
                    style={{ width:'100%', padding:'24px 32px', background:'none', border:'none', color:'#fff', textAlign:'start', cursor:'pointer', display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                    <span style={{ fontWeight: 700, fontSize: '1.1rem' }}>{item.q}</span>
                    <span style={{ color: '#22c55e', fontSize: 24 }}>{openFaq===i?'−':'+'}</span>
                  </button>
                  {openFaq===i && (
                    <div style={{ padding:'0 32px 24px', color: 'rgba(255,255,255,0.5)', lineHeight: 1.6 }}>
                      {item.a}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ── FOOTER ── */}
        <footer style={{ borderTop: '1px solid rgba(255,255,255,0.05)', padding: '80px 24px 40px', textAlign:'center' }}>
          <div style={{ display:'flex', alignItems:'center', justifyContent:'center', gap:12, marginBottom:24 }}>
            <img src="/favicon.png" alt="Fair Draw App - Instagram Comment Picker" width={32} height={32} />
            <span style={{ fontWeight:900, fontSize:24, fontStyle:'italic', textTransform:'uppercase' }}>FairDraw</span>
          </div>
          <p style={{ color: 'rgba(255,255,255,0.4)', marginBottom:32 }}>{c.footer.tagline}</p>
          <div style={{ display:'flex', gap:32, justifyContent:'center', flexWrap:'wrap', marginBottom:48 }}>
            <a href="/blog" onClick={handleBlogClick} style={{ color: 'rgba(255,255,255,0.3)', textDecoration:'none', fontSize: 14 }}>{t('nav.blog') || 'Blog'}</a>
            <a href="/?page=privacy" style={{ color: 'rgba(255,255,255,0.3)', textDecoration:'none', fontSize: 14 }}>{t('nav.privacy') || 'Privacy'}</a>
            <a href="/?page=terms" style={{ color: 'rgba(255,255,255,0.3)', textDecoration:'none', fontSize: 14 }}>{t('nav.terms') || 'Terms'}</a>
            <a 
              href="mailto:dev@fairdrawapp.com" 
              onClick={(e) => {
                navigator.clipboard.writeText('dev@fairdrawapp.com').catch(() => {});
                alert(t('support.copied'));
              }}
              style={{ color: 'rgba(255,255,255,0.3)', textDecoration:'none', fontSize: 14 }}
            >
              {t('nav.support') || 'Support'}
            </a>
          </div>
          <p style={{ color: 'rgba(255,255,255,0.1)', fontSize: 11 }}>{c.footer.rights}</p>
        </footer>
      </div>
    </div>
  );
}
