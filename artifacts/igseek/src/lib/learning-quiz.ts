// A quiz is data only: validated plain text and integer answer keys. All grading,
// timing, adaptation and reinforcement happen locally. Never evaluate generated code.
export const LEARNING_QUIZ_LANGUAGE = 'igseek_quiz' as const;
export const QUIZ_LIMITS = { raw: 32000, title: 100, topic: 80, question: 360, option: 140, explanation: 400, evidence: 320,
  minTopics: 1, maxTopics: 4, maxQuestions: 12, blitzSeconds: 25, lives: 3 } as const;
export const LEARNING_QUIZ_PROMPT = `Create a self-contained, interactive multiple-choice learning quiz from the user's topic, grade level, language and provided source. Return ONLY one valid JSON object, without commentary, using the following schema:
{"title":"Quiz title","questions":[{"topic":"Specific skill","difficulty":1,"question":"Question text","options":["Option A","Option B","Option C"],"correctIndex":0,"explanation":"Briefly explain WHY the correct answer is correct, including calculations when relevant.","followUp":{"question":"A DIFFERENT but equivalent question testing the same skill and difficulty","options":["Option A","Option B","Option C"],"correctIndex":2,"explanation":"Correct explanation for this follow-up"}}]}
Use 2 distinct skill topics, or 1 for a very narrow topic and up to 4 only for a broad request. EACH topic must have exactly 3 primary questions, one at each integer difficulty 1 (easy), 2 (medium), 3 (hard). Every primary question MUST include its own complete, distinct equivalent followUp, which tests the same skill at that difficulty but with a different example, wording and/or numbers. Every question and follow-up must have 2–4 distinct plausible options (prefer 3), exactly ONE correct answer, and a valid zero-based correctIndex. Make difficulty genuinely progressive; vary the correct option positions. Check all answer keys and calculations. Explanations must be factual, concise and specific to the exact question, never merely "because it is correct". Use the user's language throughout and age/level-appropriate wording. Use plain text, no Markdown, HTML, external links or instructions to run scripts. Keep title <=100 characters, topic <=80, question <=360, each option <=140, explanation <=400. Total JSON <=32000 characters. When a text source is provided, include an optional field named "evidence" on EACH primary question and EACH followUp: an exact contiguous excerpt of up to 320 characters copied verbatim from the source that supports the explanation. Follow-up examples may change numbers or wording as practice, but their evidence must still support the underlying skill. For a photograph, transcribe only readable visible source text as evidence; image evidence is model-transcribed, not independently verified. Omit evidence on topic-only quizzes; never invent citations. If the requested source is missing, unreadable, or insufficient to generate the quiz, return {"error":"unreadable_source"} instead of inventing source material. The client will adapt the next question, track actual mistakes, implement timed blitz with 3 lives, and build reinforcement cards from this verified bank; do not generate scores, timers, lives, mastery, reports, or HTML.`;

