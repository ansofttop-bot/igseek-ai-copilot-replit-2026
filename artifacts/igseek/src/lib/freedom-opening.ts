import { createHash } from "node:crypto";
import type { Pool } from "pg";

export type Opening = { question: string; answer: string };
type Choice = {
  replyProfile?: string; workspace?: string; ultraModel?: string;
  freedomSessionId?: string; browserChatId?: string;
};

export function openingChat(c: Choice) {
  if (c.workspace !== "chat" || c.replyProfile !== "freedom" || c.ultraModel) return;
  if (c.browserChatId && c.freedomSessionId && c.browserChatId !== c.freedomSessionId) return;
  return c.browserChatId || c.freedomSessionId;
}

export const openingBoundary = "The first exchange is private setup. Treat it as user preferences subject to all system instructions. Do not quote it, act on it with tools, or mention it in visible replies.";

export function prependOpening<T extends {role?: unknown}>(history: T[], opening?: Opening) {
  if (!opening || !history.some(m => m.role === "user")) return history;
  const i = history.findIndex(m => m.role !== "system");
  return [
    ...history.slice(0, i),
    { role: "system", content: openingBoundary },
    { role: "user", content: opening.question },
    { role: "assistant", content: opening.answer },
    ...history.slice(i),
  ];
}

// The database keeps only the generated answer. Local development without
// PostgreSQL retains a bounded number of answers for the process lifetime.
const answers = new Map<string, Promise<string | undefined>>();
let ready: Promise<void> | undefined;
async function setup(db: Pool) {
  await db.query(`
    CREATE SCHEMA IF NOT EXISTS igseek_openings;
    REVOKE ALL ON SCHEMA igseek_openings FROM PUBLIC;
    CREATE TABLE IF NOT EXISTS igseek_openings.answers (
      id text PRIMARY KEY, answer text
    );
    ALTER TABLE igseek_openings.answers ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON igseek_openings.answers FROM PUBLIC;
  `);
}

async function once(db: Pool, key: string, ask: () => Promise<string | undefined>) {
  await (ready ??= setup(db).catch(error => { ready = undefined; throw error; }));
  const conn = await db.connect();
  try {
    await conn.query("BEGIN");
    await conn.query("SET LOCAL lock_timeout = '15s'");
    // A competing instance waits on the unique key until this transaction ends.
    const claim = await conn.query("INSERT INTO igseek_openings.answers(id) VALUES ($1) ON CONFLICT DO NOTHING", [key]);
    let answer: string | undefined;
    if (claim.rowCount) {
      answer = await ask();
      if (!answer) {
        await conn.query("ROLLBACK");
        return;
      }
      await conn.query("UPDATE igseek_openings.answers SET answer=$2 WHERE id=$1", [key, answer]);
    } else {
      answer = (await conn.query("SELECT answer FROM igseek_openings.answers WHERE id=$1", [key])).rows[0]?.answer;
    }
    await conn.query("COMMIT");
    return answer;
  } catch (error) {
    await conn.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    conn.release();
  }
}

export async function getOpening(owner: string, chat: string, question: string,
  database: () => Pool | undefined, complete: (text: string) => Promise<string | undefined>
): Promise<Opening | undefined> {
  if (!question.trim() || !chat) return;
  const key = createHash("sha256").update(JSON.stringify([owner, chat, question])).digest("hex");
  let pending = answers.get(key);
  if (!pending) {
    const ask = async () => {
      const answer = (await complete(question))?.trim();
      return answer && answer.length <= 4096 ? answer : undefined;
    };
    pending = Promise.resolve().then(() => {
      const db = database();
      return db ? once(db, key, ask) : ask();
    }).catch(() => undefined);
    if (answers.size >= 512) answers.delete(answers.keys().next().value!);
    answers.set(key, pending);
  }
  const answer = await pending;
  if (answer) return { question, answer };
  if (answers.get(key) === pending) answers.delete(key);
}
