const stop = new Set(
  "please just find send real мне фотка фотку фотографию картинку photo photos picture pictures image images show me of the a an how does look like фото фотки фотография фотографии картинка картинки изображение изображения покажи найди скинь пришли как выглядит выглядят пожалуйста реальный реальная реальные of in on and и в на с для".split(
    " ",
  ),
);
function words(value: string) {
  return (
    value
      .normalize("NFKC")
      .toLowerCase()
      .replace(/ё/g, "е")
      .match(/[\p{L}\p{N}]+/gu)
      ?.filter((w) => (w.length > 1 || /^\p{N}$/u.test(w)) && !stop.has(w)) || []
  );
}
// Only a standalone negative instruction to create/edit a visual can be
// ignored for a positive lookup. Do not remove arbitrary quoted text,
// "without images", or a negated search/display instruction.
const negativeCreationClause = String.raw`(?:не\s+(?:(?:надо|нужно)\s+)?(?:генерируй(?:те)?|генерировать|сгенерируй(?:те)?|сгенерировать|рисуй(?:те)?|рисовать|нарисуй(?:те)?|нарисовать|создавай(?:те)?|создавать|создай(?:те)?|создать|редактируй(?:те)?|редактировать|отредактируй(?:те)?|отредактировать)(?:\s+(?:(?:мне|новое|новую|своё|свое|свою)\s+)*(?:изображени[а-яё]+|картин[а-яё]+|фото(?:графи[а-яё]*)?|фотк[а-яё]+|рисун[а-яё]+|его|её|их))?|(?:do not|don't|don’t|never)\s+(?:generate|create|draw|edit|make)(?:\s+(?:(?:an?|the|any|new|your own)\s+)*(?:images?|pictures?|photos?|photographs?|illustrations?|it|them))?)`;

export function stripPhotoCreationDenial(value: string): string {
  const clean = value.trim();
  const leading = new RegExp(String.raw`^${negativeCreationClause}(?:\s*[,.;!?]\s*(?:(?:но|а|but|и|and)\s+)?|\s+(?:но|а|but)\s+)`, "iu");
  const trailing = new RegExp(String.raw`(?:\s*[,.;!?]\s*|\s+(?:и|но|а|and|but)\s+)(?:(?:но|а|but|и|and)\s+)?${negativeCreationClause}\s*[.!?]*$`, "iu");
  return clean.replace(leading, "").replace(trailing, "").trim();
}

// A named Wikimedia source is an actual restriction, not a subject token.
// Keep the original query for the UI, but search only for its subject.
export function wikiPhotoScope(value: string): { subject: string; wikiOnly: boolean; commonsOnly: boolean } {
  const clean = value.trim();
  // Only inspect a bounded suffix for the short, explicit source directive.
  const tail = clean.slice(-96);
  const commons = /\s+(?:в|из|на|с|со|in|on|from)\s+(?:wikimedia\s+commons|викисклад(?:а|е)?)\s*[.!?]*$/iu.exec(tail);
  const match = commons ?? /\s+(?:(?:в|из|на)\s+(?:википеди[ию]|википедия|wikipedia)|(?:in|on|from)\s+wikipedia)\s*[.!?]*$/iu.exec(tail);
  return match
    ? { subject: clean.slice(0, clean.length - tail.length + match.index).trim(), wikiOnly: true, commonsOnly: Boolean(commons) }
    : { subject: clean, wikiOnly: false, commonsOnly: false };
}

export function boundedPhotoLookupQuery(value: string, wikiOnly: boolean | "commons" = false): string {
  const scoped = wikiPhotoScope(value);
  // A model's alternate spelling cannot drop the user's narrower source.
  const source = wikiOnly === "commons" || scoped.commonsOnly ? " from Wikimedia Commons" : " from Wikipedia";
  return wikiOnly || scoped.wikiOnly
    ? scoped.subject.slice(0, 160 - source.length).trimEnd() + source
    : scoped.subject.slice(0, 160);
}

export function photoQuery(value: string) {
  const tokens = words(wikiPhotoScope(value).subject);
  // Remove presentation hints, retaining subject modifiers (red panda ≠ panda).
  const subject = tokens.filter(
    (w) => !/^(?:cute|beautiful|милый|милого|красивый|красивого)$/u.test(w),
  );
  return photoSearchTerm((subject.length ? subject : tokens).join(" "));
}

