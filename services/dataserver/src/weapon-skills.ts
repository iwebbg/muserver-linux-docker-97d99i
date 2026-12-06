import { skillClassAllowed, type SkillDefinition } from "./skills/definitions.ts";
/** CItem::Convert Option1: the skill bit (byte 1 bit 7) of a worn weapon/shield grants its
 * source skill; later rules override earlier ones exactly as in the C++ body. Dinorant
 * (13,3) always grants skill 49. Classes are the item's [wizard, knight, elf, gladiator]. */
export function weaponSkill(id: number, classes: readonly number[], option: boolean): number | null {
  let skill: number | null = null;
  if (option) {
    if (classes[3] && id === 18) skill = 23;
    if (classes[1]) {
      if (id >= 6 * 32 + 4 && id < 7 * 32) skill = 18;
      if ([4, 7, 8].includes(id)) skill = 21;
      if ([3, 6, 9, 11, 17, 3 * 32 + 4].includes(id)) skill = 20;
      if ([5, 10, 13, 14, 16, 3 * 32].includes(id) || (id >= 3 * 32 + 7 && id <= 3 * 32 + 9)) skill = 22;
      if (id === 12 || (id >= 32 + 2 && id < 64) || [64 + 1, 64 + 3, 64 + 4].includes(id)) skill = 19;
      if ([15, 64 + 5, 64 + 6].includes(id)) skill = 23;
    }
    if (classes[2] && id >= 4 * 32 && id < 5 * 32 && id !== 4 * 32 + 7 && id !== 4 * 32 + 15) skill = 24;
  }
  if (id === 13 * 32 + 3) skill = 49;
  return skill;
}
/** Skills of the twelve equipment slots are not stored (user.cpp skips 18-25 and 49 when loading)
 * but re-added when items are worn: a computed view of MagicList. Weapon skills occupy the highest
 * free list positions so later scroll learning keeps taking the lowest free slot. */
export function withWeaponSkills(
  inventory: Buffer,
  magic: Buffer,
  items: ReadonlyMap<number, { classes: readonly number[] }>,
  skills: ReadonlyMap<number, SkillDefinition>,
  heroClass: number,
) {
  const result = Buffer.from(magic);
  for (let slot = 0; slot < 12; slot++) {
    const at = slot * 10,
      id = inventory[at]! | ((inventory[at + 7]! & 128) << 1),
      item = items.get(id);
    if (inventory[at] === 255 || !item) continue;
    const skill = weaponSkill(id, item.classes, (inventory[at + 1]! & 128) !== 0),
      definition = skill === null ? undefined : skills.get(skill);
    if (skill === null || !definition || !skillClassAllowed(definition, heroClass)) continue;
    if (Array.from({ length: 20 }, (_, i) => result[i * 3]).includes(skill)) continue;
    for (let i = 19; i >= 0; i--)
      if (result[i * 3] === 255) {
        result.set([skill, 0, 0], i * 3);
        break;
      }
  }
  return result;
}
