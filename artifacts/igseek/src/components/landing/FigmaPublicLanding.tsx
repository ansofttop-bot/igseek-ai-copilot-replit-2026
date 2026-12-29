import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowUpRight, ArrowRightToLine, AudioLines, Check, CheckCircle2, Circle, ClipboardCheck,
  Copy, LayoutGrid, Layers, Link2, ListChecks, MessageCircle,
  Orbit, PanelTop, SquareTerminal,
} from "lucide-react";
import logo from "@/assets/igseek-logo.png";
import { LanguageSelector } from "./PublicLandingLanguage";
import { PWAInstallButton } from "@/components/PWAInstallButton";
import { TrailerDialog } from "@/components/Trailer";
import { StartExamples } from "@/components/workspace/StartExamples";
import { LandingProductOverview } from "./LandingProductOverview";
import { LANDING_COPY } from "./product-copy";
import { useLang, useT, type LangCode } from "@/lib/i18n";
import { useAccent, useTheme } from "@/lib/theme";
import { PRIVACY_POLICY_URL, USER_AGREEMENT_URL } from "@/lib/legal";
import type { WorkspaceTarget } from "@/lib/workspace-navigation";
import { ULTRA_FLAGSHIP_MODELS } from "@/lib/deepseek-models";
import "./figma-public-landing.css";

type Page = "home" | "features" | "products" | "overview";
const pages: readonly Page[] = ["home", "features", "products", "overview"];
function pageFromHash(): Page {
  const name = typeof window === "undefined" ? "" : window.location.hash.slice(1);
  return pages.includes(name as Page) ? name as Page : "home";
}
const pick = (lang: LangCode, ru: string, en: string, es: string, fr: string, ar: string) => ({ru,en,es,fr,ar})[lang];
const SUPPORT_URL = "https://t.me/SMIling_O_O";
const LANDING_ART = "/redesign/hero-knot.webp";

function Mark({ className = "" }: { className?: string }) {
  return <span aria-hidden="true" className={`ig-fl-logo ${className}`} style={{ maskImage: `url(${logo})`, WebkitMaskImage: `url(${logo})` }} />;
}

function Waves() {
  // Shared signal language: one family of continuous ribbons meets at three
  // intersections; no decorative bitmap or full-page reference image.
  return <svg className="ig-fl-air-wave" aria-hidden="true" viewBox="0 0 640 250" preserveAspectRatio="none" fill="none" stroke="currentColor">
    {Array.from({ length: 44 }, (_, i) => {
      const t = i / 43, a = 2*t-1;
      return <path key={i} opacity={.19 + .18*(1-Math.abs(a))} strokeWidth=".72"
        vectorEffect="non-scaling-stroke" d={`M-12 195 C57 ${195+a*103} 108 ${204+a*103} 172 205 C231 ${184-a*100} 280 ${182-a*100} 349 176 C434 ${176+a*186} 523 ${194+a*186} 612 208 S650 ${208-a*122} 668 200`} />;
    })}
  </svg>;
}

function Hero({lang, demo, onPick}: {lang: LangCode; demo: () => void; onPick: (prompt:string)=>void}) {
  const lp = (...s: [string,string,string,string,string]) => pick(lang,...s);
  return <>
    <section className="ig-fl-hero" aria-labelledby="ig-fl-hero-title">
      <div className="ig-fl-hero-copy">
        <h1 id="ig-fl-hero-title">{lp("От вопроса","From a question","De la pregunta","De la question","من سؤال")}<br />
          <span>{lp("до проекта.","to a project.","al proyecto.","au projet.","إلى مشروع.")}</span>
        </h1>
        <p>{lp(
          "IGseek AI найдёт источники, составит план и поможет создать приложение.",
          "IGseek AI finds sources, creates a plan and helps write code for your app.",
          "IGseek AI encuentra fuentes, prepara un plan y ayuda a crear el código de tu aplicación.",
          "IGseek AI trouve des sources, établit un plan et aide à écrire le code de votre application.",
          "يجد IGseek AI المصادر، ويضع خطة ويساعدك في كتابة شيفرة تطبيقك."
        )}</p>
        <div className="ig-fl-actions">
          <Link className="ig-fl-button ig-fl-button-accent" to="/app">{lp("Начать","Get started","Empezar","Commencer","ابدأ")} <ArrowUpRight aria-hidden="true" /></Link>
          <Link className="ig-fl-button ig-fl-button-soft" to="/login" search={{next:"",mobile_auth:"",state:""}}>{lp("Войти","Sign in","Acceder","Connexion","تسجيل الدخول")}</Link>
        </div>
      </div>
      <img className="ig-fl-hero-art" src={LANDING_ART} fetchPriority="high" alt="" width="720" height="729" draggable={false}/>
    </section>
    <section className="ig-fl-more-info" aria-label={LANDING_COPY[lang].title}>
      <p>{LANDING_COPY[lang].summary}</p>
      <LandingProductOverview lang={lang} />
      {lang==="ru"||lang==="en" ? <StartExamples ru={lang==="ru"} pick={onPick} demo={demo}/> : <button type="button" className="ig-fl-button ig-fl-button-soft" onClick={demo}>{lp("Демо чата","Chat demo","Demo de chat","Démo de chat","عرض الدردشة")}</button>}
    </section>
  </>;
}

