import { plainHelper, plainWing } from "./helper.ts";
import { createHash } from "node:crypto";
import { storedInventory } from "./inventory.ts";
import type { ItemCatalog } from "./catalog.ts";
export interface CombatCost {
  readonly ammo: boolean;
  readonly wear: number | null;
  readonly inventoryHash: string;
  /** Skill casts spend no ammunition. */
  readonly cast?: boolean;
}
/** Source UserAttack normal weapon selection and Elf-only ammunition gate.
 * No item can be minted/moved by this mutation; at most1 ammo and1 durability. */
export function consumeCombatCost(bytes: Buffer, Class: number, catalog: ItemCatalog, input: CombatCost) {
  const refused = (reason: string) => ({
    ok: false,
    reason,
    Inventory: bytes.toString("hex"),
    changes: [] as { slot: number; durability: number; removed: boolean }[],
  });
  if (![0, 1, 16, 17, 32, 33, 48].includes(Class)) return refused("unsupported_class");
  if (createHash("sha256").update(bytes).digest("hex") !== input.inventoryHash) return refused("inventory_changed");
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
  const right = rows.find((r) => r.slot === 0),
    left = rows.find((r) => r.slot === 1),
    r = right?.definition ?? -1,
    l = left?.definition ?? -1,
    base = Class >> 4;
  const ammoSlot =
    base !== 2 ? null : (r >= 136 && r < 143) || r === 144 ? 1 : (l >= 128 && l < 135) || l === 145 ? 0 : null;
  if (input.ammo && ammoSlot === null) return refused("not_an_ammunition_attack");
  // A skill cast (1E/19) spends no ammunition; only gObjAttack does.
  if (!input.ammo && ammoSlot !== null && !input.cast) return refused("missing_ammunition_charge");
  const ammunition = ammoSlot === 0 ? right : ammoSlot === 1 ? left : undefined;
  if (input.ammo && (!ammunition || ammunition.definition !== (ammoSlot === 0 ? 143 : 135) || ammunition.bytes[2]! < 1))
    return refused("no_ammunition");
  const wearSlots =
    (base === 1 || base === 3) && r >= 0 && r < 128 && l >= 0 && l < 128
      ? [0, 1]
      : l >= 128 && l < 135
        ? [1]
        : (r >= 136 && r < 143) || (r >= 144 && r < 160) || (r >= 0 && r < 128) || (r >= 160 && r < 192)
          ? [0]
          : [];
  const worn = input.wear === 0 ? right : input.wear === 1 ? left : undefined;
  if (input.wear !== null && (!wearSlots.includes(input.wear) || !worn || worn.bytes[2]! < 1))
    return refused("invalid_weapon_wear");
  const next = Buffer.from(bytes),
    changes: { slot: number; durability: number; removed: boolean }[] = [];
  for (const item of [input.ammo ? ammunition : undefined, input.wear !== null ? worn : undefined])
    if (item) {
      const durability = item.bytes[2]! - 1,
        removed = item === ammunition && durability === 0;
      if (removed) next.fill(255, item.slot * 10, item.slot * 10 + 10);
      else next[item.slot * 10 + 2] = durability;
      changes.push({ slot: item.slot, durability, removed });
    }
  return { ok: true, reason: null, Inventory: next.toString("hex"), changes };
}
