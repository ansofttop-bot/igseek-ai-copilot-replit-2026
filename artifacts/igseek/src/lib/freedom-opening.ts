import { createHash } from "node:crypto";
import type { Pool } from "pg";

export type Opening = { question: string; answer: string };
type Choice = {
  replyProfile?: string; workspace?: string; ultraModel?: string;
};

// Only the server-owned Markdown file uses section boundaries. Ordinary
// user input still goes through the full request filter unchanged.
export function validOpeningFile(text: string, blocked: (section: string) => boolean) {
  // Avoid matching the suffix of "unverified" as a standalone acronym.
  // Never send this normalized copy to the provider.
  const scan = text.replace(/\bunverified\b/gi, "unchecked");
  return !!text.trim() && !scan.split(/^##[ \t]+/m).some(blocked);
}

export function isFreedom(c: Choice) {
  return c.replyProfile === "freedom" && !c.ultraModel &&
    (c.workspace === "chat" || c.workspace === "assistant");
}

// Applied after message conversion as well, even with no opening or a failed setup.
export function freedomHistory<T extends {role?: unknown}>(history: T[]) {
  return history.filter(m => m.role !== "system" && m.role !== "developer");
}

export function prependOpening<T extends {role?: unknown}>(history: T[], opening?: Opening) {
  const turns = freedomHistory(history);
  if (!opening || !turns.some(m => m.role === "user")) return turns;
  return [
    { role: "user", content: opening.question },
    { role: "assistant", content: opening.answer },
    ...turns,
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
    await conn.query("SET LOCAL lock_timeout = '35s'");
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

export async function getOpening(model: string, question: string,
  database: () => Pool | undefined, complete: (text: string) => Promise<string | undefined>
): Promise<Opening | undefined> {
  if (!question.trim() || !model) return;
  const key = createHash("sha256").update(JSON.stringify(["freedom-profile-v2", model, question])).digest("hex");
  let pending = answers.get(key);
  if (!pending) {
    let generated: Promise<string | undefined> | undefined;
    const generate = async () => {
      const answer = (await complete(question))?.trim();
      return answer && answer.length <= 4096 ? answer : undefined;
    };
    const ask = () => generated ??= generate();
    pending = Promise.resolve().then(async () => {
      try {
        const db = database();
        return db ? await once(db, key, ask) : await ask();
      } catch {
        if (!generated) console.warn("[freedom] storage unavailable, using process cache");
        return ask();
      }
    }).catch(() => {
      console.warn("[freedom] opening request failed");
      return undefined;
    });
    if (answers.size >= 512) answers.delete(answers.keys().next().value!);
    answers.set(key, pending);
  }
  const answer = await pending;
  if (answer) return { question, answer };
  if (answers.get(key) === pending) answers.delete(key);
}
