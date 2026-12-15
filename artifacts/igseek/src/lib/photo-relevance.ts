const stop = new Set(
  "please just find send real фотка фотку фотографию картинку photo photos picture pictures image images show me of the a an how does look like фото фотки фотография фотографии картинка картинки изображение изображения покажи найди скинь пришли как выглядит выглядят пожалуйста реальный реальная реальные of in on and и в на с для".split(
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
  return (subject.length ? subject : tokens).join(" ");
}

function stem(w: string) {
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
      /(?:^|[.!?\n]\s*)(?:покажи|найди|скинь|пришли)\s+(?:мне\s+)?(?:реальн[а-яё]*\s+)?(?:фото|фотку|фотки|фотографию|фотографии|картинки|картинку|изображения|изображение)\s+([^?!\n]{2,160})/i,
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
  const subject = m?.[1]?.replace(/[.,;:]+$/, "").trim();
  return subject && words(subject).length ? subject : null;
}
export function photoMatches(query: string, title: string): boolean {
  const q = [...new Set(words(photoQuery(query)).map(stem))];
  const candidate = words(title).map(stem);
  if (!q.length || !candidate.length) return false;
  return q.every(
    (w) =>
      candidate.includes(w) ||
      (w === "domestic" && q.includes("cat") && candidate.length === 1),
  );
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