function FeatureLink({title, icon, to, children, description}: {title:string; icon:ReactNode; to:WorkspaceTarget;children:ReactNode;description:string}) {
  return <article className="ig-fl-feature">
    <div className="ig-fl-feature-demo" aria-hidden="true">{children}</div>
    <h2><Link to="/app" search={{tab:to}}>{icon}{title}</Link></h2>
    <p>{description}</p>
  </article>
}

function Features({lang}: {lang:LangCode}) {
  const lp = (...s: [string,string,string,string,string]) => pick(lang,...s);
  const [copied, setCopied] = useState(false);
  const spaceLink = useRef<HTMLInputElement>(null);
  const spaceUrl = "https://igseekai.vercel.app/app?tab=space";
  const copySpace = async () => {
    try {
      await navigator.clipboard.writeText(spaceUrl);
      setCopied(true); window.setTimeout(() => setCopied(false), 2000);
    } catch { spaceLink.current?.focus(); spaceLink.current?.select(); }
  };
  return <section className="ig-fl-section ig-fl-features" aria-labelledby="ig-fl-features-title">
    <h1 id="ig-fl-features-title">{lp("Что умеет IGseek AI","What IGseek AI can do","Qué puede hacer IGseek AI","Ce que sait faire IGseek AI","ما الذي يستطيع IGseek AI فعله")}</h1>
    <div className="ig-fl-grid ig-fl-grid-three">
      <FeatureLink title="Chat" icon={<MessageCircle/>} to="chat" description={lp("Сравните источники из интернета и задайте вопросы по файлам.","Compare sources from the internet and ask questions about files.","Compara fuentes de Internet y haz preguntas sobre tus archivos.","Comparez des sources Internet et posez des questions sur des fichiers.","قارن المصادر من الإنترنت واطرح أسئلة حول ملفاتك.")}>
        <div className="ig-fl-chat-bubbles"><span>{lp("Поиск информации","Find information","Buscar información","Rechercher des informations","البحث عن المعلومات")}</span><span>{lp("Работа с файлами","Work with files","Trabajar con archivos","Utiliser des fichiers","العمل مع الملفات")}</span></div>
      </FeatureLink>
      <FeatureLink title="Kitsun" icon={<ListChecks/>} to="assistant" description={lp("Поручите ассистенту составить план и помочь с задачами.","Ask your assistant to make a plan and help with tasks.","Pide al asistente que organice un plan y te ayude con tareas.","Demandez à l’assistant de préparer un plan et de vous aider.","اطلب من مساعدك إعداد خطة ومساعدتك في تنفيذ المهام.")}>
        <div className="ig-fl-task-list">
          <div><CheckCircle2/>{lp("Составить план","Make a plan","Crear un plan","Élaborer un plan","إعداد خطة")}</div>
          <div><CheckCircle2/>{lp("Добавить задачи","Add tasks","Añadir tareas","Ajouter des tâches","إضافة المهام")}</div>
          <div><Circle/>{lp("Работать по плану","Follow the plan","Seguir el plan","Suivre le plan","اتباع الخطة")}</div>
        </div>
      </FeatureLink>
      <FeatureLink title="Engine" icon={<SquareTerminal/>} to="engine" description={lp("Создавайте приложения вместе с ИИ и запускайте код в терминале.","Build applications with AI and run code in the terminal.","Crea aplicaciones con IA y ejecuta código en el terminal.","Créez des applications avec l’IA et lancez du code dans le terminal.","أنشئ تطبيقات مع الذكاء الاصطناعي وشغّل الشيفرة في الطرفية.")}>
        <div className="ig-fl-terminal" dir="ltr"><i/><i/><i/><code>&gt; npm run build</code><span>{lp("Предпросмотр проекта","Project preview","Vista del proyecto","Aperçu du projet","معاينة المشروع")}</span></div>
      </FeatureLink>
    </div>
    <div className="ig-fl-grid ig-fl-grid-two">
      <article className="ig-fl-feature ig-fl-feature-strong ig-fl-air">
        <h2><Link to="/app" search={{tab:"chat"}}><AudioLines/>IGseek AIR</Link></h2>
        <p>{lp("Система IGseek обрабатывает ответы: проверяйте правки и возвращайтесь к выбранным ответам.","IGseek processes replies: check revisions and refer to chosen answers.","IGseek procesa las respuestas: comprueba las revisiones y consulta respuestas anteriores.","IGseek traite les réponses : vérifiez les révisions et retrouvez des réponses choisies.","يعالج IGseek الردود: تحقق من المراجعات واستعن بإجابات مختارة.")}</p>
        <Waves/>
      </article>
      <article className="ig-fl-feature ig-fl-feature-strong ig-fl-space">
        <h2><Link to="/app" search={{tab:"space"}}><Orbit/>Space</Link></h2>
        <p>{lp("Делитесь приложениями, изображениями и опубликованными чатами.","Share applications, images and published chats.","Comparte aplicaciones, imágenes y chats publicados.","Partagez des applications, des images et des conversations publiées.","شارك التطبيقات والصور والمحادثات المنشورة.")}</p>
        <div className="ig-fl-share-link">
          <Link2 aria-hidden="true"/><div><strong>IGseek Space</strong><input ref={spaceLink} readOnly aria-label={lp("Ссылка на Space","Space link","Enlace a Space","Lien Space","رابط Space")} value={spaceUrl} /></div>
          <button type="button" onClick={() => void copySpace()} className="ig-fl-button ig-fl-button-accent" aria-live="polite">
            {copied ? lp("Скопировано","Copied","Copiado","Copié","تم النسخ") : lp("Копировать","Copy","Copiar","Copier","نسخ")}{copied ? <ClipboardCheck/> : <Copy/>}
          </button>
        </div>
      </article>
    </div>
    <div className="ig-fl-more-info compact"><LandingProductOverview lang={lang}/></div>
  </section>;
}