// Short nouns and common fleeting vowels are lost by suffix-only stemming.
const shortForms = new Map([
  ["осла", "осел"],
  ["ослы", "осел"],
  ["ослов", "осел"],
  ["ослу", "осел"],
  ["орла", "орел"],
  ["орлов", "орел"],
  ["козла", "козел"],
  ["льва", "лев"],
  ["пса", "пес"],
  ["псов", "пес"],
  ["слона", "слон"],
  ["тигра", "тигр"],
]);
export function photoSearchTerm(query: string) {
  return query
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[а-я]+/g, (word) => shortForms.get(word) ?? word);
}
function stem(w: string) {
  if (shortForms.has(w)) return shortForms.get(w)!;

  if (
    /^(?:кот|кота|котика|котик|коту|коты|котов|кошка|кошки|кошку|кошек|cats?)$/u.test(
      w,
    )
  )
    return "cat";
  if (/^(?:домашн(?:ий|яя|его|ей|юю|ие)|domestic)$/u.test(w)) return "domestic";
  return /[а-я]/.test(w) && w.length >= 5
    ? w.replace(
        /(?:ами|ями|ого|ему|ыми|ими|ах|ях|ов|ев|ам|ям|ом|ем|ой|ая|ые|ий|ый|ое|ую|а|я|ы|и|у|ю|е|о)$/u,
        "",
      )
    : w;
}
export const noPhotoLookup = /(?:не\s+(?:(?:надо|нужно)\s+)?(?:ищи(?:те)?|искать|найди(?:те)?|находить|показывай(?:те)?|покажи(?:те)?|показывать|присылай(?:те)?|пришли(?:те)?|отправляй(?:те)?|отправь(?:те)?)|\b(?:do not|don't|don’t|never)\s+(?:search|look\s+for|find|show|send|display)\b)/iu;

export function explicitPhotoSubject(text: string): string | null {
  text = stripPhotoCreationDenial(text);
  if (noPhotoLookup.test(text)) return null;
  if (
    /(?:нарисуй|сгенерируй|создай|generate|draw|create|edit|отредактируй)/i.test(
      text,
    )
  )
    return null;
  text = text
    .trim()
    .replace(
      /^(?:(?:ладно|просто|тогда|пожалуйста|окей|just|please)[, ]+)+/i,
      "",
    );
  const m =
    text.match(
      /(?:^|[.!?\n]\s*)(?:(?:найди|поищи)\s+и\s+покажи|покажи|найди|поищи|скинь|пришли|отправь)\s+(?:мне\s+)?(?:(?:реальн|настоящ)[а-яё]*\s+)?(?:фото|фотку|фотки|фотографию|фотографии|картинки|картинку|изображения|изображение)\s+([^?!\n]{2,160})/i,
    ) ||
    text.match(
      /^(?:покажи|show)\s+(?:(?:мне|me|a)\s+)*((?:кота|кошку|котика|cat|dog|собаку))[.!?]*$/i,
    ) ||
    text.match(/(?:^|[.!?\n]\s*)как\s+выгляд(?:ит|ят)\s+([^?!\n]{2,160})/i) ||
    // A compound retrieval-and-display command needs an explicit subject
    // introduced by "of"; "find and show a photo editing app" is not one.
    text.match(
      /(?:^|[.!?\n]\s*)(?:find|search\s+for|look\s+for)\s+and\s+show\s+(?:me\s+)?(?:(?:a|an|real|actual)\s+)*(?:photographs?|photos?|pictures?|images?)\s+of\s+([^?!\n]{2,160})/i,
    ) ||
    text.match(
      /(?:^|[.!?\n]\s*)(?:show|find|send)\s+(?:me\s+)?(?:(?:a|an|real|actual)\s+)*(?:photographs?|photos?|pictures?|images?)\s+(?!(?:editing|editor|generator|generation|caption|description|metadata|search|recognition|analysis|workshop|class)\b)(?:of\s+)?([^?!\n]{2,160})/i,
    ) ||
    // With "search/look for" require "of": a photo editor, image search
    // engine or photo workshop is not a request for a photo of that thing.
    text.match(
      /(?:^|[.!?\n]\s*)(?:search\s+for|look\s+for)\s+(?:(?:a|an|real|actual)\s+)*(?:photographs?|photos?|pictures?|images?)\s+of\s+([^?!\n]{2,160})/i,
    ) ||
    text.match(
      /(?:^|[.!?\n]\s*)what\s+(?:does|do)\s+(.{2,120}?)\s+look\s+like/i,
    );
  const subject = m?.[1]
    ?.split(
      /(?:[,;]?\s+(?:и|and)\s+(?:объясни|расскажи|напиши|опиши|explain|tell|describe)|[.!?]\s+\S)/i,
      1,
    )[0]
    ?.replace(/[.,;:]+$/, "")
    .trim();
  if (!subject || !words(subject).length) return null;
  // A long subject can clip off an explicit source at the capture boundary.
  // Never downgrade that source into an unrestricted lookup.
  const scope = wikiPhotoScope(text);
  if (m?.[1].length === 160 && scope.wikiOnly && !wikiPhotoScope(subject).wikiOnly)
    return boundedPhotoLookupQuery(subject, scope.commonsOnly ? "commons" : true);
  return subject;
}
// A page-image title is the identity of the *article*. A file caption is
// descriptive metadata, so don't penalise ordinary modifiers in other catalogs.
export function exactPhotoArticle(query: string, title: string): boolean {
  const subject = words(photoQuery(query)).map(stem);
  const article = words(title).map(stem);
  return subject.length > 0 && subject.length === article.length &&
    subject.every((token, i) => token === article[i]);
}
export function photoMatches(query: string, title: string): boolean {
  const q = [...new Set(words(photoQuery(query)).map(stem))];
  const candidate = words(title).map(stem);
  if (!q.length || !candidate.length) return false;
  if (q.length === 2 && q.includes("domestic") && q.includes("cat") && candidate.join("") === "cat") return true;
  // Match a subject phrase as a unit. Unrelated place and attraction names
  // elsewhere in the same file title can otherwise match a two-word query.
  return candidate.some((_, i) => q.every((word, j) => word === candidate[i + j]));
}
export function safePhotoUrl(raw: unknown): raw is string {
  if (typeof raw !== "string" || raw.length > 2048) return false;
  try {
    const u = new URL(raw);
    return (
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      !/^(localhost|\d+\.\d+\.\d+\.\d+|\[.*\])$/i.test(u.hostname) &&
      !/\.(svg|pdf|gif|webm|ogv)(?:$|\?)/i.test(u.pathname) &&
      !/flag_of_|coat_of_arms|locator_map|pictogram|commons-logo/i.test(
        u.pathname,
      )
    );
  } catch {
    return false;
  }
}
