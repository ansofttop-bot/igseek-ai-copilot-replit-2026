import type {LangCode} from "./i18n";
import {photoPolicyCopy} from "./photo-policy-copy.ts";

const features = {
  ru: {
    free: ["Чат, поиск по сети и картинкам, файлы и микроинструменты", "Расчёты, перевод, редактор документов, тесты и Живая формула", "Библиотека, навыки, ручные действия в Google и 12 фактов в памяти", "За 12 часов: 4 запуска Engine с Live Preview и отдельно 4 запуска планов ассистента", "IGseek Action на Android: 10 минут работы агента в сутки"],
    pro: ["Глубокое исследование, аудит документов, векторная анимация, видео и презентации", "Canon, Twin, Playbook, Cast, развилки, варианты ответа и инструменты ассистента", "Браузер агента, терминал, рабочие файлы, отправка файлов и запись в GitHub", "До 2 субагентов одновременно, Совет из 2 экспертов и глубокое рассуждение", "Wave, озвучка, улучшение запросов, расширенная память и Автопилот Google", "IGseek Action на Android: 3 часа работы агента в сутки"],
    ultra: ["Выбор флагманской модели", "Суперсовет из 3 экспертов и до 6 субагентов одновременно", "IGseek Action на Android: без лимита времени"],
  },
  en: {
    free: ["Chat, web and image search, files and microtools", "Calculations, translation, document editing, quizzes and Live Formula", "Library, skills, manual Google actions and 12 memory facts", "Per 12 hours: 4 Engine runs with Live Preview and a separate 4 Assistant plan runs", "IGseek Action on Android: 10 active agent minutes per day"],
    pro: ["Deep Research, document audits, vector animation, video and presentations", "Canon, Twin, Playbook, Cast, guided choices, reply revisions and advanced Assistant tools", "Agent browser, terminal, workspace files, file sharing and GitHub writes", "Up to 2 concurrent subagents, 2-expert Council and deep reasoning", "Wave, voice playback, prompt enhancement, expanded memory and Google Autopilot", "IGseek Action on Android: 3 active agent hours per day"],
    ultra: ["Flagship model selection", "3-expert Super Council and up to 6 concurrent subagents", "IGseek Action on Android: no time limit"],
  },
  es: {
    free: ["Chat, búsqueda web y de imágenes, archivos y microherramientas", "Cálculos, traducción, edición de documentos, cuestionarios y Fórmula en vivo", "Biblioteca, habilidades, acciones manuales en Google y 12 datos en memoria", "Cada 12 horas: 4 ejecuciones de Engine con vista previa en vivo y otras 4 de planes del asistente", "IGseek Action en Android: 10 minutos de actividad del agente al día"],
    pro: ["Investigación profunda, auditoría de documentos, animación vectorial, vídeo y presentaciones", "Canon, Twin, Playbook, Cast, decisiones guiadas, revisiones y herramientas avanzadas del asistente", "Navegador del agente, terminal, archivos de trabajo, archivos compartidos y escritura en GitHub", "Hasta 2 subagentes a la vez, consejo de 2 expertos y razonamiento profundo", "Wave, voz, mejora de instrucciones, memoria ampliada y piloto automático de Google", "IGseek Action en Android: 3 horas de actividad del agente al día"],
    ultra: ["Selección de modelos insignia", "Superconsejo de 3 expertos y hasta 6 subagentes a la vez", "IGseek Action en Android: sin límite de tiempo"],
  },
  fr: {
    free: ["Chat, recherche web et d’images, fichiers et micro-outils", "Calculs, traduction, édition de documents, quiz et formule interactive", "Bibliothèque, compétences, actions Google manuelles et 12 éléments en mémoire", "Par période de 12 h : 4 exécutions d’Engine avec aperçu en direct et 4 autres pour les plans de l’assistant", "IGseek Action sur Android : 10 minutes d’activité de l’agent par jour"],
    pro: ["Recherche approfondie, audit de documents, animation vectorielle, vidéo et présentations", "Canon, Twin, Playbook, Cast, choix guidés, révisions et outils avancés de l’assistant", "Navigateur de l’agent, terminal, fichiers de travail, partage et écriture sur GitHub", "Jusqu’à 2 sous-agents simultanés, conseil de 2 experts et raisonnement approfondi", "Wave, lecture vocale, amélioration des requêtes, mémoire étendue et pilote automatique Google", "IGseek Action sur Android : 3 heures d’activité de l’agent par jour"],
    ultra: ["Choix de modèles phares", "Super Conseil de 3 experts et jusqu’à 6 sous-agents simultanés", "IGseek Action sur Android : sans limite de temps"],
  },
  ar: {
    free: ["الدردشة والبحث في الويب والصور والملفات والأدوات المصغرة", "الحساب والترجمة وتحرير المستندات والاختبارات والصيغ التفاعلية", "المكتبة والمهارات وإجراءات Google اليدوية و١٢ معلومة في الذاكرة", "كل ١٢ ساعة: ٤ عمليات تشغيل لـ Engine مع معاينة مباشرة و٤ عمليات منفصلة لخطط المساعد", "IGseek Action على أندرويد: ١٠ دقائق من عمل الوكيل يومياً"],
    pro: ["البحث المتعمق وتدقيق المستندات والرسوم المتجهة المتحركة والفيديو والعروض التقديمية", "Canon وTwin وPlaybook وCast والخيارات الموجهة ومراجعة الردود وأدوات المساعد المتقدمة", "متصفح الوكيل والطرفية وملفات مساحة العمل ومشاركتها والكتابة في GitHub", "حتى وكيلين فرعيين في آن واحد ومجلس من خبيرين وتفكير متعمق", "Wave والقراءة الصوتية وتحسين الطلبات وذاكرة موسعة والقيادة التلقائية في Google", "IGseek Action على أندرويد: ٣ ساعات من عمل الوكيل يومياً"],
    ultra: ["اختيار النماذج الرائدة", "مجلس من ٣ خبراء وحتى ٦ وكلاء فرعيين في آن واحد", "IGseek Action على أندرويد: بلا حد زمني"],
  },
} satisfies Record<LangCode,Record<"free"|"pro"|"ultra",string[]>>;

export function planFeatures(lang:LangCode,tier:"free"|"pro"|"ultra") {
  return [...features[lang][tier],photoPolicyCopy[lang][tier]];
}
