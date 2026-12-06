import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
export interface NewsSystem {
  readonly enabled: boolean;
  readonly repeatMinutes: number;
  readonly sections: readonly (readonly string[])[];
}
/** config/messages/NewsSystem.json, the named-field form of DTData/NewsSystem.txt. */
export function parseNews(json: unknown): NewsSystem {
  const d = json as { enabled?: unknown; repeatMinutes?: unknown; sections?: unknown };
  if (
    (d?.enabled !== 0 && d?.enabled !== 1) ||
    !Number.isInteger(d.repeatMinutes) ||
    (d.repeatMinutes as number) < 1 ||
    (d.repeatMinutes as number) > 1440 ||
    !Array.isArray(d.sections) ||
    d.sections.length > 20
  )
    throw Error("Invalid news system table");
  const sections = d.sections.map((section: { lines?: unknown }) => {
    if (
      !Array.isArray(section?.lines) ||
      section.lines.length > 10 ||
      section.lines.some((l) => typeof l !== "string" || !/^[\x20-\x7e]{1,100}$/.test(l))
    )
      throw Error("Invalid news section");
    return Object.freeze([...(section.lines as string[])]);
  });
  return Object.freeze({
    enabled: d.enabled === 1 && sections.some((s) => s.length > 0),
    repeatMinutes: d.repeatMinutes as number,
    sections: Object.freeze(sections),
  });
}
export async function readNews(directory = process.env.MU_MESSAGES_DIR ?? "config/messages") {
  return parseNews(JSON.parse(await readFile(resolve(directory, "NewsSystem.json"), "utf8")));
}
/** The sections in order, one per call, skipping empty ones. */
export function newsRotation(news: NewsSystem) {
  const sections = news.sections.filter((s) => s.length > 0);
  let index = 0;
  return () => (sections.length === 0 ? [] : sections[index++ % sections.length]!);
}