type Phrase = [string,string,string,string,string];
function Products({lang}: {lang:LangCode}) {
  const lp = (...s:Phrase) => pick(lang,...s);
  const flagshipNames = ULTRA_FLAGSHIP_MODELS.map(model => model.name).join(", ");
  const plans: {name: string; key: "free"|"pro"|"ultra"; price: string; features:Phrase[]}[] = [
    {name:"IGseek Free",key:"free",price:"0 ₽",features:[
      ["Чат без суточной квоты и веб-поиск","Chat without a daily quota, web search","Chat sin cuota diaria y búsqueda web","Chat sans quota quotidien et recherche Web","الدردشة دون حصة يومية والبحث على الويب"],
      ["Instinct, Chat и Flash с базовым рассуждением","Instinct, Chat and Flash with basic reasoning","Instinct, Chat y Flash con razonamiento básico","Instinct, Chat et Flash avec raisonnement de base","Instinct وChat وFlash مع الاستدلال الأساسي"],
      ["5 генераций изображений, сброс лимита через 24 ч","5 image generations, quota resets after 24 h","5 generaciones de imágenes, reinicio de cuota tras 24 h","5 générations d’images, quota rétabli après 24 h","٥ عمليات لتوليد الصور، تُستعاد الحصة بعد ٢٤ ساعة"],
      ["4 запуска Engine и 4 плана, сброс через 12 ч","4 Engine runs and 4 plans, quotas reset after 12 h","4 usos de Engine y 4 planes, reinicio tras 12 h","4 utilisations d’Engine et 4 plans, quota rétabli après 12 h","٤ استخدامات لـ Engine و٤ خطط، تُستعاد الحصة بعد ١٢ ساعة"],
      ["До 12 записей в облачной памяти","Up to 12 cloud memory entries","Hasta 12 entradas de memoria en la nube","Jusqu’à 12 entrées en mémoire cloud","حتى ١٢ إدخالًا في الذاكرة السحابية"],
    ]},
    {name:"IGseek Pro",key:"pro",price:"100 ₽",features:[
      ["Все возможности Free","Everything in Free","Todo lo de Free","Toutes les fonctions Free","جميع ميزات Free"],
      ["Рассуждение до Max и расширенный контекст","Reasoning up to Max and longer context","Razonamiento hasta Max y contexto ampliado","Raisonnement jusqu’à Max et contexte étendu","استدلال حتى Max وسياق موسّع"],
      ["Совет ИИ из двух экспертов","Two-expert AI Council","Consejo IA de 2 expertos","Conseil IA à 2 experts","مجلس ذكاء اصطناعي من خبيرين"],
      ["Engine и планы ассистента без квот Free","Engine and assistant plans without Free quotas","Engine y planes sin las cuotas de Free","Engine et plans sans les quotas Free","Engine وخطط المساعد دون حصص Free"],
      ["Редактирование фото; до 4 студийных запросов/ч, далее быстрый режим","Reference photo editing; up to 4 studio requests/hour, then fast mode","Edición de fotos de referencia; hasta 4 solicitudes de estudio/hora, luego modo rápido","Retouche de photos de référence ; jusqu’à 4 requêtes studio/h, puis mode rapide","تعديل الصور المرجعية؛ حتى ٤ طلبات استوديو/ساعة، ثم الوضع السريع"],
      ["Расширенная память, озвучка ответов и экспорт в Markdown","Extended memory, voice playback and Markdown export","Memoria ampliada, lectura en voz y exportación Markdown","Mémoire étendue, lecture vocale et export Markdown","ذاكرة موسعة ونطق الردود وتصدير Markdown"],
      ["Фоновый Автопилот Google","Background Google Autopilot","Piloto automático de Google en segundo plano","Pilote automatique Google en arrière-plan","التشغيل الآلي لـ Google في الخلفية"],
    ]},
    {name:"IGseek Ultra",key:"ultra",price:"400 ₽",features:[
      ["Все возможности Pro","Everything in Pro","Todo lo de Pro","Toutes les fonctions Pro","جميع ميزات Pro"],
      [`Флагманские модели: ${flagshipNames}`,`Flagship models: ${flagshipNames}`,`Modelos avanzados: ${flagshipNames}`,`Modèles phares : ${flagshipNames}`,`نماذج رائدة: ${flagshipNames}`],
      ["Супер-Совет из трёх моделей","Three-model Super Council","Superconsejo de tres modelos","Super Conseil à trois modèles","مجلس متقدم من ثلاثة نماذج"],
      ["Запуск субагентов на выбранной модели","Subagents on your chosen model","Subagentes con el modelo elegido","Sous-agents sur le modèle choisi","وكلاء فرعيون على النموذج المختار"],
    ]},
  ];
  return <section className="ig-fl-section ig-fl-products" aria-labelledby="ig-fl-products-title">
    <h1 id="ig-fl-products-title">{lp("Выберите тариф","Choose your plan","Elige tu plan","Choisissez votre offre","اختر خطتك")}</h1>
    <div className="ig-fl-grid ig-fl-grid-three">
      {plans.map(plan=><article key={plan.key} className={`ig-fl-plan ig-fl-plan-${plan.key}`}>
        <img src={`/redesign/pricing-${plan.key}.webp`} alt="" loading="eager" width="425" height="215"/>
        <div className="ig-fl-plan-body">
          <h2>{plan.name}</h2><p className="ig-fl-plan-price is-number"><bdi dir="ltr">{plan.price}</bdi></p>
          {plan.key==="free"? <Link className="ig-fl-button ig-fl-plan-cta" to="/app">{lp("Начать бесплатно","Start for free","Empieza gratis","Commencer gratuitement","ابدأ مجانًا")}<ArrowUpRight/></Link>
            : <a className="ig-fl-button ig-fl-plan-cta" href={SUPPORT_URL} target="_blank" rel="noopener noreferrer">{lp(`Выбрать ${plan.key==="pro"?"Pro":"Ultra"}`,`Choose ${plan.name}`,`Elegir ${plan.name}`,`Choisir ${plan.name}`,`اختر ${plan.name}`)}<ArrowUpRight/></a>}
          <ul>{plan.features.map((feature,i)=><li key={feature[1]}><Check/><span>{i===0&&plan.key!=="free"?<strong>{lp(...feature)}</strong>:lp(...feature)}</span></li>)}</ul>
        </div>
      </article>)}
    </div>
    <p className="ig-fl-plan-note">{lp("Pro и Ultra активируются лицензионными ключами. Срок и условия ключа уточняйте в поддержке. Квоты Free сбрасываются после исчерпания; технические лимиты сервисов и доступность моделей сохраняются.","Pro and Ultra activate with license keys. Contact support for the key’s term and conditions. Free quotas reset after exhaustion; technical service limits and model availability still apply.","Pro y Ultra se activan con claves de licencia. Consulta al soporte la duración y las condiciones. Las cuotas Free se reinician tras agotarse; siguen aplicándose los límites técnicos y la disponibilidad de los modelos.","Pro et Ultra s’activent avec des clés de licence. Demandez à l’assistance la durée et les conditions. Les quotas Free se rétablissent après épuisement ; les limites techniques et la disponibilité des modèles restent applicables.","يتم تفعيل Pro وUltra بمفاتيح ترخيص. تواصل مع الدعم بشأن مدة المفتاح وشروطه. تُستعاد حصص Free بعد استنفادها؛ تظل الحدود التقنية للخدمات وتوافر النماذج سارية.")}</p>
  </section>;
}

