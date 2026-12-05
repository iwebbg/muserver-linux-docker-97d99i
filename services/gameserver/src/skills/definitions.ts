import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { readJsonResource } from "../config/json-resource.ts";
export const skillClasses = ["wizard", "knight", "elf", "gladiator"] as const;
export interface SkillDefinition {
  readonly id: number;
  readonly name: string;
  readonly requiredLevel: number;
  readonly damage: number;
  readonly mana: number;
  readonly abilityCost: number;
  readonly range: number;
  readonly energyRate: number;
  readonly classRequirements: Readonly<Record<(typeof skillClasses)[number], number>>;
}
const keys = [
  "id",
  "name",
  "requiredLevel",
  "damage",
  "mana",
  "abilityCost",
  "range",
  "energyRate",
  "classRequirements",
];
export function parseSkillDefinitions(document: unknown): ReadonlyMap<number, SkillDefinition> {
  const invalid = (): never => {
      throw Error("Invalid Skill.json");
    },
    object = (value: unknown, fields: readonly string[]) => {
      if (!value || typeof value !== "object" || Array.isArray(value)) invalid();
      const row = value as Record<string, unknown>;
      if (
        Object.keys(row).some((key) => key !== "_comment" && !fields.includes(key)) ||
        fields.some((key) => !Object.hasOwn(row, key)) ||
        (Object.hasOwn(row, "_comment") && (typeof row._comment !== "string" || row._comment.length > 4096))
      )
        invalid();
      return row;
    },
    integer = (value: unknown, max: number) =>
      typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= max,
    root = object(document, ["skills"]),
    result = new Map<number, SkillDefinition>();
  if (!Array.isArray(root.skills) || root.skills.length < 1 || root.skills.length > 255) invalid();
  for (const value of root.skills as unknown[]) {
    const row = object(value, keys),
      classes = object(row.classRequirements, skillClasses);
    if (
      !integer(row.id, 254) ||
      result.has(row.id as number) ||
      typeof row.name !== "string" ||
      row.name.length < 1 ||
      row.name.length > 49 ||
      /[\x00-\x1f\x7f]/.test(row.name) ||
      !integer(row.requiredLevel, 255) ||
      !integer(row.damage, 1431655765) ||
      !integer(row.mana, 65535) ||
      !integer(row.abilityCost, 65535) ||
      !integer(row.range, 255) ||
      !integer(row.energyRate, 2147483647) ||
      skillClasses.some((key) => !integer(classes[key], 2))
    )
      invalid();
    const d = row as unknown as SkillDefinition;
    result.set(
      d.id,
      Object.freeze({
        id: d.id,
        name: d.name,
        requiredLevel: d.requiredLevel,
        damage: d.damage,
        mana: d.mana,
        abilityCost: d.abilityCost,
        range: d.range,
        energyRate: d.energyRate,
        classRequirements: Object.freeze(
          Object.fromEntries(
            skillClasses.map((key) => [key, classes[key]]),
          ) as unknown as SkillDefinition["classRequirements"],
        ),
      }),
    );
  }
  return result;
}
export async function readSkillDefinitions(directory = "config/skills") {
  const result = parseSkillDefinitions(await readJsonResource(resolve(directory, "Skill.json")));
  if (!result.has(17)) throw Error("Missing starter Energy Ball in Skill.json");
  return result;
}
export function skillClassAllowed(skill: SkillDefinition, Class: number) {
  if (![0, 1, 16, 17, 32, 33, 48].includes(Class)) return false;
  const rule = skill.classRequirements[skillClasses[Class >> 4]!];
  return rule === 1 || (rule > 1 && rule === (Class & 1) + 1);
}

export function skillRequiredEnergy(skill: SkillDefinition) {
  const summon = [30, 60, 90, 130, 170, 210, 300][skill.id - 30];
  if (summon !== undefined) return summon;
  if ([41, 42, 43, 47, 48, 49, 51, 52, 55].includes(skill.id)) return 0;
  return (20 + Math.trunc(Math.imul(Math.imul(skill.energyRate, skill.requiredLevel), 4) / 10)) | 0;
}

export function skillFingerprint(skill: SkillDefinition) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        skill.id,
        skill.damage,
        skill.requiredLevel,
        skill.mana,
        skill.abilityCost,
        skill.range,
        skill.energyRate,
        ...skillClasses.map((key) => skill.classRequirements[key]),
      ]),
    )
    .digest("hex");
}
