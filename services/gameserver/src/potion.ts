import { validateHero, type Hero } from "./character-packets.ts";
import { manaRegenerationPacket } from "./mana-regeneration.ts";
import type { ItemDefinition } from "./items/definitions.ts";
/** ProtocolUseItem.cpp CGUseItemRecv14/4..6. AddMana is zero in this slice. */
export function potionMana(mana: number, maximum: number, level: number, definition: number, value: number) {
  const rate = [20, 30, 40][definition - 452];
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
    if (next.Mana !== hero.Mana || next.Inventory !== hero.Inventory) throw Error("Uncommitted potion mutation");
    return { next, packets: [potionRefused(hero.Life)] };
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
    next.Mana !== potionMana(hero.Mana, hero.MaxMana, hero.cLevel, definition, item.value)
  )
    throw Error("Invalid potion delta");
  if (quantity) bytes[offset + 2] = quantity;
  else bytes.fill(255, offset, offset + 10);
  if (bytes.toString("hex") !== next.Inventory) throw Error("Invalid potion inventory delta");
  return {
    next,
    packets: [
      manaRegenerationPacket(next.Mana, ability),
      quantity ? Buffer.from([0xc1, 6, 0x2a, slot, quantity, 1]) : Buffer.from([0xc1, 5, 0x28, slot, 1]),
    ],
  };
}
