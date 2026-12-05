import { readFile, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
/** Source CItem-independent physical damage plus the actual gObjAttack accuracy,
 * defense and minimum-damage block. Windows exception syntax is replaced only
 * for compilation; validated inputs never take its division-error branches. */
export async function buildNormalHitReference(directory: string, monster = false) {
  const source = (
    await readFile(
      "/home/zdev/Documents/GitHub/MU-0.97d-Full/Source/MuServer/gameserver/GameServer/Source/UserAttack.cpp",
      "utf8",
    )
  ).replace(/\r/g, "");
  const start = source.indexOf("int  gObjGetAttackDamage("),
    end = source.indexOf("\n}", start) + 2;
  const damage = source.slice(start, end);
  const blockStart = source.indexOf("BOOL bAllMiss = FALSE;"),
    blockEnd = source.indexOf("// 방어스킬 사용시", blockStart);
  if (start < 0 || end < 2 || blockStart < 0 || blockEnd < 0)
    throw Error("Missing normal-attack reference function/block");
  const block = source.slice(blockStart, blockEnd);
  const windows = (code: string) => code.replace(/__try/g, "try").replace(/__except\([^\n]*\)/g, "catch(...)");
  const constants = [...new Set((damage + block).match(/\bAT_[A-Z_0-9]+\b/g) ?? [])];
  const fields = [
    ...new Set([
      "Type",
      "Class",
      "Level",
      ...[(damage + block).matchAll(/(?:lpObj|lpTargetObj)->([a-zA-Z0-9_]+)/g)].flatMap((iterator) =>
        [...iterator].map((m) => m[1]!),
      ),
    ]),
  ].filter((f) => f !== "pInventory" && f !== "Name");
  let code = `#include <iostream>\n#include <vector>\nusing BYTE=unsigned char;using BOOL=int;\n#define FALSE 0\n#define TRUE 1\n#define EXCEPTION_EXECUTE_HANDLER 0\n#define EQUIPMENT_WEAPON_RIGHT 0\n#define EQUIPMENT_WEAPON_LEFT 1\n#define EQUIPMENT_WING 7\n#define OBJTYPE_CHARACTER 1\n#define OBJTYPE_MONSTER 2\n#define OBJTYPE_NPC 3\n#define ITEM_BOW 128\n#define ITEM_STAFF 160\n#define ITEM_SHIELD 192\n#define MAX_ITEM_INDEX 32\n#define CLASS_WIZARD 0\n#define CLASS_KNIGHT 1\n#define CLASS_MAGUMSA 3\n${constants.map((f, i) => `#define ${f} ${i + 1}`).join("\n")}\nint draws=0;std::vector<int> randoms;int nextRandom(){return randoms.at(draws++);}\n#define rand nextRandom\nstruct CItem {int m_Type=-1;BOOL IsItem(){return FALSE;}int IsWingOpGetOnePercentDamage(){return 0;}};struct OBJECT {${fields.map((f) => `int ${f}=0;`).join("")}char Name[11]{};CItem pInventory[12];};using LPOBJECTSTRUCT=OBJECT*;int recordedFlags=0;bool wore=false;void GCDamageSend(int,int,int,int,int flags){recordedFlags=flags;}void GCMagicAttackNumberSend(LPOBJECTSTRUCT,int,int,int){}void gObjWeaponDurDown(LPOBJECTSTRUCT,LPOBJECTSTRUCT,int){wore=true;}int gObjGetAttackDamageWizard(LPOBJECTSTRUCT,int,void*,BYTE&){return 0;}void LogAdd(const char*,...){}struct Messages{const char*Get(int){return "invalid";}}lMsg;\n${windows(damage)}\nint resolve(LPOBJECTSTRUCT lpObj,LPOBJECTSTRUCT lpTargetObj){int AttackDamage=0,skill=0,magicsend=0,skillSuccess=1;void*lpMagic=nullptr;BYTE MsgDamage=0;${windows(block)}recordedFlags=MsgDamage;return AttackDamage;}\nint main(){int n;std::cin>>n;while(n--){OBJECT a,b;a.Type=OBJTYPE_CHARACTER;std::cin>>a.Level>>a.Strength>>a.Dexterity>>a.Class>>a.pInventory[0].m_Type>>a.pInventory[1].m_Type>>a.m_AttackDamageMinRight>>a.m_AttackDamageMaxRight>>a.m_AttackDamageMinLeft>>a.m_AttackDamageMaxLeft>>a.m_CriticalDamage>>b.m_Defense>>b.m_SuccessfulBlocking;a.Level=(short)a.Level;randoms.resize(16);for(int&v:randoms)std::cin>>v;draws=0;recordedFlags=0;wore=false;int damage=resolve(&a,&b);std::cout<<damage<<" "<<recordedFlags<<" "<<wore<<" "<<draws<<"\\n";}}`;
  if (monster)
    code =
      code.slice(0, code.indexOf("int main()")) +
      `int main(){int n;std::cin>>n;while(n--){OBJECT a,b;a.Type=OBJTYPE_MONSTER;std::cin>>a.Level>>a.m_AttackDamageMin>>a.m_AttackDamageMax>>a.m_AttackRating>>b.m_Defense>>b.m_SuccessfulBlocking;a.Level=(short)a.Level;randoms.resize(16);for(int&v:randoms)std::cin>>v;draws=0;recordedFlags=0;wore=false;int damage=resolve(&a,&b);std::cout<<damage<<" "<<recordedFlags<<" "<<draws<<std::endl;}}`;
  const cpp = join(directory, "hit-reference.cpp"),
    binary = join(directory, "hit-reference");
  await writeFile(cpp, code);
  const build = spawnSync("g++", ["-std=c++17", "-O0", cpp, "-o", binary], { encoding: "utf8", timeout: 15000 });
  if (build.status !== 0) throw Error(build.stderr || String(build.error));
  return binary;
}
