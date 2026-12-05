import { requireBudget } from "../testing/budget.mjs";
await requireBudget();
import { readdir, mkdir, copyFile, stat, readFile, writeFile } from "node:fs/promises";
import { parseItems } from "../../services/dataserver/src/items/catalog.ts";
import { itemDocument, shopDocument, eventBagDocument, skillDocument } from "./resource-documents.mjs";
import { constants } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
/** Copy operator-editable resources without ever replacing an existing edit. */
export async function importConfiguration(source, destination) {
  const counts = { copied: 0, retained: 0 };
  let definitions;
  const converted = async (folder, name, document) => {
    await mkdir(resolve(destination, folder), { recursive: true });
    try {
      await writeFile(resolve(destination, folder, name), JSON.stringify(document, null, 2) + "\n", { flag: "wx" });
      counts.copied++;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      counts.retained++;
    }
  };
  const getDefinitions = async () =>
    (definitions ??= parseItems(
      new TextDecoder("euc-kr").decode(await readFile(resolve(source, "lang/kor/item(Kor).txt"))),
    ));
  for (const name of await readdir(source)) {
    const folder = /^shop(?:[0-9]|1[0-2])\.txt$/.test(name)
      ? "shops"
      : /^Terrain(?:[1-9]|1[0-2])\.att$/.test(name)
        ? "maps"
        : /^eventitembag(?:[0-9]|1[0-2])?\.txt$/.test(name)
          ? "eventitembags"
          : null;
    if (!folder) continue;
    const from = resolve(source, name),
      info = await stat(from);
    if (!info.isFile() || info.size > 1048576) throw Error(`Invalid resource ${name}`);
    if (folder !== "maps") {
      const target = resolve(destination, folder, name.replace(/\.txt$/, ".json"));
      try {
        await stat(target);
        counts.retained++;
        continue;
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
      const text = new TextDecoder("euc-kr").decode(await readFile(from)),
        catalog = await getDefinitions();
      await converted(
        folder,
        name.replace(/\.txt$/, ".json"),
        folder === "shops"
          ? shopDocument(text, Number(/\d+/.exec(name)[0]), catalog)
          : eventBagDocument(text, name.replace(/\.txt$/, ""), catalog),
      );
      continue;
    }
    await mkdir(resolve(destination, folder), { recursive: true });
    try {
      await copyFile(from, resolve(destination, folder, name), constants.COPYFILE_EXCL);
      counts.copied++;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      counts.retained++;
    }
  }
  // Text item tables become named JSON; preserve every existing operator edit.
  const itemSource = resolve(source, "lang/kor/item(Kor).txt");
  let itemInfo;
  try {
    itemInfo = await stat(itemSource);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  if (itemInfo) {
    if (!itemInfo.isFile() || itemInfo.size > 1048576) throw Error("Invalid item source");
    const definitions = parseItems(new TextDecoder("euc-kr").decode(await readFile(itemSource)));
    await mkdir(resolve(destination, "items"), { recursive: true });
    try {
      await writeFile(
        resolve(destination, "items/Item.json"),
        JSON.stringify(itemDocument(definitions), null, 2) + "\n",
        { flag: "wx" },
      );
      counts.copied++;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      counts.retained++;
    }
  }
  const skillSource = resolve(source, "lang/kor/skill(Kor).txt");
  let skillInfo;
  try {
    skillInfo = await stat(skillSource);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  if (skillInfo) {
    try {
      await stat(resolve(destination, "skills/Skill.json"));
      counts.retained++;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      if (!skillInfo.isFile() || skillInfo.size > 1048576) throw Error("Invalid skill source");
      await converted(
        "skills",
        "Skill.json",
        skillDocument(new TextDecoder("euc-kr").decode(await readFile(skillSource))),
      );
    }
  }
  return counts;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const source = process.env.MU_CONFIG_SOURCE || process.env.MU_SERVER_DATA_DIR;
  if (!source) throw Error("Set MU_SERVER_DATA_DIR in .env or MU_CONFIG_SOURCE to the source Data folder");
  console.log(JSON.stringify(await importConfiguration(source, resolve("config"))));
}
