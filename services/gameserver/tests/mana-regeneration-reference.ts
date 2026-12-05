import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
export async function buildManaRegenerationReference(directory: string) {
  const root = "/home/zdev/Documents/GitHub/MU-0.97d-Full/Source/MuServer/gameserver/GameServer/Source/",
    item = (await readFile(root + "UserUseItem.cpp", "utf8")).replace(/\r/g, ""),
    calc = (await readFile(root + "UserCalc.cpp", "utf8")).replace(/\r/g, "");
  const body = (s: string, key: string) => {
    const a = s.indexOf(key),
      b = s.indexOf("\n}", a) + 2;
    if (a < 0 || b < 2) throw Error("Missing mana reference " + key);
    return s.slice(a, b);
  };
  const code = `#include <iostream>\n#include <cstring>\n#include <cstdint>\nusing BYTE=uint8_t;using WORD=uint16_t;using BOOL=int;\n#define TRUE 1\n#define FALSE 0\n#define CLASS_WIZARD 0\n#define CLASS_KNIGHT 1\n#define CLASS_ELF 2\n#define CLASS_MAGUMSA 3\nstruct Obj{int m_Index=0,m_ManaFillCount=2,Class=0,Strength=0,Dexterity=0,Vitality=0,Energy=0,MaxBP=0,AddBP=0,BP=0,MapNumber=0,X=0,Y=0;float Mana=0,MaxMana=0,AddMana=0;};using LPOBJECTSTRUCT=Obj*;Obj gObj[1];int safe=0,sent=0;struct Map{BYTE GetAttr(int,int){return safe;}}MapC[1];void GCManaSend(int,short,BYTE,BYTE,WORD){sent++;}\n${body(calc, "void gObjSetBP(int aIndex)\n{")}\n${body(item, "void gObjManaPotionFill(LPOBJECTSTRUCT lpObj)\n{")}\nint main(){int n;std::cin>>n;while(n--){gObj[0]=Obj{};auto&o=gObj[0];std::cin>>o.Class>>o.Strength>>o.Dexterity>>o.Vitality>>o.Energy>>o.Mana>>o.MaxMana>>o.BP>>safe;sent=0;gObjSetBP(0);gObjManaPotionFill(&o);uint32_t bits;std::memcpy(&bits,&o.Mana,4);std::cout<<bits<<" "<<o.BP<<" "<<o.MaxBP<<" "<<sent<<" "<<o.m_ManaFillCount<<std::endl;}}`;
  const cpp = join(directory, "mana.cpp"),
    binary = join(directory, "mana");
  await writeFile(cpp, code);
  const build = spawnSync("g++", ["-std=c++17", "-O0", cpp, "-o", binary], { encoding: "utf8", timeout: 15000 });
  if (build.status !== 0) throw Error(build.stderr || String(build.error));
  return binary;
}
