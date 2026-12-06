import { plainHelper, plainWing } from "./helper.ts";
import { createHash } from "node:crypto";
import { storedInventory } from "./inventory.ts";
import type { ItemCatalog } from "./catalog.ts";
export interface ReceivedDamage {
  readonly damage: number;
  readonly life: number;
  readonly wear: number | null;
  readonly inventoryHash: string;
}
/** Trusted world damage, not a client-provided replacement Life. HP and at most
 * one ordinary shield/armor durability decrement form one durable mutation.
 * The owning transaction adds ordinary lethal EXP/Zen/ground policy atomically. */
export function receiveDamage(
  bytes: Buffer,
  hero: { Class: number; Life: number; CtlCode: number },
  catalog: ItemCatalog,
  input: ReceivedDamage,
) {
  const refused = (reason: string) => ({
    ok: false,
    reason,
    Life: hero.Life,
    Inventory: bytes.toString("hex"),
    damage: 0,
    changes: [] as { slot: number; durability: number }[],
  });
  if (![0, 1, 16, 17, 32, 33, 48].includes(hero.Class)) return refused("unsupported_class");
  if (hero.CtlCode & 8) return refused("gm_immune");
  if (createHash("sha256").update(bytes).digest("hex") !== input.inventoryHash) return refused("inventory_changed");
  if (hero.Life !== input.life) return refused("health_changed");
  if (hero.Life <= 0) return refused("already_dead");
  let rows: ReturnType<typeof storedInventory>;
  try {
    rows = storedInventory(bytes, catalog);
  } catch {
    return refused("invalid_inventory");
  }
  if (
    rows.some(
      (r) =>
        r.slot < 12 &&
        !plainHelper(r) &&
        !plainWing(r) &&
        (r.slot > 6 ||
          r.metadata.group > 11 ||
          (r.slot >= 2 && r.metadata.group !== r.slot + 5) ||
          (r.slot < 2 && r.metadata.group > 6) ||
          r.bytes[7]! & 63 ||
          ((r.bytes[1]! >> 3) & 15) > 11 ||
          (r.bytes[1]! & 3) + (r.bytes[7]! & 64 ? 4 : 0) > 4),
    )
  )
    return refused("unsupported_equipment_effects");
  const item = input.wear === null ? undefined : rows.find((r) => r.slot === input.wear);
  if (
    input.wear !== null &&
    (!item || item.bytes[2]! < 1 || (item.slot < 2 ? item.metadata.group !== 6 : item.metadata.group !== item.slot + 5))
  )
    return refused("invalid_armor_wear");
  // Source Life is float. Subtracting the int first converts it to float too.
  const Life = Math.max(0, Math.fround(Math.fround(hero.Life) - Math.fround(input.damage)));
  if (!Number.isFinite(Life) || Life > 2147483647) return refused("unsupported_health");
  const next = Buffer.from(bytes),
    changes: { slot: number; durability: number }[] = [];
  if (item) {
    const durability = item.bytes[2]! - 1;
    next[item.slot * 10 + 2] = durability;
    changes.push({ slot: item.slot, durability });
  }
  return { ok: true, reason: null, Life, Inventory: next.toString("hex"), damage: input.damage, changes };
}

export interface DeathContext {
  map: number;
  x: number;
  y: number;
  worldRevision: number;
  allowed: boolean;
  warehouseMoney: number | null;
  draws: readonly number[];
}
