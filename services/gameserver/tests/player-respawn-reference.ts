import { readFile, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
export async function buildPlayerRespawnReference(directory: string) {
  const source = (
      await readFile(
        "/home/zdev/Documents/GitHub/MU-0.97d-Full/Source/MuServer/gameserver/GameServer/Source/MapClass.cpp",
        "utf8",
      )
    ).replace(/\r/g, ""),
    start = source.indexOf("void MapClass::GetMapPos("),
    end = source.indexOf("\n}", start) + 2;
  if (start < 0 || end < 2) throw Error("Missing source GetMapPos");
  const body = source
    .slice(start, end)
    .replace(/__try/g, "try")
    .replace(/__except\([^\n]*\)/g, "catch(...)");
  const rectangles = [...source.matchAll(/SetRect\(&gRegenRect\[(\d+)\],\s*(\d+),\s*(\d+),\s*(\d+),\s*(\d+)\)/g)]
    .filter((m) => Number(m[1]) <= 8)
    .map((m) => `gRegenRect[${m[1]}]={${m.slice(2).join(",")}};`)
    .join("");
  if (!rectangles) throw Error("Missing source rectangles");
  const code = `#include <iostream>\n#include <vector>\nusing BYTE=unsigned char;\nstd::vector<int> raw;int draws=0;int nextRandom(){return raw.at(draws++);}\n#define rand nextRandom\nvoid LogAdd(const char*,...){}struct Messages{const char*Get(int){return "failed";}}lMsg;\nstruct Rect{int left,top,right,bottom;};struct MapClass{Rect gRegenRect[9];int mode=0;MapClass(){${rectangles}}BYTE GetAttr(int x,int y){return mode==0?0:mode==1?4:((x+y)%3==0?8:1);}void GetMapPos(short,short&,short&);};\n${body}\nint main(){int n;std::cin>>n;while(n--){MapClass m;int map;short x,y;std::cin>>map>>x>>y>>m.mode;raw.resize(100);for(int&v:raw)std::cin>>v;draws=0;m.GetMapPos(map,x,y);std::cout<<x<<" "<<y<<" "<<draws<<std::endl;}}`;
  const cpp = join(directory, "respawn-reference.cpp"),
    binary = join(directory, "respawn-reference");
  await writeFile(cpp, code);
  const build = spawnSync("g++", ["-std=c++17", "-O0", cpp, "-o", binary], { encoding: "utf8", timeout: 15000 });
  if (build.status !== 0) throw Error(build.stderr || String(build.error));
  return binary;
}
