import { constants } from "node:fs";
import { open } from "node:fs/promises";
export async function readJsonResource(path: string): Promise<unknown> {
  const invalid = () => new Error(`Invalid JSON resource ${path}: expected a regular UTF-8 file <=1MiB`);
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size > 1048576) throw invalid();
    const bytes = Buffer.alloc(1048577);
    let size = 0;
    while (size < bytes.length) {
      const read = await file.read(bytes, size, bytes.length - size, null);
      if (!read.bytesRead) break;
      size += read.bytesRead;
    }
    if (size > 1048576) throw invalid();
    try {
      return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, size)));
    } catch {
      throw invalid();
    }
  } finally {
    await file.close();
  }
}
