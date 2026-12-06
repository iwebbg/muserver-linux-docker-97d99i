import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
/** Actual Wizard damage, CMagicInf and attack accuracy/minimum bodies.
 * SEH is adapted for g++; validated tests never take division-error paths. */
export async function buildSpellReference(
  directory: string,
  mode: "damage" | "cost" | "flow" | "lightning" | "ice" | "poison" = "damage",
) {
  const root = "/home/zdev/Documents/GitHub/MU-0.97d-Full/Source/MuServer/gameserver/GameServer/",
    attack = (await readFile(root + "Source/UserAttack.cpp", "utf8")).replace(/\r/g, ""),
    magic = (await readFile(root + "Source/MagicInf.cpp", "utf8")).replace(/\r/g, ""),
    table = (await readFile(root + "Source/MagicDamage.cpp", "utf8")).replace(/\r/g, ""),
    use = (await readFile(root + "Source/ObjUseSkill.cpp", "utf8")).replace(/\r/g, ""),
    publicHeader = await readFile(root + "Include/public.h", "utf8");
  const body = (s: string, key: string) => {
      const a = s.indexOf(key),
        b = s.indexOf("\n}", a);
      if (a < 0 || b < a) throw Error("Missing spell source " + key);
      return s.slice(a, b + 2);
    },
    windows = (s: string) => s.replace(/__try/g, "try").replace(/__except\([^\n]*\)/g, "catch(...)"),
    damage = body(attack, "int gObjGetAttackDamageWizard("),
    a = attack.indexOf("BOOL bAllMiss = FALSE;"),
    b = attack.indexOf("// 방어스킬 사용시", a);
  if (a < 0 || b < a) throw Error("Missing magic hit block");
  const effectStart = attack.indexOf("if( skill == AT_SKILL_THUNDER ||"),
    effectEnd = attack.indexOf("if( skill == AT_SKILL_POISON )", effectStart),
    iceStart = attack.indexOf("else if( skill == AT_SKILL_SLOW )"),
    iceEnd = attack.indexOf("else if( skill == 51 )", iceStart),
    effect =
      mode === "poison"
        ? attack.slice(effectEnd, iceStart)
        : mode === "ice"
          ? attack.slice(iceStart, iceEnd).replace(/^else /, "")
          : mode === "lightning"
            ? attack.slice(effectStart, effectEnd)
            : "";
  if (mode === "poison" && (effectEnd < 0 || iceStart < effectEnd || iceStart >= a))
    throw Error("Missing Poison source ordering");
  if (mode === "ice" && (iceStart < 0 || iceEnd < iceStart || iceEnd >= a)) throw Error("Missing Ice source ordering");
  if (mode === "lightning" && (effectStart < 0 || effectEnd < effectStart)) throw Error("Missing Lightning source");
  const block = attack.slice(a, b),
    constants = [...new Set((block + effect).match(/\bAT_[A-Z_0-9]+\b/g) ?? [])],
    constantText = constants
      .map((key) => {
        const n = new RegExp("\\b" + key + "\\s*=\\s*(\\d+)").exec(publicHeader)?.[1];
        if (!n) throw Error("Missing skill constant " + key);
        return `#define ${key} ${n}`;
      })
      .join("\n"),
    fields = [
      ...new Set([...(damage + block + effect).matchAll(/(?:lpObj|lpTargetObj)->([A-Za-z0-9_]+)/g)].map((m) => m[1]!)),
    ].filter((f) => !["pInventory", "Name", "lpAttackObj"].includes(f));
  let code = `#include <iostream>
#include <cstring>
#include <cstdint>
#include <vector>
using BYTE=uint8_t;using WORD=uint16_t;using BOOL=int;
#define FALSE 0
#define TRUE 1
#define EXCEPTION_EXECUTE_HANDLER 0
#define EQUIPMENT_WEAPON_RIGHT 0
#define EQUIPMENT_WING 7
#define ITEM_STAFF 160
#define ITEM_SHIELD 192
#define OBJTYPE_CHARACTER 1
#define CLASS_WIZARD 0
#define CLASS_MAGUMSA 3
#define MAX_SKILL 256
#define MAX_CLASSTYPE 4
#define AT_SKILL_WHEEL 41
${constantText}
std::vector<int> randoms;int draws=0;int nextRandom(){return randoms.at(draws++);}
#define rand nextRandom
struct Messages{const char*Get(int){return "invalid";}}lMsg;void LogAdd(const char*,...){}void LogAddL(const char*,...){}void MsgBox(const char*,...){}
class CMagicDamage{public:int m_Damage[256],m_RequireEnergy[256]{};char m_Name[256][50]{};BYTE m_rLevel[256]{},m_Distance[256]{},m_RequireClass[256][4]{};WORD m_Mana[256]{},m_BrainPower[256]{};
CMagicDamage(){for(int&i:m_Damage)i=-1;}void Set(char*,int,int,int,int,int,int,BYTE*,int);int SkillGet(int n){return m_Damage[n];}int SkillGetMana(int);int SkillGetBP(int);int SkillGetRequireClass(int,int,int);};CMagicDamage MagicDamageC;
${body(table, "void CMagicDamage::Set(")}
${body(table, "int CMagicDamage::SkillGetMana(")}
${body(table, "int CMagicDamage::SkillGetBP(")}
${body(table, "int CMagicDamage::SkillGetRequireClass(int Cclass, int ChangeUP,")}
class CMagicInf{public:BYTE m_Level=0,m_Skill=255;int m_DamageMin=0,m_DamageMax=0;int Set(BYTE,BYTE);int GetDamage();};
${body(magic, "int CMagicInf::Set(BYTE aSkill,")}
${windows(body(magic, "int CMagicInf::GetDamage()"))}
struct CItem{int m_Type=-1,m_Magic=0,m_Level=0;float m_CurrentDurabilityState=0;BOOL IsItem(){return m_Type>=0;}int IsWingOpGetOnePercentDamage(){return 0;}};
struct Obj{${fields.map((f) => `int ${f}=0;`).join("")}Obj*lpAttackObj=nullptr;BYTE m_Resistance[4]{};float Mana=0;int BP=0,UseMagicNumber=255,UseMagicTime=0,UseMagicCount=5;char Name[11]{};CItem pInventory[12];};using LPOBJECTSTRUCT=Obj*;Obj gObj[1];
int recordedFlags=0,recordedSuccess=1,queued=0;
#define RESISTANCE_THUNDER 2
#define RESISTANCE_COLD 0
#define RESISTANCE_POISON 1
void gObjAddMsgSendDelay(LPOBJECTSTRUCT,int code,int,int delay){if(code!=2||delay!=150)throw 1;queued++;}
${body(attack, "BOOL retResistance(")}
bool wore=false;void GCDamageSend(int,int,int,int,int f){recordedFlags=f;}void GCMagicAttackNumberSend(LPOBJECTSTRUCT,int,int,int success){recordedSuccess=success;}void gObjWeaponDurDown(LPOBJECTSTRUCT,LPOBJECTSTRUCT,int){wore=true;}int gObjGetAttackDamage(LPOBJECTSTRUCT,int,BYTE&){return 0;}
${windows(damage)}
int resolve(LPOBJECTSTRUCT lpObj,LPOBJECTSTRUCT lpTargetObj,int skill,CMagicInf*lpMagic){int AttackDamage=0,magicsend=1,skillSuccess=1;BYTE MsgDamage=0;${effect}${windows(block)}recordedSuccess=skillSuccess;recordedFlags=MsgDamage;return AttackDamage;}
using DWORD=uint32_t;DWORD GetTickCount(){return 1234;}
int running=0,sentMana=-99,sentAbility=-99;
void GCManaSend(int,short mana,BYTE,BYTE,WORD bp){sentMana=(uint16_t)mana;sentAbility=bp;}
class CObjUseSkill{public:int GetUseMana(int,CMagicInf*);int GetUseBP(int,CMagicInf*);void UseSkill(int,int,CMagicInf*);BOOL RunningSkill(int,int,CMagicInf*){running++;gObj[0].Mana=1000;gObj[0].BP=1000;return TRUE;}};
${body(use, "int CObjUseSkill::GetUseMana(")}
${body(use, "int CObjUseSkill::GetUseBP(")}
${body(use, "void CObjUseSkill::UseSkill(int aIndex, int aTargetIndex,")}
`;
  if (mode === "damage" || mode === "lightning" || mode === "ice" || mode === "poison")
    code += `int main(){int n;std::cin>>n;while(n--){Obj a,b;a.Type=OBJTYPE_CHARACTER;int skill,d;${mode === "poison" ? "int resistance,active;std::cin>>resistance>>active;b.m_Resistance[1]=resistance;b.m_PoisonBeattackCount=active?20:0;b.m_ViewSkillState=active?1:0;" : mode === "ice" ? "int resistance,active;std::cin>>resistance>>active;b.m_Resistance[0]=resistance;b.m_ColdBeattackCount=active?10:0;b.m_ViewSkillState=active?2:0;" : mode === "lightning" ? "int resistance;std::cin>>resistance;b.m_Resistance[2]=resistance;" : ""}std::cin>>a.Level>>a.Strength>>a.Dexterity>>a.Class>>a.m_MagicDamageMin>>a.m_MagicDamageMax>>a.m_CriticalDamage>>b.m_Defense>>b.m_SuccessfulBlocking>>a.pInventory[0].m_Type>>a.pInventory[0].m_Magic>>a.pInventory[0].m_Level>>a.pInventory[0].m_CurrentDurabilityState>>skill>>d;MagicDamageC.m_Damage[skill]=d;CMagicInf info;info.Set(skill,0);randoms.resize(16);for(int&v:randoms)std::cin>>v;draws=0;recordedFlags=0;recordedSuccess=1;queued=0;wore=false;int damage=resolve(&a,&b,skill,&info);std::cout<<damage<<" "<<recordedFlags<<" "<<wore<<" "<<draws${mode === "poison" ? '<<" "<<recordedSuccess<<" "<<b.m_PoisonBeattackCount<<" "<<b.m_ViewSkillState' : mode === "ice" ? '<<" "<<recordedSuccess<<" "<<b.m_ColdBeattackCount<<" "<<b.m_ViewSkillState' : mode === "lightning" ? '<<" "<<recordedSuccess<<" "<<queued' : ""}<<"\\n";}}`;
  else if (mode === "cost")
    code += `int main(){int n;std::cin>>n;while(n--){MagicDamageC=CMagicDamage{};int id,d,level,mana,bp,range,energy,base,evolved;BYTE classes[4];std::cin>>id>>d>>level>>mana>>bp>>range>>energy;for(BYTE &c:classes){int v;std::cin>>v;c=v;}char name[]="Skill";MagicDamageC.Set(name,id,d,level,mana,bp,range,classes,energy);std::cin>>base>>evolved>>gObj[0].Mana>>gObj[0].BP;gObj[0].Type=OBJTYPE_CHARACTER;CMagicInf info;info.Set(id,0);CObjUseSkill use;std::cout<<info.m_DamageMin<<" "<<info.m_DamageMax<<" "<<MagicDamageC.m_RequireEnergy[id]<<" "<<MagicDamageC.SkillGetRequireClass(base,evolved,id)<<" "<<use.GetUseMana(0,&info)<<" "<<use.GetUseBP(0,&info)<<"\\n";}}`;
  else
    code += `int main(){int n;std::cin>>n;while(n--){gObj[0]=Obj{};gObj[0].Type=OBJTYPE_CHARACTER;MagicDamageC.m_Damage[17]=3;std::cin>>gObj[0].Mana>>gObj[0].BP>>MagicDamageC.m_Mana[17]>>MagicDamageC.m_BrainPower[17];CMagicInf info;info.m_Skill=17;running=0;sentMana=sentAbility=-99;CObjUseSkill use;use.UseSkill(0,1,&info);std::cout.precision(12);std::cout<<gObj[0].Mana<<" "<<gObj[0].BP<<" "<<gObj[0].UseMagicNumber<<" "<<gObj[0].UseMagicCount<<" "<<sentMana<<" "<<sentAbility<<" "<<running<<"\\n";}}`;
  const cpp = join(directory, "spell.cpp"),
    binary = join(directory, "spell");
  await writeFile(cpp, code);
  const result = spawnSync("g++", ["-std=c++17", "-O0", "-fwrapv", cpp, "-o", binary], {
    encoding: "utf8",
    timeout: 15000,
  });
  if (result.status !== 0) throw Error(result.stderr || String(result.error));
  return binary;
}
