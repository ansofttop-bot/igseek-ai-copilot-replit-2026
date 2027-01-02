/** Optional schemas for a normal Chat turn. Only the model can decide to call
 * one. No account actions, connectors or paid modes are enabled here. */
export function optionalChatTools(prompt: string) {
  const names = new Set<string>();
  const q = prompt.trim();
  if (!q || /<!--IGFILE:|data:image\/|^`{3}|^(?:без инструментов|не используй инструменты|no tools|do not use tools)/iu.test(q)) return names;

  if (/\d/u.test(q)) {
    if (/(?:переведи|пересчитай|конверт|сколько в|convert|how many|\d\s*(?:км|мм|см|мг|кг|фут|миль|дюйм|градус|°|km|cm|mm|mg|kg|ft|mph|mi|hz|ghz|mhz|m\/s)|\d\s*\S+\s+(?:в|to|in)\s+\S+)/iu.test(q)) names.add("convert_units");
    if (/(?:корреляц|прирост|темп\S* роста|процент\S* изменени|выросл|на сколько процентов|cagr|pearson|correlation|growth|percent(?:age)? change)/iu.test(q)) names.add("analyze_data");
  }
  if (/(?:скачиваем|для скачивания|одним файлом|отдельн\S* файл|downloadable|as an attachment|(?:сохрани|пришли|оформи|экспортируй|создай|save|export|attach|create).{0,80}\.(?:txt|md|html|json|csv|py|tsx?|jsx?|css)(?:$|[\s,!?]))/iu.test(q)) names.add("create_artifact");

  // Restrict optional external lookups to short, public information requests.
  if (q.length <= 400 && !declinesChatSearch(q) &&
      /^(?:кто|что|где|когда|сколько|како|кака|каки|чей|чья|как изменил|узнай|проверь|сравни|погода|стоимость|тариф|расписание матч|what|who|where|when|how much|how many|which|compare|check|weather|latest|current)/iu.test(q) &&
      !/[\n@`]|https?:\/\/|(?:парол|секрет|токен|password|token|secret|api.key)/iu.test(q) &&
      /(?:сейчас|сегодня|вчера|на этой неделе|последн\S* верси|релиз|актуальн|свежи|расписание матч|погода|стоимость|тариф|\b(?:today|currently|latest|recent|release|pricing|weather|this week)\b)/iu.test(q)) {
    names.add("web_search");
  }
  return names;
}

export function declinesChatSearch(text: string) {
  return /(?:без (?:инструмент|интернет|поиск|гугл|доступа к сети)|не (?:используй инструменты|ищи|гугли|пользуйся поиском|используй (?:интернет|поиск|сеть)|выходи в (?:интернет|сеть))|\b(?:offline|no (?:web|search|internet|tools)|without (?:the )?(?:web|internet|search)|(?:don't|don’t|do not) (?:browse|search|google|use (?:the )?(?:internet|web|search)))\b)/iu.test(text);
}
