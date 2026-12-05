import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
export async function buildStatAllocationReference(directory: string) {
  const source = (
      await readFile(
        "/home/zdev/Documents/GitHub/MU-0.97d-Full/Source/MuServer/gameserver/GameServer/Source/UserCalc.cpp",
        "utf8",
      )
    ).replace(/\r/g, ""),
    start = source.indexOf("int gObjLevelUpPointAdd("),
    end = source.indexOf("\n}", start) + 2;
  if (start < 0 || end < 2) throw Error("Missing gObjLevelUpPointAdd");
  const code = `#include <iostream>\nusing BYTE=unsigned char;\n#define TRUE 1\n#define FALSE 0\n#define LOGC_RED 0\nstruct Obj{int Type=1,m_Index=0,Strength=0,Dexterity=0,Vitality=0,Energy=0,LevelUpPoint=0;float Life=0,Mana=0,MaxLife=0,MaxMana=0,VitalityToLife=0,EnergyToMana=0;char AccountID[11]{},Name[11]{};};using LPOBJECTSTRUCT=Obj*;void LogAddC(int,...){}struct Messages{const char*Get(int){return "invalid";}}lMsg;void gObjCalcMaxLifePower(int){}void gObjCalCharacter(int){}\n${source.slice(start, end)}\nint main(){int n;std::cin>>n;while(n--){Obj h;int stat,Class;std::cin>>stat>>Class>>h.Strength>>h.Dexterity>>h.Vitality>>h.Energy>>h.LevelUpPoint>>h.Life>>h.MaxLife>>h.Mana>>h.MaxMana;float vit[4]={1,3,2,2},ene[4]={2,1,1.5,2};h.VitalityToLife=vit[Class];h.EnergyToMana=ene[Class];int ok=gObjLevelUpPointAdd(stat,&h);std::cout<<ok<<" "<<h.Strength<<" "<<h.Dexterity<<" "<<h.Vitality<<" "<<h.Energy<<" "<<h.LevelUpPoint<<" "<<h.Life<<" "<<h.MaxLife<<" "<<h.Mana<<" "<<h.MaxMana<<std::endl;}}`;
  const cpp = join(directory, "allocation.cpp"),
    binary = join(directory, "allocation");
  await writeFile(cpp, code);
  const build = spawnSync("g++", ["-std=c++17", "-O0", cpp, "-o", binary], { encoding: "utf8", timeout: 15000 });
  if (build.status !== 0) throw Error(build.stderr || String(build.error));
  return binary;
}
