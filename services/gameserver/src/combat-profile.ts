import type { Hero } from "./character-packets.ts";
import type { ItemDefinition } from "./items/definitions.ts";
import type { CombatSettings } from "./config/combat.ts";
export interface CombatItem {
  readonly definition: number;
  readonly level: number;
  readonly damageMin: number;
  readonly damageMax: number;
  readonly defense: number;
  readonly blocking: number;
  readonly speed: number;
  readonly magic: number;
  readonly durabilityLoss: number;
  readonly critical: number;
  readonly additionalDamage: number;
  readonly additionalMagic: number;
  readonly additionalDefense: number;
  readonly additionalBlocking: number;
  /** AT_PLUS_WING_MAXLIFE / MAXMANA of a worn second-generation wing: 50 + 5 * level each. */
  readonly addLife: number;
  readonly addMana: number;
}
export interface CombatProfile {
  readonly rightMin: number;
  readonly rightMax: number;
  readonly leftMin: number;
  readonly leftMax: number;
  readonly magicMin: number;
  readonly magicMax: number;
  readonly defense: number;
  readonly blocking: number;
  readonly attackSpeed: number;
  readonly magicSpeed: number;
  readonly criticalPercent: number;
  /** Maximum Life/Mana added by the worn wing (UserCalc AddLife/AddMana). */
  readonly addLife: number;
  readonly addMana: number;
  readonly attackRate: number;
  readonly legacyAttackRating: number;
  readonly detectionIntervalMs: number;
  readonly weaponInHand: boolean;
  readonly attackHand: "left" | "right" | "both";
  readonly items: readonly (CombatItem | null)[];
}
/** The plain pet/mount worn in the helper slot (8): Guardian Angel 13/0, Satan 13/1, Horn of Unilia 13/2
 * or Dinorant 13/3 with no level, luck, option or excellent bits. Anything else is unsupported (null). */
export function wornHelper(inventory: Buffer): { definition: number; durability: number } | null {
  const at = 80,
    definition = inventory[at]! | ((inventory[at + 7]! & 128) << 1);
  if (
    definition < 13 * 32 ||
    definition > 13 * 32 + 3 ||
    (inventory[at + 1]! & 0x7f) !== 0 ||
    (inventory[at + 7]! & 0x7f) !== 0
  )
    return null;
  return { definition, durability: inventory[at + 2]! };
}
const trunc = Math.trunc,
  f32 = Math.fround;
/** The additional (+4 per point) option of a worn wing: 12/0 life regeneration, 12/1 magic, 12/2 damage; the
 * second-generation wings pick between two by the 0x20 bit of their excellent byte (zzzitem.cpp Convert):
 * 12/3 regeneration or damage, 12/4 magic or regeneration, 12/5 damage or regeneration, 12/6 damage or magic. */
export function wingOption(index: number, flags: number): "regeneration" | "magic" | "damage" | null {
  const picked = (flags & 0x20) !== 0;
  switch (index) {
    case 0:
      return "regeneration";
    case 1:
      return "magic";
    case 2:
      return "damage";
    case 3:
      return picked ? "regeneration" : "damage";
    case 4:
      return picked ? "magic" : "regeneration";
    case 5:
      return picked ? "damage" : "regeneration";
    case 6:
      return picked ? "damage" : "magic";
    default:
      return null;
  }
}
/** Ordinary worn equipment currently admitted by M5; unsupported excellent/accessory
 * effects return null, never silently count as plain equipment. The skill bit only grants
 * a skill (weapon-skills.ts) and changes no combat value. */
