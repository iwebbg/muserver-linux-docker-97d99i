// Slots/raw DbVersion1 item10/serial requirement from DefaultClassType.
const starters = new Map<number, readonly (readonly [number, string, boolean])[]>([
  [16, [[0, "2000120000000000ffff", true]]],
  [
    32,
    [
      [0, "8f00ff0000000000ffff", false],
      [1, "8000140000000000ffff", true],
    ],
  ],
  [
    48,
    [
      [0, "0100160000000000ffff", true],
      [1, "c000160000000000ffff", true],
    ],
  ],
]);
export function starterItems(classCode: number) {
  return (starters.get(classCode) ?? []).map(([slot, hex, serial]) => ({
    slot,
    bytes: Buffer.from(hex, "hex"),
    serial,
  }));
}
/** Base stats: DataServer Source/WZ_CreateCharacter.sql DefaultClassType.
 * Starter item bytes follow that SQL fixture; serials are allocated at creation.
 * Initial free points/Zen come from validated operator settings. Noria spawn is
 * deterministic inside MapClass.cpp gRegenRect[3], not its random login reset.
 * MG eligibility and serial allocation are transactional in Characters.create. */
export function characterTemplate(classCode: number) {
  const stats = new Map([
    [0, [18, 18, 15, 30, 60, 60]],
    [16, [28, 20, 25, 10, 110, 20]],
    [32, [22, 25, 20, 15, 80, 30]],
    [48, [26, 26, 26, 26, 110, 60]],
  ]).get(classCode);
  if (!stats) return null;
  const [Strength, Dexterity, Vitality, Energy, Life, Mana] = stats as [number, number, number, number, number, number];
  const magic = Buffer.from(Array.from({ length: 20 }, () => [255, 0, 0]).flat());
  if (classCode === 0) magic[0] = 17;
  const inventory = Buffer.alloc(760, 255);
  for (const item of starterItems(classCode)) item.bytes.copy(inventory, item.slot * 10);
  return {
    Class: classCode,
    Strength,
    Dexterity,
    Vitality,
    Energy,
    Life,
    MaxLife: Life,
    Mana,
    MaxMana: Mana,
    MagicList: magic,
    Inventory: inventory,
    MapNumber: classCode === 32 ? 3 : 0,
    MapPosX: classCode === 32 ? 180 : 182,
    MapPosY: classCode === 32 ? 117 : 128,
  };
}
