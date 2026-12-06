import { readPotionSettings, type PotionSettings } from "../config/potions.ts";
import { plainHelper, plainWing } from "./helper.ts";
import { wingBonus } from "./wing-bonus.ts";
import { storedInventory } from "./inventory.ts";
import type { ItemCatalog } from "./catalog.ts";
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

export function usePotion(
  bytes: Buffer,
  hero: { Class: number; Life: number; Mana: number; MaxMana: number; MaxLife: number; cLevel: number },
  catalog: ItemCatalog,
  slot: number,
  settings: PotionSettings = readPotionSettings(),
) {
  const refused = (reason: string) => ({
    ok: false,
    reason,
    Life: hero.Life,
    Mana: hero.Mana,
    Inventory: bytes.toString("hex"),
    fillLife: null as number | null,
  });
  if (![0, 1, 16, 17, 32, 33, 48].includes(hero.Class) || hero.Life <= 0) return refused("unsupported_life_state");
  let rows: ReturnType<typeof storedInventory>;
  try {
    rows = storedInventory(bytes, catalog);
  } catch {
    return refused("invalid_inventory");
  }
  if (rows.some((r) => r.definition === 389)) return refused("unresolved_client_footprint");
  const item = rows.find((r) => r.slot === slot);
  if (
    !item ||
    slot < 12 ||
    slot >= 76 ||
    item.definition < 448 ||
    item.definition > 454 ||
    item.bytes[1] !== 0 ||
    (item.bytes[7]! & 127) !== 0 ||
    item.bytes[2] === 0 ||
    item.metadata.serial ||
    item.metadata.width !== 1 ||
    item.metadata.height !== 1
  )
    return refused("unsupported_potion");
  // Unimplemented worn effects could change AddMana: don't consume against a guessed maximum.
  if (
    rows.some(
      (r) =>
        r.slot < 12 &&
        !plainHelper(r, false) &&
        !plainWing(r) &&
        (r.slot > 6 || r.metadata.group > 11 || r.bytes[7]! & 63),
    )
  )
    return refused("unsupported_equipment_effects");
  const bonus = wingBonus(bytes);
  let Mana = hero.Mana,
    fillLife: number | null = null;
  try {
    if (item.definition < 452)
      fillLife = potionLife(
        hero.MaxLife + bonus.life,
        hero.cLevel,
        item.definition,
        item.metadata.value,
        settings.life,
      );
    else
      Mana = potionMana(
        hero.Mana,
        hero.MaxMana + bonus.mana,
        hero.cLevel,
        item.definition,
        item.metadata.value,
        settings.mana,
      );
  } catch {
    return refused("unsupported_mana");
  }
  const next = Buffer.from(bytes),
    quantity = item.bytes[2]! - 1;
  if (quantity) next[slot * 10 + 2] = quantity;
  else next.fill(255, slot * 10, slot * 10 + 10);
  return { ok: true, reason: null, Life: hero.Life, Mana, Inventory: next.toString("hex"), fillLife };
}
