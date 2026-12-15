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
      ?.filter((w) => w.length > 1 && !stop.has(w)) || []
  );
}
export function photoQuery(value: string) {
  const tokens = words(value);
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
export function explicitPhotoSubject(text: string): string | null {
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
      /(?:^|[.!?\n]\s*)(?:покажи|найди|скинь|пришли|отправь)\s+(?:мне\s+)?(?:реальн[а-яё]*\s+)?(?:фото|фотку|фотки|фотографию|фотографии|картинки|картинку|изображения|изображение)\s+([^?!\n]{2,160})/i,
    ) ||
    text.match(
      /^(?:покажи|show)\s+(?:(?:мне|me|a)\s+)*((?:кота|кошку|котика|cat|dog|собаку))[.!?]*$/i,
    ) ||
    text.match(/(?:^|[.!?\n]\s*)как\s+выгляд(?:ит|ят)\s+([^?!\n]{2,160})/i) ||
    text.match(
      /(?:^|[.!?\n]\s*)(?:show|find|send)\s+(?:me\s+)?(?:(?:a|real)\s+)*(?:photo|picture|image)s?\s+(?:of\s+)?([^?!\n]{2,160})/i,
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
  return subject && words(subject).length ? subject : null;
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
