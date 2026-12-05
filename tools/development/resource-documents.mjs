import { parseSkillDefinitions } from "../../services/dataserver/src/skills/definitions.ts";
import { parseShop } from "../../services/dataserver/src/items/catalog.ts";
import { parseEventBagDocument } from "../../services/gameserver/src/events/item-bags.ts";
// Shop IDs follow user.cpp gObjSetMonster; special-interface tables stay inactive.
const shops = [
  "Blacksmith — Lorencia (NPC251)",
  "Liaman the Barmaid — Lorencia (NPC255)",
  "Pasi the Wizard — Lorencia (NPC254)",
  "Road Merchant — Lorencia (NPC250)",
  "Peddler — Lorencia (NPC248)",
  "Potion Girl — Lorencia (NPC253/239)",
  "Barmaid — Devias (NPC244)",
  "Wizard — Devias (NPC245)",
  "Weapon Merchant — Devias (NPC246)",
  "Craftsman — Noria (NPC243)",
  "Lala the Elf — Noria (NPC242)",
  "Vault Keeper (NPC240): retained stock table; vault uses its special interface",
  "Chaos Goblin (NPC238): retained stock table; chaos interface not implemented",
];
const bags = {
  eventitembag: "Box of Luck / Box of Gold",
  eventitembag2: "Death King (source Mon55)",
  eventitembag3: "Second-level wings — Taikan bag (source Mon53; current source Taikan drops Kundun+2)",
  eventitembag4: "Star of Christmas",
  eventitembag5: "Firecracker / Heart of Love (shared bag)",
  eventitembag6: "Gold Medal",
  eventitembag7: "Silver Medal",
  eventitembag8: "Box of Kundun+1 / source GoldGoblenItemBag",
  eventitembag9: "Box of Kundun+2 / source TitanItemBag",
  eventitembag10: "Box of Kundun+3 / source GoldDerconItemBag",
  eventitembag11: "Box of Kundun+4 / source DevilLizardKingItemBag",
  eventitembag12: "Box of Kundun+5 / source KanturItemBag",
};
export function itemDocument(definitions) {
  return {
    _comment: "Item definitions — DarksTeam 97d+99i. Edit named attributes; _comment is descriptive only.",
    items: [...definitions.values()].map((item) => ({ _comment: item.name, ...item })),
  };
}
export function shopDocument(text, id, definitions) {
  return {
    _comment: `shop${id}: ${shops[id]}`,
    items: parseShop(text, definitions).map(({ definition, ...item }) => ({
      _comment: `${definitions.get(definition).name} +${item.level}`,
      group: Math.floor(definition / 32),
      index: definition % 32,
      ...item,
    })),
  };
}
export function eventBagDocument(text, name, definitions) {
  if (!Object.hasOwn(bags, name)) throw Error(`Unknown event bag ${name}`);
  const items = text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line) => line.split("//")[0].trim())
    .filter(Boolean)
    .map((line, i) => {
      const tokens = line.split(/\s+/);
      if (tokens.length !== 6 || tokens.some((token) => !/^\d+$/.test(token)))
        throw Error(`Invalid ${name} source row${i + 1}`);
      const [group, index, level, skill, excellent, option] = tokens.map(Number),
        definition = definitions.get(group * 32 + index);
      if (!definition) throw Error(`Unknown ${name} item ${group}/${index}`);
      return { _comment: `${definition.name} +${level}`, group, index, level, skill, excellent, option };
    });
  const document = {
    _comment: `${name}: ${bags[name]}. Column excellent selects the source normal/excellent pool; drops are not active yet.`,
    items,
  };
  parseEventBagDocument(document, definitions, name);
  return document;
}

/** Development import only. Runtime consumes named JSON, never legacy skill text. */
export function skillDocument(text) {
  const skills = text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line) => line.split("//")[0].trim())
    .filter(Boolean)
    .map((line) => {
      const m = /^(\d+)\s+"([^"\r\n]+)"\s+([\d\s]+)$/.exec(line);
      if (!m) throw Error("Invalid skill source row");
      const v = m[3].trim().split(/\s+/).map(Number);
      if (v.length !== 10) throw Error("Invalid skill source columns");
      return {
        id: Number(m[1]),
        name: m[2],
        requiredLevel: v[0],
        damage: v[1],
        mana: v[2],
        abilityCost: v[3],
        range: v[4],
        energyRate: v[5],
        classRequirements: { wizard: v[6], knight: v[7], elf: v[8], gladiator: v[9] },
      };
    });
  const document = {
    _comment:
      "DarksTeam 97d+99i skill(Kor).txt — named source values. Activation is documented in COMBAT.md; a row alone does not enable its handler.",
    skills,
  };
  parseSkillDefinitions(document);
  return document;
}
