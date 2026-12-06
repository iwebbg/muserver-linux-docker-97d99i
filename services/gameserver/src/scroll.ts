import { learnScroll } from "./skills/learning.ts";
import type { SkillDefinition } from "./skills/definitions.ts";
import type { ItemDefinition } from "./items/definitions.ts";
import { validateHero, type Hero } from "./character-packets.ts";
import { potionRefused } from "./potion.ts";
export function scrollReply(
  hero: Hero,
  result: any,
  revision: number,
  slot: number,
  item: Readonly<ItemDefinition>,
  skill: SkillDefinition,
) {
  const expected = learnScroll(hero, slot, item, skill);
  if (
    !result ||
    result.revision !== revision + (expected.ok ? 1 : 0) ||
    Object.entries(expected).some(([key, value]) => result[key] !== value)
  )
    throw Error("Invalid scroll reply");
  const next = validateHero({ ...hero, Inventory: expected.Inventory, MagicList: expected.MagicList });
  return {
    next,
    packets: expected.ok
      ? [
          Buffer.from([0xc1, 8, 0xf3, 0x11, 0xfe, expected.skillSlot!, expected.skill!, 0]),
          Buffer.from([0xc1, 5, 0x28, slot, 1]),
        ]
      : [expected.refill ? potionRefused(hero.Life) : Buffer.from([0xc1, 5, 0x28, 255, 1])],
  };
}
