import { skillClassAllowed, type SkillDefinition } from "./skills/definitions.ts";
export interface SpellCaster {
  Class: number;
  Life: number;
  Mana: number;
  MagicList: Buffer;
}
/** Source CObjUseSkill captures integer MP/AG before RunningSkill; already-owned
 * skills check class, not learning-level/energy requirements on every cast. */
export function spellVitals(hero: SpellCaster, ability: number, skill: SkillDefinition) {
  if (
    !Number.isFinite(hero.Life) ||
    hero.Life < 0 ||
    hero.Life > 2147483647 ||
    !Number.isFinite(hero.Mana) ||
    hero.Mana < 0 ||
    Math.fround(hero.Mana) > 2147483647 ||
    !Number.isInteger(ability) ||
    ability < 0 ||
    ability > 65535 ||
    !Buffer.isBuffer(hero.MagicList) ||
    hero.MagicList.length !== 60
  )
    throw Error("Invalid spell caster");
  const refused = (reason: string) => ({ ok: false, reason, Mana: hero.Mana, Ability: ability });
  if (hero.Life <= 0) return refused("dead_character");
  if (![0, 1, 16, 17, 32, 33, 48].includes(hero.Class) || !skillClassAllowed(skill, hero.Class))
    return refused("unsupported_spell_class");
  if (!Array.from({ length: 20 }, (_, slot) => hero.MagicList[slot * 3]).includes(skill.id))
    return refused("unowned_skill");
  const { Mana: mana, Ability: bp } = remainingSpellResources(hero.Mana, ability, skill);
  if (mana < 0) return refused("not_enough_mana");
  if (bp < 0) return refused("not_enough_ability");
  return { ok: true, reason: null, Mana: Math.trunc(mana), Ability: bp };
}

export function remainingSpellResources(
  mana: number,
  ability: number,
  skill: Pick<SkillDefinition, "mana" | "abilityCost">,
) {
  if (
    !Number.isFinite(mana) ||
    mana < 0 ||
    Math.fround(mana) > 2147483647 ||
    !Number.isInteger(ability) ||
    ability < 0 ||
    ability > 65535 ||
    ![skill.mana, skill.abilityCost].every((n) => Number.isInteger(n) && n >= 0 && n <= 65535)
  )
    throw Error("Invalid spell resource state");
  const remaining = Math.fround(Math.fround(mana) - skill.mana),
    bp = ability - skill.abilityCost;
  return Object.freeze({ Mana: remaining < 0 ? -1 : Math.trunc(remaining), Ability: bp < 0 ? -1 : bp });
}