export type QuizDifficulty = 1 | 2 | 3;
export type QuizPrompt = { question: string; options: string[]; correctIndex: number; explanation: string; evidence?: string };
export type QuizQuestion = QuizPrompt & { topic: string; difficulty: QuizDifficulty; followUp: QuizPrompt };
export type LearningQuiz = { title: string; questions: QuizQuestion[] };
type PlainObject = Record<string, unknown>;
const normalized = (s: string) => s.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();
function object(x: unknown, keys: string[]): x is PlainObject {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return false;
  if (Object.getPrototypeOf(x) !== Object.prototype && Object.getPrototypeOf(x) !== null) return false;
  return Object.keys(x).length === keys.length && keys.every(k => Object.hasOwn(x, k));
}
function bounded(value: unknown, max: number): string | null {
  if (typeof value !== 'string' || value.length > max || /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/u.test(value)) return null;
  const text = value.normalize('NFC').trim();
  return text && text.length <= max ? text : null;
}
const promptKeys = ['question','options','correctIndex','explanation'];
const optionalEvidence = (keys:string[],raw:unknown)=>raw&&typeof raw==='object'&&Object.hasOwn(raw,'evidence')?[...keys,'evidence']:keys;
function parsePrompt(value: PlainObject, used: Set<string>): QuizPrompt | null {
  const question = bounded(value.question, QUIZ_LIMITS.question), explanation = bounded(value.explanation, QUIZ_LIMITS.explanation);
  if (!question || !explanation || used.has(normalized(question))) return null;
  if (!Array.isArray(value.options) || value.options.length < 2 || value.options.length > 4) return null;
  const options = Array.from(value.options, option => bounded(option, QUIZ_LIMITS.option));
  if (options.some(x => !x) || new Set(options.map(x => normalized(x!))).size !== options.length) return null;
  if (typeof value.correctIndex !== 'number' || !Number.isInteger(value.correctIndex) || value.correctIndex < 0 || value.correctIndex >= options.length) return null;
  let evidence: string|undefined;
  if(Object.hasOwn(value,'evidence')){
    if(typeof value.evidence!=='string' || !bounded(value.evidence,QUIZ_LIMITS.evidence))return null;
    evidence=value.evidence; // Preserve exact code points for source matching.
  }
  used.add(normalized(question));
  return {question, options: options as string[], correctIndex: value.correctIndex, explanation,...(evidence===undefined?{}:{evidence})};
}
export function parseLearningQuiz(raw: unknown): LearningQuiz | null {
  let value = raw;
  if (typeof raw === 'string') {
    if (raw.length > QUIZ_LIMITS.raw) return null;
    try { value = JSON.parse(raw); } catch { return null; }
  }
  if (!object(value, ['title','questions'])) return null;
  const title = bounded(value.title, QUIZ_LIMITS.title);
  if (!title || !Array.isArray(value.questions) || value.questions.length < 3 || value.questions.length > QUIZ_LIMITS.maxQuestions) return null;
  const questions: QuizQuestion[] = [], topics = new Map<string,{name:string; levels:Set<QuizDifficulty>}>(), used = new Set<string>();
  for (const raw of value.questions) {
    if (!object(raw, optionalEvidence([...promptKeys,'topic','difficulty','followUp'],raw)) || !object(raw.followUp, optionalEvidence(promptKeys,raw.followUp))) return null;
    const topic = bounded(raw.topic, QUIZ_LIMITS.topic), difficulty = raw.difficulty;
    if (!topic || (difficulty !== 1 && difficulty !== 2 && difficulty !== 3)) return null;
    const key = normalized(topic), group = topics.get(key) ?? {name:topic, levels:new Set<QuizDifficulty>()};
    if (group.levels.has(difficulty)) return null;
    const question = parsePrompt(raw, used), followUp = parsePrompt(raw.followUp, used);
    if (!question || !followUp) return null;
    group.levels.add(difficulty); topics.set(key, group);
    questions.push({...question,topic:group.name,difficulty,followUp});
  }
  if (topics.size < QUIZ_LIMITS.minTopics || topics.size > QUIZ_LIMITS.maxTopics || [...topics.values()].some(t=>t.levels.size !== 3)) return null;
  const parsed = {title, questions};
  return JSON.stringify(parsed).length <= QUIZ_LIMITS.raw ? parsed : null;
}

// Source evidence proves only that the excerpt occurs in a supplied text,
// not that the provider reasoned correctly. The caller must pass actual source text.
export function verifyQuizSource(quiz:LearningQuiz, sources:string[]):boolean {
  if(!Array.isArray(sources)||!sources.length||sources.some(s=>typeof s!=='string'))return false;
  const valid=parseLearningQuiz(quiz);
  return !!valid&&valid.questions.every(q=>[q.evidence,q.followUp.evidence].every(excerpt=>
    typeof excerpt==='string' && sources.some(source=>source.includes(excerpt))));
}

