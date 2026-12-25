import type { ComponentProps } from 'react';
import { ListChecks } from 'lucide-react';
import { ToolProgress } from '@/components/workspace/ToolProgress';
import { useLang, type LangCode } from '@/lib/i18n';
import '../../styles/assistant-receipts.css';

// The existing detail sheet retains the original event, status, localization and keyboard handling.
const copy: Record<LangCode, [string, string]> = {
  en: ['Tool activity', 'Actions reported as done'],
  ru: ['Действия инструментов', 'Выполнено действий'],
  es: ['Actividad de herramientas', 'Acciones completadas'],
  fr: ['Activité des outils', 'Actions terminées'],
  ar: ['نشاط الأدوات', 'الإجراءات المكتملة'],
};
export function AssistantToolReceipt(props: ComponentProps<typeof ToolProgress>) {
  const [title, label] = copy[useLang()];
  const items = props.items ?? [];
  const count = items.filter(item => item.state === 'complete').length;
  return <div className={items.length ? 'ig-assistant-receipt' : undefined} style={items.length ? undefined : {display:'contents'}}>
    {items.length > 0 && <div className="ig-assistant-receipt__head">
      <span><ListChecks size={15} aria-hidden="true"/>{title}</span>
      {items.length > 1 && <span>{label}: <bdi>{count} / {items.length}</bdi></span>}
    </div>}
    <ToolProgress {...props}/>
  </div>;
}
