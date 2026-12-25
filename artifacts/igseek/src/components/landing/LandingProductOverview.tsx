import type { LangCode } from "@/lib/i18n";
import { LANDING_COPY } from "./product-copy";

/** Product information visible to guests only, below the existing sample and CTA. */
export function LandingProductOverview({ lang }: { lang: LangCode }) {
  const copy = LANDING_COPY[lang];
  return <section data-igseek-public-features="" aria-label={copy.heading}
    className="mt-7 grid min-w-0 w-full max-w-[42rem] gap-3 border-t border-border px-3 pt-4 text-start sm:px-5">
    <h2 className="text-base font-semibold leading-snug text-foreground">{copy.heading}</h2>
    <dl className="grid min-w-0 gap-4 sm:grid-cols-2">
      {copy.features.map(([label, description]) => <div key={label} className="min-w-0 break-words">
        <dt className="text-sm font-semibold text-foreground">{label}</dt>
        <dd className="mt-1 text-sm leading-relaxed text-muted-foreground">{description}</dd>
      </div>)}
    </dl>
    <div className="text-xs leading-relaxed text-muted-foreground">{copy.note}</div>
  </section>;
}