function MiniPhone({kind,lang,theme}: {kind:"start"|"chat"|"assistant";lang:LangCode;theme:"light"|"dark"}) {
  const name = kind === "start" ? "welcome" : kind === "chat" ? "conversation" : "assistant";
  const lp = (...s:Phrase) => pick(lang,...s);
  const label = kind==="chat"
    ? lp("Демонстрационный пример разговора, без реальных пользовательских данных","Sample conversation with no real user data","Conversación de ejemplo sin datos reales","Conversation de démonstration sans données réelles","مثال محادثة دون بيانات حقيقية")
    : lp("Снимок интерфейса IGseek","IGseek interface screenshot","Captura de pantalla de IGseek","Capture d’écran d’IGseek","لقطة لواجهة IGseek");
  return <div className="ig-fl-phone">
    <img alt={label} width="390" height="844" draggable={false} src={`/redesign/overview-${name}${theme==="dark"?"-dark":""}.webp`}/>
  </div>;
}

function Overview({lang,demo,theme}: {lang:LangCode;demo:()=>void;theme:"light"|"dark"}) {
  const lp = (...s:Phrase) => pick(lang,...s);
  return <section className="ig-fl-section ig-fl-overview" aria-labelledby="ig-fl-overview-title">
    <h1 id="ig-fl-overview-title">{lp("Обзор интерфейса","Interface overview","Vista de la interfaz","Aperçu de l’interface","نظرة على الواجهة")}</h1>
    <p className="ig-fl-overview-lead">{lp("От первого вопроса до плана на неделю.","From your first question to a weekly plan.","De tu primera pregunta a un plan semanal.","De votre première question à un plan pour la semaine.","من سؤالك الأول إلى خطة أسبوعية.")}</p>
    <div className="ig-fl-grid ig-fl-grid-three">
      <Link to="/app" className="ig-fl-overview-card"><h2>{lp("Главная","Home","Inicio","Accueil","الرئيسية")}</h2><MiniPhone kind="start" lang={lang} theme={theme}/></Link>
      <button type="button" className="ig-fl-overview-card" onClick={demo}><h2>{lp("Ответ в чате","Chat reply","Respuesta en el chat","Réponse dans Chat","رد الدردشة")}</h2><MiniPhone kind="chat" lang={lang} theme={theme}/></button>
      <Link to="/app" search={{tab:"assistant"}} className="ig-fl-overview-card"><h2>{lp("Ассистент Kitsun","Kitsun assistant","Asistente Kitsun","Assistant Kitsun","المساعد Kitsun")}</h2><MiniPhone kind="assistant" lang={lang} theme={theme}/></Link>
    </div>
    <p className="ig-fl-plan-note">{lp("Снимки интерфейса с демонстрационными данными. Нажмите на экран, чтобы открыть раздел или демо чата.","Interface screenshots with demo data. Select a screen to open its view or chat demo.","Vista ilustrativa. Elige una pantalla para abrir la sección o la demo del chat.","Aperçu illustratif. Sélectionnez un écran pour ouvrir sa section ou la démo du chat.","معاينة توضيحية. اختر شاشة لفتح القسم أو عرض الدردشة.")}</p>
  </section>
}

