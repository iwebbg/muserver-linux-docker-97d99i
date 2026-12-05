import { readFile, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
export async function buildMonsterExperienceReference(directory: string) {
  const source = (
    await readFile(
      "/home/zdev/Documents/GitHub/MU-0.97d-Full/Source/MuServer/gameserver/GameServer/Source/UserCalc.cpp",
      "utf8",
    )
  ).replace(/\r/g, "");
  const start = source.indexOf(
      "int gObjMonsterExpSingle(LPOBJECTSTRUCT lpObj, LPOBJECTSTRUCT lpTargetObj, int dmg, int tot_dmg)",
    ),
    end = source.indexOf("\n}", start) + 2;
  if (start < 0 || end < 2) throw Error("Missing monster experience source");
  const cpp = join(directory, "monster-exp.cpp"),
    binary = join(directory, "monster-exp");
  await writeFile(
    cpp,
    `#include <iostream>\n#include <cstdint>\nstruct OBJECT{int Level=0,MapNumber=0,Type=1;int32_t Experience=0;};using LPOBJECTSTRUCT=OBJECT*;\n#define OBJTYPE_CHARACTER 1\nuint32_t gLevelExperience[401]{};float gAddExperience=1;int raw=0,draws=0;int nextRandom(){draws++;return raw;}\n#define rand nextRandom\nstruct Event{int gObjMonsterExpSingle(LPOBJECTSTRUCT,LPOBJECTSTRUCT,int,int){return 0;}}g_DevilSquare;void gObjLevelUp(LPOBJECTSTRUCT,int){}\n${source.slice(start, end)}\nint main(){for(int n=1;n<=400;n++){gLevelExperience[n]=(9+n)*n*n*10;if(n>255){int o=n-255;gLevelExperience[n]+=(9+o)*o*o*1000;}}int count;std::cin>>count;while(count--){OBJECT a,b;int damage,maxLife;std::cin>>a.Level>>b.Level>>a.MapNumber>>damage>>maxLife>>gAddExperience>>raw;draws=0;int exp=gObjMonsterExpSingle(&a,&b,damage,maxLife);std::cout<<(exp>0?exp:0)<<" "<<draws<<"\\n";}}`,
  );
  const run = spawnSync("g++", ["-std=c++17", "-O0", "-fwrapv", cpp, "-o", binary], {
    encoding: "utf8",
    timeout: 15000,
  });
  if (run.status !== 0) throw Error(run.stderr || String(run.error));
  return binary;
}