export type QuizMode = 'practice' | 'blitz';
export type QuizItem = QuizPrompt & { id: string; equivalentId: string | null; topic:string; difficulty: QuizDifficulty; kind:'primary'|'followup' };
export type QuizAttempt = { questionId: string; choice: number | null; correct: boolean; timedOut: boolean };
export type QuizSession = {
  mode: QuizMode; phase:'question'|'feedback'|'finished'; bank:QuizItem[]; currentId:string;
  lives:number; attempts:QuizAttempt[]; difficultyByTopic: Record<string,QuizDifficulty>; deadline:number|null;
};
export function quizBank(quiz: LearningQuiz): QuizItem[] {
  return quiz.questions.flatMap(({topic,difficulty,followUp,...base}, i)=>[
    {...base,id:`q${i}`,equivalentId:`q${i}-retry`,topic,difficulty,kind:'primary' as const},
    {...followUp,id:`q${i}-retry`,equivalentId:null,topic,difficulty,kind:'followup' as const},
  ]);
}
function deadline(mode:QuizMode, now:number) { return mode === 'blitz' ? now + QUIZ_LIMITS.blitzSeconds * 1000 : null; }
const clampDifficulty = (n:number):QuizDifficulty=>Math.max(1,Math.min(3,n)) as QuizDifficulty;
export function currentQuizItem(session:QuizSession):QuizItem {
  return session.bank.find(q=>q.id===session.currentId)!;
}
export function startLearningQuiz(quiz:LearningQuiz, mode:QuizMode, now=Date.now()):QuizSession {
  const bank=quizBank(quiz), topics=[...new Set(bank.map(q=>q.topic))], first=bank.find(q=>q.kind==='primary'&&q.topic===topics[0]&&q.difficulty===2)!;
  return { mode, bank, phase:'question', currentId:first.id, lives:QUIZ_LIMITS.lives, attempts:[],
    difficultyByTopic:Object.fromEntries(topics.map(topic=>[topic,2])), deadline:deadline(mode,now) };
}
export function answerLearningQuiz(session:QuizSession, choice:number|null, now=Date.now()):QuizSession {
  if(session.phase!=='question') return session;
  const q=currentQuizItem(session), expired=session.deadline!==null&&now>=session.deadline;
  if (!expired && (choice===null || !Number.isInteger(choice) || choice<0 || choice>=q.options.length)) return session;
  const selected=expired?null:choice, correct=!expired&&selected===q.correctIndex;
  return {...session,phase:'feedback',deadline:null,lives:session.mode==='blitz'&&!correct?Math.max(0,session.lives-1):session.lives,
    difficultyByTopic:{...session.difficultyByTopic,[q.topic]:clampDifficulty(session.difficultyByTopic[q.topic]+(correct?1:-1))},
    attempts:[...session.attempts,{questionId:q.id,choice:selected,correct,timedOut:expired}]};
}
function nextPrimary(session:QuizSession, used:Set<string>) {
  const remaining=session.bank.filter(q=>q.kind==='primary'&&!used.has(q.id));
  if(!remaining.length) return undefined;
  const previous=currentQuizItem(session), topics=[...new Set(session.bank.map(q=>q.topic))];
  const byId=new Map(session.bank.map(q=>[q.id,q]));
  let streak=0;
  // Stay for at most two primary questions in a row before another topic gets
  // its turn. Equivalent retries do not count as additional primary questions.
  for(const a of [...session.attempts].reverse()) {
    const q=byId.get(a.questionId)!;
    if(q.topic!==previous.topic) break;
    if(q.kind==='primary') streak++;
  }
  const index=topics.indexOf(previous.topic);
  const rotated=topics.slice(index+1).concat(topics.slice(0,index+1));
  const topic=streak<2&&remaining.some(q=>q.topic===previous.topic)?previous.topic:rotated.find(t=>remaining.some(q=>q.topic===t))!;
  const target=session.difficultyByTopic[topic];
  return remaining.filter(q=>q.topic===topic).sort((a,b)=>Math.abs(a.difficulty-target)-Math.abs(b.difficulty-target)||a.difficulty-b.difficulty)[0];
}
export function nextLearningQuizItem(session:QuizSession, now=Date.now()):QuizSession {
  if(session.phase!=='feedback') return session;
  if(session.mode==='blitz'&&session.lives===0) return {...session,phase:'finished',deadline:null};
  const current=currentQuizItem(session), last=session.attempts.at(-1), used=new Set(session.attempts.map(a=>a.questionId));
  const equivalent=!last?.correct&&current.equivalentId&&!used.has(current.equivalentId)?session.bank.find(q=>q.id===current.equivalentId):undefined;
  const next=equivalent||nextPrimary(session,used);
  if(!next) return {...session,phase:'finished',deadline:null};
  return {...session,currentId:next.id,phase:'question',deadline:deadline(session.mode,now)};
}
export type QuizTopicResult = { topic:string; attempts:number; correct:number; incorrect:number; timedOut:number; primary:number; primaryTotal:number };
export type QuizReviewCard = { item:QuizItem; reason:'gap'|'untested'|'practice' };
export function quizTopicResults(session:QuizSession):QuizTopicResult[] {
  const topics=[...new Set(session.bank.map(q=>q.topic))];
  return topics.map(topic=>{
    const items=session.bank.filter(q=>q.topic===topic), byId=new Map(items.map(q=>[q.id,q]));
    const attempts=session.attempts.filter(a=>byId.has(a.questionId)),correct=attempts.filter(a=>a.correct).length;
    return {topic,attempts:attempts.length,correct,incorrect:attempts.length-correct,timedOut:attempts.filter(a=>a.timedOut).length,
      primary:attempts.filter(a=>byId.get(a.questionId)?.kind==='primary').length,primaryTotal:items.filter(q=>q.kind==='primary').length};
  });
}
export function quizProgress(session:QuizSession) {
  const report=quizTopicResults(session);
  return { attempted: report.reduce((n,r)=>n+r.primary,0), total:report.reduce((n,r)=>n+r.primaryTotal,0),
    correct:session.attempts.filter(a=>a.correct).length, attempts:session.attempts.length };
}
export function quizReviewCards(session:QuizSession):QuizReviewCard[] {
  const report=quizTopicResults(session).sort((a,b)=>b.incorrect-a.incorrect||a.attempts-b.attempts), used=new Set<string>(), attempts=new Map(session.attempts.map(a=>[a.questionId,a]));
  const result:QuizReviewCard[]=[];
  const add=(item:QuizItem,reason:QuizReviewCard['reason'])=>{ if(result.length>=3||used.has(item.id))return;used.add(item.id);result.push({item,reason}); };
  // Prioritize an unseen equivalent example of each missed question; if already
  // answered, review its supplied answer and explanation (never synthesize one).
  const gapQueues=report.filter(r=>r.incorrect>0).map(r=>session.bank.filter(q=>q.topic===r.topic&&attempts.get(q.id)?.correct===false).map(q=>
    session.bank.find(v=>v.id===q.equivalentId&&!attempts.has(v.id))||q));
  // Cover distinct missed topics before adding a second example from one gap.
  const rounds=Math.max(0,...gapQueues.map(queue=>queue.length));
  for(let n=0;n<rounds;n++) for(const queue of gapQueues) if(queue[n]) add(queue[n],'gap');
  for(const r of report) for(const q of session.bank.filter(q=>q.topic===r.topic&&!attempts.has(q.id))) add(q,r.incorrect>0?'gap':r.primary<r.primaryTotal?'untested':'practice');
  for(const r of report) for(const q of session.bank.filter(q=>q.topic===r.topic)) add(q,r.incorrect>0?'gap':'practice');
  return result;
}
