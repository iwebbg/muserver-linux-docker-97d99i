import { requireBudget } from "../testing/budget.mjs";
await requireBudget();
import { readdir, mkdir, copyFile, stat } from "node:fs/promises";
import { constants } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
/** Copy operator-editable resources without ever replacing an existing edit. */
export async function importConfiguration(source, destination) {
  const counts = { copied: 0, retained: 0 };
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
    await mkdir(resolve(destination, folder), { recursive: true });
    try {
      await copyFile(from, resolve(destination, folder, name), constants.COPYFILE_EXCL);
      counts.copied++;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      counts.retained++;
    }
  }
  return counts;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const source = process.env.MU_CONFIG_SOURCE || process.env.MU_SERVER_DATA_DIR;
  if (!source) throw Error("Set MU_SERVER_DATA_DIR in .env or MU_CONFIG_SOURCE to the source Data folder");
  console.log(JSON.stringify(await importConfiguration(source, resolve("config"))));
}
