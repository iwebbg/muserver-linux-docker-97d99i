/** Skill 16 Mana Shield (Soul Barrier). Source CObjUseSkill::WizardMagicDefense and the
 * m_WizardSkillDefense branch of gObjAttack, with these deliberate corrections:
 * - the source accepts any target whose PartyNumber equals the caster's, and two characters
 *   without a party both have -1, so anyone could be shielded; here only the caster (or, once
 *   parties exist, a real party member) can be;
 * - the source charges MP before checking the effect applied; here a refused cast is free;
 * - the source cost is (WORD)mana/100*2, which is 0 below 100 mana and wraps above 65535, so a
 *   low-mana shield absorbed for free; here each absorption costs at least 1 mana. */
export function manaShieldEffect(
  hero: { Dexterity: number; Energy: number },
  settings: ManaShieldSettings = readManaShieldSettings(),
) {
  return {
    percent: Math.min(
      settings.maxPercent,
      10 + Math.trunc(hero.Dexterity / settings.agilityDivisor) + Math.trunc(hero.Energy / settings.energyDivisor),
    ),
    seconds: settings.startSeconds + Math.trunc(hero.Energy / settings.durationDivisor),
  };
}
/** DTData/Common.ini [ManaShield]: AgilityPercent and EnergyPercent are the divisors of Dexterity and Energy in the
 * absorbed percent (source 50 and 200), StartTime the base seconds (60), DurationPointsPerSecond the Energy divisor
 * of the extra seconds (40) and MaximumPercentage the cap of the absorbed percent. */
export interface ManaShieldSettings {
  readonly agilityDivisor: number;
  readonly energyDivisor: number;
  readonly startSeconds: number;
  readonly durationDivisor: number;
  readonly maxPercent: number;
}
export function readManaShieldSettings(env: NodeJS.ProcessEnv = {}): ManaShieldSettings {
  const integer = (name: string, fallback: number, min: number, max: number) => {
    const value = env[name] ?? String(fallback);
    if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max) throw Error(`Invalid ${name}`);
    return Number(value);
  };
  return Object.freeze({
    agilityDivisor: integer("MU_MANA_SHIELD_AGILITY_DIVISOR", 50, 1, 65535),
    energyDivisor: integer("MU_MANA_SHIELD_ENERGY_DIVISOR", 200, 1, 65535),
    startSeconds: integer("MU_MANA_SHIELD_START_SECONDS", 60, 0, 3600),
    durationDivisor: integer("MU_MANA_SHIELD_DURATION_DIVISOR", 40, 1, 65535),
    maxPercent: integer("MU_MANA_SHIELD_MAX_PERCENT", 100, 1, 100),
  });
}
/** Returns the reduced damage and remaining mana, or null when the shield cannot pay. */
export function absorbWithManaShield(percent: number, mana: number, damage: number) {
  if (!(percent > 0) || !(damage > 0) || !(mana >= 1)) return null;
  const cost = Math.max(1, Math.trunc(mana / 100) * 2);
  if (cost >= mana) return null;
  return { damage: damage - Math.trunc((damage * percent) / 100), mana: Math.fround(mana - cost) };
}
/** GCMagicCancelSend: C1/6/1B definition and BE actor. */
export function magicCancelPacket(definition: number, actor: number) {
  return Buffer.from([0xc1, 6, 0x1b, definition, actor >>> 8, actor & 255]);
}
