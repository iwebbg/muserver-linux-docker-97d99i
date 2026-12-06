import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
export interface Messages {
  /** Text of MSG<id> with each %d / %02d / %s replaced in order by the arguments. */
  text(id: number, ...args: (number | string)[]): string;
}
/** DarksTeam DTData/Messages.ini as config/messages/Messages.json: rows with an id and a printable ASCII text
 * of at most 120 characters (a system notice limit). Ids must be unique; a missing id is an error at use. */
export function parseMessages(json: unknown): Messages {
  const rows = (json as { messages?: unknown })?.messages;
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > 1000) throw Error("Invalid messages table");
  const table = new Map<number, string>();
  for (const row of rows) {
    const { id, text } = row as { id: unknown; text: unknown };
    if (
      !Number.isInteger(id) ||
      (id as number) < 1 ||
      typeof text !== "string" ||
      !/^[\x20-\x7e]{1,120}$/.test(text) ||
      table.has(id as number)
    )
      throw Error("Invalid message row");
    table.set(id as number, text);
  }
  return Object.freeze({
    text(id: number, ...args: (number | string)[]) {
      const template = table.get(id);
      if (template === undefined) throw Error(`Unknown message ${id}`);
      let next = 0;
      const out = template.replace(/%(02d|d|s|%)/g, (_, kind: string) => {
        if (kind === "%") return "%";
        const value = args[next++];
        if (value === undefined || (kind === "s") !== (typeof value === "string")) throw Error(`Bad message ${id}`);
        return kind === "02d" ? String(value).padStart(2, "0") : String(value);
      });
      if (next !== args.length) throw Error(`Bad message ${id}`);
      if (out.length > 120) throw Error(`Message ${id} too long`);
      return out;
    },
  });
}
export async function readMessages(directory = "config/messages") {
  return parseMessages(JSON.parse(await readFile(resolve(directory, "Messages.json"), "utf8")));
}
/** For servers built without an explicit table: MU_MESSAGES_DIR or config/messages. */
export function readMessagesSync(directory = process.env.MU_MESSAGES_DIR ?? "config/messages") {
  return parseMessages(JSON.parse(readFileSync(resolve(directory, "Messages.json"), "utf8")));
}
/** Validates reply reasons without producing text (the text is made where the reply is sent). */
export const reasonOnly: Messages = Object.freeze({ text: () => "" });
