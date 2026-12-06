# Source bugs corrected in the rewrite

Owner rule (2026-12-06): a bug in the original C++ server is not ported; the rewrite implements the
intended behavior and records the difference here. **Final check:** when the source rewrite is
complete, review every row below against the original behavior and confirm the correction (and its
test) is still wanted. Add a row whenever a new source defect is found or deliberately not copied.

## A. Corrected (source behavior NOT ported)

| #   | Area                                         | Source defect (file)                                                                                                                                                    | Rewrite behavior                                                                           | Test                                                         |
| --- | -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------ |
| 1   | Mana Shield 16 target                        | `WizardMagicDefense` (ObjUseSkill.cpp) accepts any target when `PartyNumber` is equal; two players without a party are both -1, so anyone can be shielded               | Only the caster; party members once a party system exists                                  | mana-shield.test.ts, sword-live.test.ts                      |
| 2   | Mana Shield 16 cost                          | MP/AG are spent even when the effect is refused (RunningSkill returns TRUE)                                                                                             | Refused casts are free                                                                     | mana-shield.test.ts                                          |
| 3   | Mana Shield 16 absorption                    | Cost `(WORD)Mana/100*2` is 0 below 100 mana and wraps above 65535                                                                                                       | Each absorption costs `max(1, trunc(mana/100)*2)`, no wrap, skipped when it cannot be paid | mana-shield.test.ts                                          |
| 4   | Elf Heal 26 / Defense 27 / Attack 28 targets | `SkillHealing/Defense/Attack` (ObjUseSkill.cpp) do no party, range or enemy check: any player index anywhere can be healed/buffed                                       | Only the caster; party/other targets need a party system and range check                   | sword-skill.test.ts, mana-shield.test.ts, sword-live.test.ts |
| 5   | Orb learning                                 | `GetSkillNumberInex`/`CMagicInf::Set` (MagicInf.cpp) fall back to Poison for group-12 items without a mapping, and `ProtocolUseItem` routes all of (12,8)-(12,21) there | Unmapped group-12 items teach nothing (`learnedSkillId` returns null)                      | sword-skill.test.ts                                          |
| 6   | Weapon skills on equip                       | `gObjWeaponMagicAdd` (UserMagic.cpp) adds the skill once per worn item (duplicates) and `gObjInventoryDeleteItem` removes only the first copy                           | Computed list, one entry per skill, always matches worn items; never stored                | sword-skill.test.ts                                          |
| 7   | Target teleport 15 (not implemented yet)     | CGTargetTeleportRecv party -1 == -1 and no range check (already fixed in the reference copy)                                                                            | Must use a real party, same map, 15-cell range when implemented                            | -                                                            |

## B. Source quirks currently retained (re-evaluate in the final check)

| #   | Area                         | Quirk kept                                                                                                                               | Where documented                  |
| --- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| 1   | Scroll learning requirements | `CItem::Convert` stores the int32 requirement in a WORD (`& 65535`)                                                                      | services/*/src/skills/learning.ts |
| 2   | Minimum normal damage        | Literal level/10 condition: with level < 10 and damage 0 the result stays 0                                                              | COMBAT.md (normal hit)            |
| 3   | Fractional vitals            | Source WORD truncation of fractional Life/Mana in packets                                                                                | COMBAT.md (vitals)                |
| 4   | Monster/damage RNG order     | MSVCRT 15-bit `rand` modulo draws and their order                                                                                        | COMBAT.md                         |
| 5   | Elf buff view state          | Source swaps the view-state bits when clearing attack (0xF7) and defense (0xFB); not ported, viewport state bits are not sent at all yet | COMBAT.md (skills 27/28)          |
| 6   | Multi Arrow speed gate       | Per-serial speed detection approximated by the shared attack speed gate                                                                  | COMBAT.md (skill 24)              |
| 7   | Weapon-skill list positions  | Weapon skills occupy the highest free list slots instead of the source first-free slot (client display index only)                       | weapon-skills.ts                  |
