import { useState } from "react";
import { ArrowUpRight, Code2, Feather, ListChecks } from "lucide-react";
import { examples } from "@/lib/start-examples";

const icons = [ListChecks, Feather, Code2];

export function StartExamples({ ru, pick, demo }: {
  ru: boolean;
  pick: (prompt: string) => void;
  demo: () => void;
}) {
  const [index, select] = useState(0);
  const items = examples[ru ? "ru" : "en"];
  const [, prompt, sample] = items[index];
  return (
    <div className="seek-start">
      <div role="group" aria-label={ru ? "Примеры задач" : "Sample tasks"}>
        {items.map(([name], i) => {
          const Icon = icons[i];
          return <button key={name} type="button" aria-pressed={i === index} onClick={() => select(i)}>
            <Icon size={16} aria-hidden />{name}
          </button>;
        })}
      </div>
      <article aria-live="polite" aria-atomic="true">
        <strong>{prompt}</strong>
        <small>{ru ? "Пример ответа" : "Sample response"}</small>
        <span>{sample}</span>
      </article>
      <footer>
        <button type="button" onClick={() => pick(prompt)}>
          {ru ? "Вставить запрос" : "Use prompt"} <ArrowUpRight size={16} aria-hidden />
        </button>
        <button type="button" onClick={demo}>{ru ? "Демо чата" : "Chat demo"}</button>
      </footer>
    </div>
  );
}
