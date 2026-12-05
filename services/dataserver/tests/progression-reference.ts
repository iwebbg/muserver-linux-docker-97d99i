import { readFile, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
/** Actual gObjLevelUp body, with unrelated network/save/BP hooks inert. Its
 * base350 cap is parameterized only to exercise the Linux maxLevel setting. */
export async function buildProgressionReference(directory: string) {
  const source = (
      await readFile(
        "/home/zdev/Documents/GitHub/MU-0.97d-Full/Source/MuServer/gameserver/GameServer/Source/UserCalc.cpp",
        "utf8",
      )
    ).replace(/\r/g, ""),
    start = source.indexOf("void gObjLevelUp(LPOBJECTSTRUCT lpObj, int addexp)"),
    end = source.indexOf("\n}", start) + 2;
  if (start < 0 || end < 2) throw Error("Missing level-up source");
  const code = `#include <iostream>\n#include <iomanip>\n#include <cstdint>\nusing BYTE=uint8_t;using WORD=uint16_t;using DWORD=uint32_t;int configuredMaxLevel=350;\n#define MAX_LEVEL configuredMaxLevel\n#define MAX_LEVELUPPOINT 5\n#define CLASS_MAGUMSA 3\nstruct OBJECT{int Level=0,Class=0,LevelUpPoint=0,m_Index=0;int32_t Experience=0,NextExp=0;float MaxLife=0,MaxMana=0,Life=0,Mana=0;int AddLife=0,AddMana=0,MaxBP=0,AddBP=0;char AccountID[11]{},Name[11]{};};using LPOBJECTSTRUCT=OBJECT*;DWORD gLevelExperience[401]{};struct Growth{float LevelLife,LevelMana;};struct ClassInfo{Growth DefClass[4]={{1,2},{2,.5f},{1,1.5f},{1,1}};}DCInfo;struct Messages{const char*Get(int){return "message";}}lMsg;void GCServerMsgStringSend(const char*,int,int){}void LogAddTD(const char*,...){}void gObjNextExpCal(LPOBJECTSTRUCT p){p->NextExp=gLevelExperience[p->Level];}void GJSetCharacterInfo(LPOBJECTSTRUCT,int){}void gObjSetBP(int){}void gObjGetStatPointState(int,short&,short&){}void GCLevelUpMsgSend(int,...){}void gObjCalcMaxLifePower(int){}\n${source.slice(start, end)}\nint main(){for(int n=1;n<=400;n++){gLevelExperience[n]=(9+n)*n*n*10;if(n>255){int over=n-255;gLevelExperience[n]+=(9+over)*over*over*1000;}}int count;std::cin>>count;std::cout<<std::setprecision(12);while(count--){OBJECT o;int amount;uint64_t experience;std::cin>>o.Class>>o.Level>>experience>>o.LevelUpPoint>>o.Life>>o.MaxLife>>o.Mana>>o.MaxMana>>configuredMaxLevel>>amount;o.Experience=(int32_t)experience;o.NextExp=gLevelExperience[o.Level];if(amount>0){o.Experience+=amount;gObjLevelUp(&o,amount);}std::cout<<o.Level<<" "<<(uint32_t)o.Experience<<" "<<o.LevelUpPoint<<" "<<o.Life<<" "<<o.MaxLife<<" "<<o.Mana<<" "<<o.MaxMana<<"\\n";}}`;
  const cpp = join(directory, "progression.cpp"),
    binary = join(directory, "progression");
  await writeFile(cpp, code);
  const build = spawnSync("g++", ["-std=c++17", "-O0", "-fwrapv", cpp, "-o", binary], {
    encoding: "utf8",
    timeout: 15000,
  });
  if (build.status !== 0) throw Error(build.stderr || String(build.error));
  return binary;
}
