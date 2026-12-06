import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
/** Divisors of one base class (0 Wizard line, 1 Knight line, 2 Elf line, 3 Gladiator line). Named after
 * DTData/CalCharacter.ini; every value divides a stat with truncation, so 1..1000 integers only. */
export interface ClassDivisors {
  readonly attackSpeedAgi: number;
  readonly magicSpeedAgi: number;
  readonly blockingAgi: number;
  readonly defenseAgi: number;
  readonly magicMinEne: number;
  readonly magicMaxEne: number;
  /** Physical damage while no bow is wielded (the stat is Strength, Strength+Agility for the Elf line). */
  readonly damage: DamageDivisors;
  /** Physical damage with a bow (the stat is Agility). */
  readonly bowDamage: DamageDivisors;
}
export interface DamageDivisors {
  readonly minRight: number;
  readonly maxRight: number;
  readonly minLeft: number;
  readonly maxLeft: number;
}
export type CalCharacter = readonly [ClassDivisors, ClassDivisors, ClassDivisors, ClassDivisors];
const CLASSES = ["Wizard", "Knight", "Elf", "Gladiator"] as const;
const damage = (min: number, max = 4): DamageDivisors =>
  Object.freeze({ minRight: min, maxRight: max, minLeft: min, maxLeft: max });
/** The 97d source constants (UserCalc.cpp gObjCalCharacter). DarksTeam's ini differs only for the Wizard and Gladiator blocking (4). */
export const DEFAULT_CAL_CHARACTER: CalCharacter = Object.freeze([
  Object.freeze({
    attackSpeedAgi: 20,
    magicSpeedAgi: 15,
    blockingAgi: 3,
    defenseAgi: 4,
    magicMinEne: 9,
    magicMaxEne: 4,
    damage: damage(8),
    bowDamage: damage(7),
  }),
  Object.freeze({
    attackSpeedAgi: 15,
    magicSpeedAgi: 20,
    blockingAgi: 3,
    defenseAgi: 3,
    magicMinEne: 9,
    magicMaxEne: 4,
    damage: damage(7),
    bowDamage: damage(7),
  }),
  Object.freeze({
    attackSpeedAgi: 50,
    magicSpeedAgi: 50,
    blockingAgi: 4,
    defenseAgi: 10,
    magicMinEne: 9,
    magicMaxEne: 4,
    damage: damage(7),
    bowDamage: damage(7),
  }),
  Object.freeze({
    attackSpeedAgi: 15,
    magicSpeedAgi: 20,
    blockingAgi: 3,
    defenseAgi: 4,
    magicMinEne: 9,
    magicMaxEne: 4,
    damage: damage(7),
    bowDamage: damage(7),
  }),
]) as CalCharacter;
const divisor = (value: unknown) => {
  if (!Number.isInteger(value) || (value as number) < 1 || (value as number) > 1000)
    throw Error("Invalid CalCharacter divisor");
  return value as number;
};
const parseDamage = (value: unknown): DamageDivisors => {
  const d = value as DamageDivisors;
  return Object.freeze({
    minRight: divisor(d?.minRight),
    maxRight: divisor(d?.maxRight),
    minLeft: divisor(d?.minLeft),
    maxLeft: divisor(d?.maxLeft),
  });
};
/** config/commands/CalCharacter.json: one row per class with named fields (the ini's per-class keys). */
export function parseCalCharacter(json: unknown): CalCharacter {
  const rows = (json as { classes?: Record<string, unknown>[] })?.classes;
  if (!Array.isArray(rows) || rows.length !== 4) throw Error("Invalid CalCharacter table");
  return Object.freeze(
    CLASSES.map((name) => {
      const matches = rows.filter((r) => r?.class === name);
      if (matches.length !== 1) throw Error(`Invalid CalCharacter row ${name}`);
      const r = matches[0]!;
      return Object.freeze({
        attackSpeedAgi: divisor(r.attackSpeedAgi),
        magicSpeedAgi: divisor(r.magicSpeedAgi),
        blockingAgi: divisor(r.blockingAgi),
        defenseAgi: divisor(r.defenseAgi),
        magicMinEne: divisor(r.magicMinEne),
        magicMaxEne: divisor(r.magicMaxEne),
        damage: parseDamage(r.damage),
        bowDamage: parseDamage(r.bowDamage),
      });
    }),
  ) as CalCharacter;
}
export async function readCalCharacter(directory = "/config/commands") {
  return parseCalCharacter(JSON.parse(await readFile(resolve(directory, "CalCharacter.json"), "utf8")));
}
