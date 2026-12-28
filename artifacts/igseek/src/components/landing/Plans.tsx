import { ArrowUpRight, Check } from "lucide-react";
import { FREE_MEMORY_LIMIT, PROMPT_LIMITS } from "@/lib/prompt-limits";
import type { ClientSubscriptionPlan } from "@/lib/subscription-client";
import { useSiteText } from "./SiteHeader";

export const planNames = { free: "IGseek Free", pro: "IGseek Pro", ultra: "IGseek Ultra" };
export const supportUrl = "https://t.me/SMIling_O_O";

export function Plans({
  select,
  current,
}: {
  select: (plan: ClientSubscriptionPlan) => void;
  current?: ClientSubscriptionPlan;
}) {
  const s = useSiteText();
  const { image, engine, flow } = PROMPT_LIMITS;
  const benefits = {
    free: [
      s(
        "Безлимитный обычный чат и веб-поиск",
        "Unlimited basic chat and web search",
        "Chat básico ilimitado y búsqueda web",
        "Chat de base illimité et recherche web",
        "دردشة أساسية غير محدودة وبحث الويب",
      ),
      s(
        "Instinct, Chat и Flash с базовым рассуждением",
        "Basic reasoning in Instinct, Chat and Flash",
        "Razonamiento básico en Instinct, Chat y Flash",
        "Raisonnement de base avec Instinct, Chat et Flash",
        "استدلال أساسي في Instinct وChat وFlash",
      ),
      s(
        `${image} генераций изображений в сутки`,
        `${image} images per day`,
        `${image} imágenes al día`,
        `${image} images par jour`,
        `${image} صور يوميًا`,
      ),
      s(
        `${engine} запуска Engine и ${flow} плана ассистента каждые 12 часов`,
        `${engine} Engine runs and ${flow} assistant plans every 12 hours`,
        `${engine} usos de Engine y ${flow} planes cada 12 horas`,
        `${engine} lancements Engine et ${flow} plans toutes les 12 heures`,
        `${engine} تشغيلات Engine و${flow} خطط كل 12 ساعة`,
      ),
      s(
        `До ${FREE_MEMORY_LIMIT} фактов в облачной памяти`,
        `Up to ${FREE_MEMORY_LIMIT} cloud memories`,
        `Hasta ${FREE_MEMORY_LIMIT} recuerdos en la nube`,
        `Jusqu’à ${FREE_MEMORY_LIMIT} souvenirs cloud`,
        `حتى ${FREE_MEMORY_LIMIT} معلومة في الذاكرة السحابية`,
      ),
    ],
    pro: [
      s(
        "Все возможности Free",
        "Everything in Free",
        "Todo lo de Free",
        "Tout le forfait Free",
        "كل ميزات Free",
      ),
      s(
        "Глубокое рассуждение до Max и расширенный контекст",
        "Deep reasoning up to Max and longer context",
        "Razonamiento hasta Max y más contexto",
        "Raisonnement jusqu’à Max et contexte étendu",
        "استدلال حتى Max وسياق أطول",
      ),
      s(
        "Совет ИИ из двух экспертов",
        "Two-expert AI Council",
        "Consejo de dos expertos",
        "Conseil de deux experts",
        "مجلس من خبيرين",
      ),
      s(
        "Engine и планы ассистента без базовых лимитов",
        "Engine and assistant plans without basic limits",
        "Engine y planes sin límites básicos",
        "Engine et plans sans les limites de base",
        "Engine والخطط دون حدود أساسية",
      ),
      s(
        "4 студийные генерации изображений в час, затем обычный режим",
        "4 studio images an hour, then standard mode",
        "4 imágenes de estudio por hora y luego modo estándar",
        "4 images studio par heure, puis mode standard",
        "4 صور استوديو في الساعة ثم الوضع العادي",
      ),
      s(
        "Расширенная память, озвучка ответов и экспорт в Markdown",
        "Extended memory, read aloud and Markdown export",
        "Más memoria, lectura en voz alta y Markdown",
        "Mémoire étendue, lecture audio et Markdown",
        "ذاكرة موسعة وقراءة صوتية وتصدير Markdown",
      ),
      s(
        "Фоновый Автопилот Google",
        "Background Google Autopilot",
        "Piloto automático de Google",
        "Pilote automatique Google",
        "الطيار الآلي من Google",
      ),
    ],
    ultra: [
      s("Все возможности Pro", "Everything in Pro", "Todo lo de Pro", "Tout le forfait Pro", "كل ميزات Pro"),
      s(
        "Дополнительные флагманские модели",
        "More flagship models",
        "Más modelos avanzados",
        "Modèles avancés supplémentaires",
        "نماذج رائدة إضافية",
      ),
      s(
        "Супер-Совет из трёх моделей",
        "Super Council of three models",
        "Superconsejo de tres modelos",
        "Super Conseil de trois modèles",
        "مجلس من ثلاثة نماذج",
      ),
      s(
        "Запуск субагентов на выбранной модели",
        "Subagents on your chosen model",
        "Subagentes en el modelo elegido",
        "Sous-agents sur le modèle choisi",
        "وكلاء فرعيون على النموذج المختار",
      ),
    ],
  };
  return (
    <section className="site-plans">
      <h1>
        {s("Выберите тариф", "Choose your plan", "Elige tu plan", "Choisissez votre offre", "اختر خطتك")}
      </h1>
      <div className="site-grid">
        {(["free", "pro", "ultra"] as const).map((plan) => {
          const paid = plan !== "free";
          const title = planNames[plan].slice(7);
          const label = !paid
            ? current
              ? s("В чат", "Open chat", "Abrir chat", "Ouvrir le chat", "افتح الدردشة")
              : s(
                  "Начать бесплатно",
                  "Start for free",
                  "Empezar gratis",
                  "Essayer gratuitement",
                  "ابدأ مجانًا",
                )
            : s("Выбрать ", "Choose ", "Elegir ", "Choisir ", "اختر ") + title;
          return (
            <article className="site-plan" key={plan} data-plan={plan}>
              <img width="424" height="214" src={`/brand/${plan}.webp`} alt="" />
              <div>
                <h2 dir="ltr">{planNames[plan]}</h2>
                <p>{!paid ? "0 ₽" : s("По ключу", "License key", "Con clave", "Par clé", "بمفتاح")}</p>
                <button type="button" className="site-pill" onClick={() => select(plan)}>
                  {current === plan && paid
                    ? s("Продлить", "Renew", "Renovar", "Renouveler", "تجديد")
                    : label}
                  <ArrowUpRight size={20} />
                </button>
                <ul>
                  {benefits[plan].map((item) => (
                    <li key={item}>
                      <Check aria-hidden size={16} strokeWidth={3} />
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
