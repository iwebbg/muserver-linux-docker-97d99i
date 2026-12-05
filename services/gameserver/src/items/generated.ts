import type { ItemDefinition } from "./definitions.ts";
export interface GeneratedItemRequest {
  definition: number;
  level: number;
  durability: number;
  skill: number;
  luck: number;
  option: number;
  excellent: number;
}

function nativeWeaponSkill(metadata: Readonly<ItemDefinition>): number | null {
  const id = metadata.id;
  if (metadata.classes[3] && id === 18) return 23;
  if (metadata.classes[1]) {
    if (id >= 196 && id < 224) return 18;
    if ([4, 7, 8].includes(id)) return 21;
    if ([3, 6, 9, 11, 17, 100].includes(id)) return 20;
    if ([5, 10, 13, 14, 16, 96, 103, 104, 105].includes(id)) return 22;
    if (id === 12 || (id >= 34 && id < 64) || [65, 67, 68].includes(id)) return 19;
    if ([15, 69, 70].includes(id)) return 23;
  }
  if (metadata.classes[2] && id >= 128 && id < 160 && id !== 135 && id !== 143) return 24;
  return null;
}

/** Source ItemGetDurability after OpenItemScript adds weapon MagicDurability. */
export function generatedDurability(item: Readonly<ItemDefinition>, level: number, excellent: number) {
  if ([432, 433, 469].includes(item.id)) return 128;
  return (
    item.durability +
    (item.group <= 5 ? item.magicDurability : 0) +
    (level < 5 ? level : level === 10 ? 17 : level === 11 ? 21 : level * 2 - 4) +
    ((item.id < 387 || item.id > 390) && excellent ? 15 : 0)
  );
}
/** ItemSerialCreateSend -> MapItem::CreateItem -> CItem::Convert/ItemByteConvert.
 * This constructs a new item, never rewrites an existing item's opaque tail.
 * Generated serials must already be reserved inside the award transaction. */
export function generatedItem(item: Readonly<ItemDefinition>, request: Readonly<GeneratedItemRequest>, serial: number) {
  const values = [
      request.definition,
      request.level,
      request.durability,
      request.skill,
      request.luck,
      request.option,
      request.excellent,
    ],
    limits = [510, 15, 255, 1, 1, 7, 63];
  if (
    values.some((n, i) => !Number.isInteger(n) || n < 0 || n > limits[i]!) ||
    request.definition !== item.id ||
    [255, 463].includes(item.id) ||
    !Number.isInteger(serial) ||
    (item.serial ? serial < 1 || serial >= 0xffffffff : serial !== 0)
  )
    throw Error("invalid_generated_item");
  const id = item.id,
    option = id < 391 || id === 419 || (id >= 424 && id <= 429) ? request.option : 0,
    skill = id === 419 || (request.skill !== 0 && nativeWeaponSkill(item) !== null),
    luck = request.luck !== 0 && id < 391,
    excellent = item.option ? request.excellent : 0;
  // The serial RPC fills zero durability using the RAW excellent request,
  // before Convert masks unsupported flags. Nonserial MapItem does not fill it.
  let durability = request.durability;
  if (item.serial && durability === 0) durability = generatedDurability(item, request.level, request.excellent) & 255;
  // CItem::Value's sole durability assignment, after Convert.
  if (id === 469) durability = 128;
  const bytes = Buffer.alloc(10);
  bytes[0] = id & 255;
  bytes[1] = (request.level << 3) | (Number(skill) << 7) | (Number(luck) << 2) | (option & 3);
  bytes[2] = durability;
  bytes.writeUInt32BE(serial, 3);
  bytes[7] = (id >= 256 ? 128 : 0) | (option > 3 ? 64 : 0) | excellent;
  return bytes;
}
