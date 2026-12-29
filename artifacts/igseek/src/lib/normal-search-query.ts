// Normal search is not Deep Research: remove framing, not subject terms.
// Return at most one optional, more focused retry. Neither candidate is
// shortened to a keyword prefix, translated, spell-corrected or expanded.
export interface NormalWebQuery {
  query: string;
  variants: string[];
  isNews: boolean;
}

const POLITE = /^(?:пожалуйста|please|por favor|s'il (?:te|vous) plaît|bitte)(?:[\s,:;!]+|$)/iu;
const COMMAND = /^(?:(?:можешь|можете)\s+(?:найти|поискать)|найди(?:те)?|поищи(?:те)?|подскажи(?:те)?|скажи(?:те)?|(?:could|can|would)\s+you\s+(?:please\s+)?(?:(?:find\s+out\s+about|find)|look\s+up|search\s+(?:the\s+(?:web|internet)\s+)?for)|look\s+up|find\s+out\s+about|find|search\s+(?:the\s+(?:web|internet)\s+)?for|search(?=\s*:)|busca(?:r)?|encuentra|cherche(?:r|z)?|recherche(?:r|z)?\s+sur\s+(?:le\s+web|internet)|(?:suche|such)\s+nach)(?:[\s,:;!]+|$)/iu;
const MEDIUM = /^(?:в\s+(?:интернете|сети)|на\s+просторах\s+интернета|on\s+the\s+(?:web|internet)|online|en\s+internet|sur\s+(?:le\s+web|internet)|im\s+(?:internet|web))(?:[\s,:;]+|$)/iu;
const INFO = /^(?:(?:информаци(?:ю|я)|сведения|инфу)\s+(?:обо?|о|про)|(?:some\s+)?(?:information|info|details|facts)\s+(?:about|on)|(?:información|datos)\s+(?:sobre|acerca\s+de)|(?:des\s+)?(?:informations?|renseignements?)\s+sur|(?:informationen|infos)\s+(?:über|zu))\s+/iu;
// Only in an unquoted Russian "information about ..." request. A city name
// stays exactly as typed (even if inflected); only the generic type word is
// restored to its dictionary form. Don't reinterpret an arbitrary title.
// This avoids grammar-oriented results for "[city in prepositional case] X".
const RU_ABOUT = /^(?:информаци(?:ю|я)|сведения|инфу)\s+(?:обо?|о|про)\s+/iu;
const CITY_TYPE = /^городе(?=\s+)/iu;
const NAMED_PLACE = /^(?:[\p{Lu}\p{Lo}]|["«“„])/u;
const TAIL = /\s+на\s+просторах\s+интернета\s*[?.!]?$/iu;
const QUESTION = /^(?:what\s+(?:is|are)|who\s+(?:is|was)|что\s+(?:это\s+)?такое|кто\s+так(?:ой|ая|ие)|qué\s+es|was\s+ist|qu['’]est-ce\s+que)\s+/iu;
const QUOTES = /"[^"\n]*"|«[^»\n]*»|“[^”\n]*”|„[^“”\n]*[“”]/gu;
const NEWS_WORD = "(?:news|headlines|новости|новостей|новостях|новостям|noticias|actualit[ée]s|nachrichten|schlagzeilen)";
const NEWS_MOD = "(?:(?:latest|breaking|top|daily|recent|today['’]s|последни[ехм]+|свежи[ехм]+|главны[ехм]+|сегодняшни[ехм]+|актуальны[ехм]+|обзор|сводка|сводку|últimas|dernières|aktuelle)\\s+)*";
const NEWS_START = new RegExp("^" + NEWS_MOD + NEWS_WORD + "(?=$|[\\s:,.!?])", "iu");
const NEWS_END = new RegExp("(?:^|\\s)" + NEWS_MOD + NEWS_WORD + "(?:\\s+(?:today|сегодня|hoy|heute))?[.!?]?$", "iu");
const NO_NEWS = new RegExp("(?:^|[\\s(])(?:no|not|without|не|без|sin|sans|keine?)\\s+" + NEWS_MOD + NEWS_WORD + "(?=$|[\\s:,.!?)])", "iu");
const POSSESSIVE_TOPIC = /^(?:news|headlines)\s+(?:app|apps|api|apis|agency|agencies|outlet|outlets|site|sites|website|websites|channel|channels|feed|feeds|literacy|coverage\s+of\s+the\s+term)(?=$|[\s:,.!?])/iu;
const exactEmpty = (): NormalWebQuery => ({ query: "", variants: [], isNews: false });

function newsRequested(q: string): boolean {
  // A quoted title, operator value, or explicit exclusion isn't a request
  // for a news feed. Don't treat 'today', 'current', or a date alone as news.
  const unquoted = q.replace(QUOTES, " ").replace(/(?:^|\s)(?:-|\w+:)\S+/gu, " ").trim();
  if (!unquoted || NO_NEWS.test(unquoted) || POSSESSIVE_TOPIC.test(unquoted)) return false;
  if (NEWS_START.test(unquoted)) return true;
  if (/^(?:[A-Z][\p{L}\p{N}&.-]*\s+){1,4}News$/u.test(unquoted)) return false;
  return NEWS_END.test(unquoted);
}

export function normalizeWebQuery(raw: string): NormalWebQuery {
  // Never truncate an overlong request: a constraint could be at the end.
  if (!raw || raw.length > 4096) return exactEmpty();
  let query = raw.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  query = query.replace(POLITE, "").trim();
  const afterCommand = query.replace(COMMAND, "");
  const hasCommand = afterCommand !== query;
  query = afterCommand.replace(POLITE, "").trim();
  if (hasCommand) {
    // "Internet of Things"/"интернет вещей" is not a transport wrapper.
    const noMedium = query.replace(MEDIUM, "").trim();
    // "online banking" / "в сети магазинов" may be the actual topic.
    const ambiguousMedium = /^(?:online|в\s+сети|в\s+интернете\s+вещей)(?=$|\s)/iu.test(query);
    if (!ambiguousMedium || INFO.test(noMedium) || newsRequested(noMedium)) query = noMedium;
    const russianAbout = RU_ABOUT.test(query);
    query = query.replace(INFO, "").trim();
    if (russianAbout && CITY_TYPE.test(query) && NAMED_PLACE.test(query.replace(CITY_TYPE, "").trim())) {
      query = query.replace(CITY_TYPE, "город");
    }
    // Only strip a final transport clause outside a literal search phrase.
    const outside = query.replace(QUOTES, match => " ".repeat(match.length));
    const tail = TAIL.exec(query);
    if (tail && !/["«»“”„]/u.test(outside.slice(0, tail.index))) query = query.slice(0, tail.index).trim();
  }
  if (!query || !/[\p{L}\p{N}\p{S}]/u.test(query)) return exactEmpty();

  const variants = [query];
  // For a direct definition question, a second provider can query its whole
  // subject. For a typographically quoted phrase use ASCII exact search.
  // Never remove 'vs', exclusions, entity qualifiers, dates, or site:.
  const ascii = query.replace(QUOTES, q => '"' + q.slice(1, -1) + '"');
  const retry = ascii !== query ? ascii : query.replace(QUESTION, "").trim();
  if (retry && retry !== query && /[\p{L}\p{N}]/u.test(retry)) variants.push(retry);
  return { query, variants, isNews: newsRequested(query) };
}
