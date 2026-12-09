import { index, jsonb, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const assistantRecordsTable = pgTable("igseek_assistant_records",{
  ownerId: text("owner_id").notNull(),
  id: text("id").notNull(),
  kind: text("kind").notNull(),
  data: jsonb("data").notNull(),
  updatedAt: timestamp("updated_at",{withTimezone:true}).notNull().defaultNow(),
},table=>[primaryKey({columns:[table.ownerId,table.id]}),index("igseek_assistant_kind").on(table.kind)]);
export const insertAssistantRecordSchema = createInsertSchema(assistantRecordsTable).omit({updatedAt:true});
export type AssistantRecordInsert = z.infer<typeof insertAssistantRecordSchema>;
export type AssistantRecord = typeof assistantRecordsTable.$inferSelect;
