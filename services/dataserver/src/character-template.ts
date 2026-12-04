/** Base stats: DataServer Source/WZ_CreateCharacter.sql DefaultClassType.
 * Naked/zero-Zen creation remains the current rebuild policy. Noria spawn is
 * deterministic inside MapClass.cpp gRegenRect[3], not its random login reset.
 * MG eligibility is checked transactionally by Characters.create; starter gear is pending. */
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
    Inventory: Buffer.alloc(760, 255),
    MapNumber: classCode === 32 ? 3 : 0,
    MapPosX: classCode === 32 ? 180 : 182,
    MapPosY: classCode === 32 ? 117 : 128,
  };
}