export function FigmaPublicLanding({demo,about,onPick}: {demo:()=>void;about:()=>void;onPick:(prompt:string)=>void}) {
  const lang = useLang();
  const t = useT();
  const lp = (...s:Phrase) => pick(lang,...s);
  const [theme,setTheme] = useTheme();
  const [accent] = useAccent();
  const [page,setPage] = useState<Page>(pageFromHash);
  const root = useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const update=()=>{setPage(pageFromHash()); root.current?.scrollTo({top:0,behavior:"instant"});};
    window.addEventListener("hashchange",update);
    return ()=>window.removeEventListener("hashchange",update);
  },[]);
  const navigation = [
    {page:"features",icon:LayoutGrid,label:lp("Возможности","Features","Funciones","Fonctions","الميزات")},
    {page:"products",icon:Layers,label:lp("Продукты","Products","Productos","Produits","المنتجات")},
    {page:"overview",icon:PanelTop,label:lp("Обзор","Overview","Vista general","Aperçu","نظرة عامة")},
  ] as const;
  const jump=(target:Page)=>{if(target===page)root.current?.scrollTo({top:0,behavior:"instant"});};
  return <div ref={root} className="ig-fl-root" data-page={page} data-accent={accent}>
    <header className="ig-fl-header">
      <nav className="ig-fl-nav" aria-label={lp("Главная навигация","Main navigation","Navegación principal","Navigation principale","التنقل الرئيسي")}>
        <a className="ig-fl-brand" href="#home" onClick={()=>jump("home")} aria-label="IGseek AI"><Mark/> <span>IGseek AI</span></a>
        <div className="ig-fl-nav-links">
          {navigation.map(({page:target,icon:Icon,label})=><a key={target} href={`#${target}`} aria-current={page===target?"page":undefined} onClick={()=>jump(target)}><Icon aria-hidden="true"/><span>{label}</span></a>)}
        </div>
        <LanguageSelector lang={lang} theme={theme} setTheme={setTheme}/>
        {page !== "home" && <Link to="/login" search={{next:"",mobile_auth:"",state:""}} className="ig-fl-button ig-fl-button-accent ig-fl-signin">{lp("Войти","Sign in","Acceder","Connexion","تسجيل الدخول")}<ArrowRightToLine aria-hidden="true"/></Link>}
      </nav>
    </header>
    <main className="ig-fl-main">
      {page==="home"?<Hero lang={lang} demo={demo} onPick={onPick}/>:page==="features"?<Features lang={lang}/>:page==="products"?<Products lang={lang}/>:<Overview lang={lang} demo={demo} theme={theme}/>}
      <footer className="ig-fl-footer">
        <span>© {new Date().getFullYear()} IGseek AI</span>
        <div><button onClick={about}>{t("About IGseek")}</button><TrailerDialog/><PWAInstallButton/><a href="/animation-demo.html">{lp("Анимация","Animation","Animación","Animation","الرسوم المتحركة")}</a><a href={PRIVACY_POLICY_URL}>{t("Privacy Policy")}</a><a href={USER_AGREEMENT_URL}>{t("User Agreement")}</a><a href={SUPPORT_URL} target="_blank" rel="noopener noreferrer">{lp("Поддержка","Support","Soporte","Assistance","الدعم")}</a></div>
      </footer>
    </main>
  </div>;
}
