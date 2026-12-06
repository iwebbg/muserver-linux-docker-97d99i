/** Skill 16 Mana Shield (Soul Barrier). Source CObjUseSkill::WizardMagicDefense and the
 * m_WizardSkillDefense branch of gObjAttack, with these deliberate corrections:
 * - the source accepts any target whose PartyNumber equals the caster's, and two characters
 *   without a party both have -1, so anyone could be shielded; here only the caster (or, once
 *   parties exist, a real party member) can be;
 * - the source charges MP before checking the effect applied; here a refused cast is free;
 * - the source cost is (WORD)mana/100*2, which is 0 below 100 mana and wraps above 65535, so a
 *   low-mana shield absorbed for free; here each absorption costs at least 1 mana. */
export function manaShieldEffect(hero: { Dexterity: number; Energy: number }) {
  return {
    percent: 10 + Math.trunc(hero.Dexterity / 50) + Math.trunc(hero.Energy / 200),
    seconds: 60 + Math.trunc(hero.Energy / 40),
  };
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
