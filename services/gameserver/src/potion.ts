import { readPotionSettings, type PotionSettings } from "./config/potions.ts";
import { withWingBonus } from "./wing-bonus.ts";
import { validateHero, type Hero } from "./character-packets.ts";
import { manaRegenerationPacket } from "./mana-regeneration.ts";
import type { ItemDefinition } from "./items/definitions.ts";
/** ProtocolUseItem14/0..3 creates transient FillLife; UserUseItem drains it. */
export function potionLife(
  maximum: number,
  level: number,
  definition: number,
  value: number,
  rates: readonly number[] = readPotionSettings().life,
) {
  const rate = rates[definition - 448];
  if (
    rate === undefined ||
    !Number.isFinite(maximum) ||
    maximum < 0 ||
    !Number.isInteger(level) ||
    level < 1 ||
    level > 400 ||
    !Number.isInteger(value) ||
    value < 0 ||
    value * 10 > 2147483647 ||
    Math.trunc(Math.fround(maximum)) * rate > 2147483647
  )
    throw Error("Unsupported life potion state");
  const gain = Math.max(0, value * 10 - level * 2) + Math.trunc((Math.trunc(Math.fround(maximum)) * rate) / 100);
  if (Math.fround(gain) > 2147483647) throw Error("Unsupported life potion gain");
  return Math.fround(gain);
}
export interface PotionFill {
  maximum: number;
  remaining: number;
}
export function recoverPotion(life: number, maximum: number, fill: PotionFill) {
  if (
    ![life, maximum, fill.maximum, fill.remaining].every(
      (n) => Number.isFinite(n) && n >= 0 && n <= 2147483647 && n === Math.fround(n),
    ) ||
    fill.remaining > fill.maximum ||
    life <= 0 ||
    fill.remaining <= 0
  )
    throw Error("Unsupported potion recovery state");
  let cur = Math.fround(Math.fround(fill.maximum * 30) / 100),
    remaining: number;
  if (fill.remaining < cur) {
    cur = fill.remaining;
    remaining = 0;
  } else remaining = Math.fround(fill.remaining - cur);
  let Life = Math.fround(life + cur);
  if (Life > maximum) {
    Life = maximum;
    remaining = 0;
  }
  return { Life, maximum: fill.maximum, remaining };
}

/** ProtocolUseItem.cpp CGUseItemRecv14/4..6. AddMana is zero in this slice. */
export function potionMana(
  mana: number,
  maximum: number,
  level: number,
  definition: number,
  value: number,
  rates: readonly number[] = readPotionSettings().mana,
) {
  const rate = rates[definition - 452];
  if (
    rate === undefined ||
    ![mana, maximum].every((n) => Number.isFinite(n) && n >= 0 && n <= 2147483647) ||
    !Number.isInteger(level) ||
    level < 1 ||
    level > 400 ||
    !Number.isInteger(value) ||
    value < 0 ||
    value * 10 > 2147483647 ||
    Math.trunc(Math.fround(maximum)) * rate > 2147483647
  )
    throw Error("Unsupported mana potion state");
  const gain = Math.max(0, value * 10 - level) + Math.trunc((Math.trunc(Math.fround(maximum)) * rate) / 100);
  if (gain > 2147483647) throw Error("Unsupported mana potion gain");
  const sum = Math.fround(Math.fround(mana) + Math.fround(gain)),
    max = Math.fround(maximum);
  return sum > Math.fround(max - 1) ? max : sum;
}

export function potionRefused(life: number) {
  const p = Buffer.from([0xc1, 7, 0x26, 0xfd, 0, 0, 0]);
  p.writeUInt16BE(Math.trunc(life) & 65535, 4);
  return p;
}
export function potionReply(
  hero: Hero,
  result: any,
  revision: number,
  slot: number,
  ability: number,
  item: Readonly<ItemDefinition> | undefined,
  settings: PotionSettings = readPotionSettings(),
) {
  if (
    !result ||
    typeof result.ok !== "boolean" ||
    result.revision !== revision + (result.ok ? 1 : 0) ||
    result.Life !== hero.Life
  )
    throw Error("Invalid potion reply");
  const next = validateHero({ ...hero, Mana: result.Mana, Inventory: result.Inventory });
  if (!result.ok) {
    if (result.fillLife !== null || next.Mana !== hero.Mana || next.Inventory !== hero.Inventory)
      throw Error("Uncommitted potion mutation");
    return { next, packets: [potionRefused(hero.Life)], fillLife: null };
  }
  const bytes = Buffer.from(hero.Inventory, "hex"),
    offset = slot * 10,
    definition = bytes[offset]! | ((bytes[offset + 7]! & 128) << 1),
    quantity = bytes[offset + 2]! - 1;
  if (
    !Number.isInteger(slot) ||
    slot < 12 ||
    slot >= 76 ||
    !item ||
    item.id !== definition ||
    item.serial ||
    item.width !== 1 ||
    item.height !== 1 ||
    hero.Life <= 0 ||
    bytes[offset + 1] !== 0 ||
    (bytes[offset + 7]! & 127) !== 0 ||
    quantity < 0 ||
    next.Mana !==
      (definition < 452
        ? hero.Mana
        : potionMana(hero.Mana, withWingBonus(hero).MaxMana, hero.cLevel, definition, item.value, settings.mana)) ||
    result.fillLife !==
      (definition < 452
        ? potionLife(withWingBonus(hero).MaxLife, hero.cLevel, definition, item.value, settings.life)
        : null)
  )
    throw Error("Invalid potion delta");
  if (quantity) bytes[offset + 2] = quantity;
  else bytes.fill(255, offset, offset + 10);
  if (bytes.toString("hex") !== next.Inventory) throw Error("Invalid potion inventory delta");
  return {
    next,
    fillLife:
      result.fillLife === null ? null : ({ maximum: result.fillLife, remaining: result.fillLife } as PotionFill),
    packets: [
      ...(definition >= 452 ? [manaRegenerationPacket(next.Mana, ability)] : []),
      quantity ? Buffer.from([0xc1, 6, 0x2a, slot, quantity, 1]) : Buffer.from([0xc1, 5, 0x28, slot, 1]),
    ],
  };
}

export function potionRecoveryReply(hero: Hero, result: any, revision: number, fill: PotionFill) {
  const expected = recoverPotion(hero.Life, withWingBonus(hero).MaxLife, fill);
  if (
    !result ||
    result.ok !== true ||
    result.revision !== revision + 1 ||
    result.Life !== expected.Life ||
    result.maximum !== expected.maximum ||
    result.remaining !== expected.remaining ||
    result.Inventory !== hero.Inventory
  )
    throw Error("Invalid potion recovery reply");
  const next = validateHero({ ...hero, Life: result.Life }),
    packet = Buffer.from([0xc1, 7, 0x26, 0xff, 0, 0, 0]);
  packet.writeUInt16BE(Math.trunc(next.Life) & 65535, 4);
  return { next, fillLife: { maximum: expected.maximum, remaining: expected.remaining }, packet };
}
