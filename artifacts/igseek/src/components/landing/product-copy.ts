import type { LangCode } from "@/lib/i18n";

// Public homepage only. Keep the static HTML metadata and no-JS copy aligned
// with this description; the compiled public-landing test checks both.
export const LANDING_META_TITLE = "IGseek AI: chat, assistant, code and voice";
export const LANDING_META_DESCRIPTION = "AI chat with IGseek AIR response tools, Assistant plans and PowerPoint, local CSV comparison, Engine code and Wave voice. Preview a chat before signing in.";

type LandingCopy = {
  title: string;
  summary: string;
  heading: string;
  features: readonly (readonly [string, string])[];
  note: string;
};

export const LANDING_COPY: Record<LangCode, LandingCopy> = {
  en: {
    title: LANDING_META_TITLE,
    summary: "Ask in Chat, plan with Assistant, build and preview in Engine, or speak with Wave.",
    heading: "What you can do after signing in",
    features: [
      ["IGseek AIR", "Adaptive Intelligence Runtime is IGseek's own response-processing system, not a separately trained language model. Reply references and revision checks are available."],
      ["Playbook & Teachback", "Run a two-step Playbook and accept each answer manually. Teachback helps derive simple rules from your examples and test them on new ones."],
      ["Assistant & PowerPoint", "Switch between conversations and plans. Turn a reply into an editable presentation and export it as a PowerPoint (PPTX) file."],
      ["Living Conclusion", "Compare two CSV tables for a selected group: quantity total, row count and whether a threshold is reached. The comparison runs locally without sending the tables to the model."],
    ],
    note: "The interface is available in English and Russian. Tool access depends on your plan.",
  },
  ru: {
    title: "IGseek AI: чат, ассистент, код и голос",
    summary: "Задавайте вопросы в Chat, планируйте с Assistant, создавайте и просматривайте проекты в Engine или общайтесь голосом в Wave.",
    heading: "Возможности после входа",
    features: [
      ["IGseek AIR", "Adaptive Intelligence Runtime — собственная система обработки ответов IGseek, а не отдельно обученная языковая модель. Доступны опора ответа и проверка правки."],
      ["Playbook и Ученик (Teachback)", "Запускайте двухшаговый Playbook с ручным подтверждением каждого ответа. Ученик помогает подобрать простые правила по примерам и проверить их на новых."],
      ["Assistant и PowerPoint", "Переключайтесь между диалогами и планами. Превращайте ответ в редактируемую презентацию и скачивайте её в формате PPTX."],
      ["Живой вывод (Living Conclusion)", "Сравнивайте две CSV-таблицы по выбранной группе: сумму количества, число строк и достижение порога. Сверка выполняется локально, без отправки таблиц модели."],
    ],
    note: "Интерфейс доступен на русском и английском языках. Доступ к инструментам зависит от тарифа.",
  },
  es: {
    title: "IGseek AI: chat, asistente, código y voz",
    summary: "Pregunta en Chat, planifica con Assistant, crea y previsualiza proyectos en Engine o conversa por voz con Wave.",
    heading: "Qué puedes hacer tras iniciar sesión",
    features: [
      ["IGseek AIR", "Adaptive Intelligence Runtime es el sistema propio de IGseek para procesar respuestas, no un modelo lingüístico entrenado por separado. Puedes usar referencias de respuestas y comprobar revisiones."],
      ["Playbook y Teachback", "Ejecuta un Playbook de dos pasos y aprueba manualmente cada respuesta. Teachback ayuda a deducir reglas simples a partir de ejemplos y probarlas con otros nuevos."],
      ["Assistant y PowerPoint", "Alterna entre conversaciones y planes. Convierte una respuesta en una presentación editable y expórtala como archivo PowerPoint (PPTX)."],
      ["Living Conclusion", "Compara dos tablas CSV para un grupo: total de cantidades, número de filas y si se alcanza un umbral. La comparación se hace localmente, sin enviar las tablas al modelo."],
    ],
    note: "La interfaz está disponible en inglés y ruso. El acceso a las herramientas depende del plan.",
  },
  fr: {
    title: "IGseek AI : chat, assistant, code et voix",
    summary: "Posez vos questions dans Chat, planifiez avec Assistant, créez et prévisualisez dans Engine ou discutez à voix haute avec Wave.",
    heading: "Ce que vous pouvez faire après connexion",
    features: [
      ["IGseek AIR", "Adaptive Intelligence Runtime est le système de traitement des réponses propre à IGseek, et non un modèle de langage entraîné séparément. Les références aux réponses et la vérification des révisions sont disponibles."],
      ["Playbook et Teachback", "Exécutez un Playbook en deux étapes et validez manuellement chaque réponse. Teachback aide à déduire des règles simples à partir d’exemples et à les tester sur de nouveaux exemples."],
      ["Assistant et PowerPoint", "Passez des conversations aux plans. Transformez une réponse en présentation modifiable et exportez-la au format PowerPoint (PPTX)."],
      ["Living Conclusion", "Comparez deux tableaux CSV pour un groupe : somme des quantités, nombre de lignes et atteinte d’un seuil. La comparaison se fait localement, sans envoyer les tableaux au modèle."],
    ],
    note: "L’interface est disponible en anglais et en russe. L’accès aux outils dépend de votre formule.",
  },
  ar: {
    title: "IGseek AI: دردشة ومساعد وبرمجة وصوت",
    summary: "اسأل في Chat، وخطّط مع Assistant، وأنشئ المشاريع وعاينها في Engine، أو تحدّث بالصوت مع Wave.",
    heading: "ما يمكنك فعله بعد تسجيل الدخول",
    features: [
      ["IGseek AIR", "Adaptive Intelligence Runtime هو نظام معالجة الإجابات الخاص بـ IGseek، وليس نموذج لغة دُرّب على نحو مستقل. يمكنك استخدام مرجع لإجابة سابقة والتحقق من المراجعات."],
      ["Playbook وTeachback", "نفّذ Playbook من خطوتين وأكد كل إجابة يدويًا. يساعدك Teachback على استنتاج قواعد بسيطة من الأمثلة واختبارها على أمثلة جديدة."],
      ["Assistant وPowerPoint", "تنقّل بين المحادثات والخطط. حوّل الإجابة إلى عرض تقديمي قابل للتعديل وصدّره بصيغة PowerPoint (PPTX)."],
      ["Living Conclusion", "قارن جدولَي CSV لمجموعة محددة: مجموع الكميات وعدد الصفوف وبلوغ عتبة معينة. تجري المقارنة محليًا دون إرسال الجدولين إلى النموذج."],
    ],
    note: "الواجهة متاحة باللغتين الإنجليزية والروسية. يعتمد الوصول إلى الأدوات على خطتك.",
  },
};