export function combatItem(bytes: Buffer, definition: Readonly<ItemDefinition>): CombatItem | null {
  const level = (bytes[1]! >> 3) & 15,
    additional = (bytes[1]! & 3) + (bytes[7]! & 64 ? 4 : 0),
    ammo = definition.id === 135 || definition.id === 143;
  const wing = definition.group === 12 && definition.index <= 6;
  // Of the excellent bits only the second-generation wings' own are supported: 0x20 picks the additional
  // option, 0x01 / 0x02 add max life / mana, 0x04 is the +1% damage bit (no effect in the source).
  const flags = bytes.length === 10 ? bytes[7]! & 63 : 0,
    wingFlags = wing && definition.index >= 3 ? flags & ~0x27 : flags;
  if (bytes.length !== 10 || (definition.group > 11 && !wing) || level > 11 || additional > 4 || wingFlags) return null;
  const option = wing ? wingOption(definition.index, flags) : null;
  const u16 = (value: number) => value & 65535,
    u8 = (value: number) => value & 255;
  const bonus = level * 3 + (level >= 10 ? (level - 9) * 2 - 1 : 0);
  let min = definition.damageMin ? u16(u16(definition.damageMin) + bonus) : 0,
    max = definition.damageMax ? u16(u16(definition.damageMax) + bonus) : 0;
  let defense = definition.defense ? u16(u16(definition.defense) + (definition.group === 6 ? level : bonus)) : 0,
    blocking = definition.blocking ? u8(u8(definition.blocking) + bonus) : 0,
    speed = u8(definition.speed);
  // OpenItemScript adds MagicDurability to the weapon/staff Durability column.
  const base = definition.durability + (definition.group <= 5 ? definition.magicDurability : 0),
    maximum = base === 0 ? 0 : base + (level < 5 ? level : level === 10 ? 17 : level === 11 ? 21 : level * 2 - 4),
    durability = bytes[2]!;
  const loss =
    durability === 0
      ? 1
      : durability < f32(f32(maximum) * f32(0.2))
        ? 0.5
        : durability < f32(f32(maximum) * f32(0.3))
          ? f32(0.3)
          : durability < f32(f32(maximum) * f32(0.5))
            ? f32(0.2)
            : 0;
  const magic = min;
  if (!ammo) {
    min = u16(min - (trunc(f32(min * loss)) & 65535));
    max = u16(max - (trunc(f32(max * loss)) & 65535));
    defense = u16(defense - (trunc(f32(defense * loss)) & 65535));
    blocking = u8(blocking - (trunc(f32(blocking * loss)) & 255));
    if (durability < 1) speed = 0;
  }
  const special = (factor: number) =>
    durability === 0 ? 0 : additional * factor - trunc(f32(f32(additional * factor) * loss));
  return Object.freeze({
    definition: definition.id,
    level,
    damageMin: min,
    damageMax: max,
    defense,
    blocking,
    speed,
    magic,
    durabilityLoss: loss,
    critical: durability > 0 && bytes[1]! & 4 ? 4 : 0,
    // Wings: see wingOption (life regeneration has no combat value).
    additionalDamage: definition.group < 5 || option === "damage" ? special(4) : 0,
    additionalMagic: definition.group === 5 || option === "magic" ? special(4) : 0,
    additionalDefense: definition.group >= 7 && definition.group <= 11 ? special(4) : 0,
    additionalBlocking: definition.group === 6 ? special(5) : 0,
    addLife: wing && definition.index >= 3 && flags & 1 ? 50 + level * 5 : 0,
    addMana: wing && definition.index >= 3 && flags & 2 ? 50 + level * 5 : 0,
  });
}
/** Active UserCalc.cpp gObjCalCharacter plus the player hit rate actually used
 * by UserAttack.cpp. No database access, HP mutation, spell or reward is implied. */
