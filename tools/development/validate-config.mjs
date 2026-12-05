import { requireBudget } from "../testing/budget.mjs";
await requireBudget();
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { readItemCatalog } from "../../services/dataserver/src/items/catalog.ts";
import { readSkillDefinitions } from "../../services/dataserver/src/skills/definitions.ts";
import { readEventBags } from "../../services/gameserver/src/events/item-bags.ts";
export async function validateConfiguration(directory = resolve("config")) {
  const catalog = await readItemCatalog("", resolve(directory, "shops"), resolve(directory, "items"));
  const bags = await readEventBags(resolve(directory, "eventitembags"), catalog.definitions);
  const skills = await readSkillDefinitions(resolve(directory, "skills"));
  return {
    skills: skills.size,
    items: catalog.definitions.size,
    shops: catalog.shops.size,
    shopEntries: [...catalog.shops.values()].reduce((sum, rows) => sum + rows.length, 0),
    eventBags: bags.size,
    eventBagEntries: [...bags.values()].reduce((sum, rows) => sum + rows.length, 0),
    eventDropsActive: false,
  };
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    console.log(JSON.stringify(await validateConfiguration(process.argv[2])));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