export function deriveCombatProfile(
  hero: Hero,
  definitions: ReadonlyMap<number, Readonly<ItemDefinition>>,
  settings: CombatSettings,
): CombatProfile | null {
  if (
    ![0, 1, 16, 17, 32, 33, 48].includes(hero.Class) ||
    !Number.isInteger(hero.cLevel) ||
    hero.cLevel < 1 ||
    hero.cLevel > 400 ||
    [hero.Strength, hero.Dexterity, hero.Energy].some((n) => !Number.isInteger(n) || n < 0 || n > 32767) ||
    !/^([a-f0-9]{2}){760}$/.test(hero.Inventory)
  )
    return null;
  const data = Buffer.from(hero.Inventory, "hex"),
    items: (CombatItem | null)[] = [];
  for (let slot = 0; slot < 12; slot++) {
    const bytes = data.subarray(slot * 10, slot * 10 + 10),
      id = bytes[0]! | ((bytes[7]! & 128) << 1);
    if (id === 511) {
      items.push(null);
      continue;
    }
    const definition = definitions.get(id);
    if (slot === 8 && wornHelper(data) !== null) {
      items.push(null); // Guardian Angel/Satan/Unilia/Dinorant: effects are applied by the combat handlers.
      continue;
    }
    if (slot === 7 && !(definition && definition.group === 12 && definition.index <= 6)) return null;
    if (
      !definition ||
      slot > 7 ||
      (slot < 7 && definition.group > 11) ||
      (slot >= 2 && slot < 7 && definition.group !== slot + 5) ||
      (slot < 2 && definition.group > 6)
    )
      return null;
    const item = combatItem(bytes, definition);
    if (!item) return null;
    items.push(item);
  }
  const [right, left] = items,
    base = hero.Class >> 4,
    s = hero.Strength,
    d = hero.Dexterity,
    e = hero.Energy,
    r = right?.definition ?? -1,
    l = left?.definition ?? -1;
  const bow = (r >= 136 && r < 143) || r === 144 || (l >= 128 && l < 135) || l === 145;
  const wing = items[7],
    numerator = bow ? d : base === 2 ? s + d : s,
    damageDivisors = bow ? settings.calc[base]!.bowDamage : settings.calc[base]!.damage,
    wingDamage = wing?.additionalDamage ?? 0,
    stat = (divisor: number) => trunc(numerator / divisor) + wingDamage;
  let rightMin = stat(damageDivisors.minRight) + (right?.damageMin ?? 0) + (right?.additionalDamage ?? 0),
    rightMax = stat(damageDivisors.maxRight) + (right?.damageMax ?? 0) + (right?.additionalDamage ?? 0),
    leftMin = stat(damageDivisors.minLeft) + (left?.damageMin ?? 0) + (left?.additionalDamage ?? 0),
    leftMax = stat(damageDivisors.maxLeft) + (left?.damageMax ?? 0) + (left?.additionalDamage ?? 0);
  const magicMin =
      trunc(e / settings.calc[base]!.magicMinEne) + (wing?.additionalMagic ?? 0) + (right?.additionalMagic ?? 0),
    magicMax =
      trunc(e / settings.calc[base]!.magicMaxEne) + (wing?.additionalMagic ?? 0) + (right?.additionalMagic ?? 0);
  const realWeapon = (id: number) => id >= 0 && id < 192 && id !== 135 && id !== 143;
  const weaponSpeed =
      realWeapon(r) && realWeapon(l)
        ? trunc((right!.speed + left!.speed) / 2)
        : realWeapon(r)
          ? right!.speed
          : realWeapon(l)
            ? left!.speed
            : 0,
    gloveSpeed = items[5]?.speed ?? 0;
  const divisors = settings.calc[base]!,
    attackSpeed = trunc(d / divisors.attackSpeedAgi) + weaponSpeed + gloveSpeed,
    magicSpeed = trunc(d / divisors.magicSpeedAgi) + weaponSpeed + gloveSpeed;
  let blocking = trunc(d / divisors.blockingAgi) + (left?.blocking ?? 0) + (left?.additionalBlocking ?? 0);
  const set = items.slice(base === 3 ? 3 : 2, 7),
    index = set[0]?.definition === undefined ? -1 : set[0].definition % 32,
    full =
      set.every((item) => item !== null && item.definition % 32 === index) &&
      (base !== 3 || index === 15 || index === 20);
  const high = set.filter((item) => item && item.level > 10).length + (base === 3 ? 1 : 0),
    ten = set.filter((item) => item?.level === 10).length;
  if (full) blocking += trunc(blocking / 10);
  const itemDefense = (item: CombatItem | null | undefined) => (item?.defense ?? 0) + (item?.additionalDefense ?? 0);
  let defense =
    trunc(d / divisors.defenseAgi) +
    items.slice(2, 7).reduce((sum, item) => sum + itemDefense(item), 0) +
    itemDefense(left) +
    itemDefense(wing);
  if (full && high + ten >= 5) defense += trunc(defense / (high >= 5 ? 10 : 20));
  defense = trunc((defense * 10) / 20);
  const ammoBonus = (value: number, level: number) =>
    value + (trunc(f32(f32(f32(value) * f32(level === 1 ? 0.03 : 0.05)) + 1)) & 65535);
  if (((l >= 128 && l < 135) || l === 145) && r === 143 && (right!.level === 1 || right!.level === 2)) {
    leftMin = ammoBonus(leftMin, right!.level);
    leftMax = ammoBonus(leftMax, right!.level);
  } else if (
    ((r >= 136 && r < 143) || (r >= 144 && r < 160)) &&
    l === 135 &&
    (left!.level === 1 || left!.level === 2)
  ) {
    rightMin = ammoBonus(rightMin, left!.level);
    rightMax = ammoBonus(rightMax, left!.level);
  }
  const dual = (base === 1 || base === 3) && r >= 0 && r < 128 && l >= 0 && l < 128;
  if (dual) {
    rightMin = trunc((rightMin * 55) / 100);
    rightMax = trunc((rightMax * 55) / 100);
    leftMin = trunc((leftMin * 55) / 100);
    leftMax = trunc((leftMax * 55) / 100);
  }
  const attackHand = dual
    ? "both"
    : l >= 128 && l < 135
      ? "left"
      : (r >= 136 && r < 143) || (r >= 144 && r < 160) || (r >= 0 && r < 128) || (r >= 160 && r < 192)
        ? "right"
        : "left";
  const weaponInHand = !(
    (r === -1 && l === -1) ||
    (l === -1 && r === 143) ||
    (r === -1 && (l === 135 || (l >= 192 && l < 224)))
  );
  return Object.freeze({
    rightMin,
    rightMax,
    leftMin,
    leftMax,
    magicMin,
    magicMax,
    defense,
    blocking,
    attackSpeed,
    magicSpeed,
    criticalPercent: items.reduce((sum, item) => sum + (item?.critical ?? 0), 0),
    addLife: items[7]?.addLife ?? 0,
    addMana: items[7]?.addMana ?? 0,
    attackRate: hero.cLevel * 5 + trunc((d * 3) / 2) + trunc(s / 4),
    legacyAttackRating: trunc((s + d) / 2) + itemDefense(items[5]),
    detectionIntervalMs: Math.max(
      settings.minimumAttackSpeedTime,
      trunc(
        f32(
          f32(settings.attackSpeedTimeLimit) -
            f32((base === 0 ? magicSpeed * 2 : attackSpeed) * settings.decTimePerAttackSpeed),
        ),
      ),
    ),
    weaponInHand,
    attackHand,
    items: Object.freeze(items),
  });
}
