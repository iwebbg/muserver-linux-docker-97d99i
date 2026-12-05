import { readFile, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
const root = "/home/zdev/Documents/GitHub/MU-0.97d-Full/Source/MuServer/gameserver/GameServer";
/** Compile actual read-only CItem conversion/special/defense and UserCalc bodies.
 * Value/rewards/effects are inert dependencies for the ordinary-equipment scope. */
export async function buildCombatReference(directory: string, mode: "profile" | "wear" | "armor" | "item" = "profile") {
  const itemSource = (await readFile(root + "/common/zzzitem.cpp", "utf8")).replace(/\r/g, ""),
    header = await readFile(root + "/common/zzzitem.h", "utf8"),
    userSource = (await readFile(root + "/Source/UserCalc.cpp", "utf8")).replace(/\r/g, "");
  const extract = (source: string, signature: string) => {
    const start = source.indexOf(signature);
    if (start < 0) throw Error("Missing reference " + signature);
    const end = source.indexOf("\n}", start);
    if (end < 0) throw Error("Missing function boundary");
    return source.slice(start, end + 2);
  };
  const convert = extract(itemSource, "void CItem::Convert("),
    special = extract(itemSource, "void CItem::PlusSpecial("),
    defense = extract(itemSource, "int CItem::ItemDefense()"),
    durability = extract(itemSource, "int ItemGetDurability("),
    calculate = extract(userSource, "void gObjCalCharacter(int aIndex)\n{");
  const wearMethods = [
    "int CItem::NormalWeaponDurabilityDown(",
    "int CItem::BowWeaponDurabilityDown(",
    "int CItem::StaffWeaponDurabilityDown(",
    "int CItem::ArmorDurabilityDown(",
    "BOOL CItem::CheckDurabilityState()",
  ]
    .map((signature) => extract(itemSource, signature))
    .join("\n");
  const source = convert + special + defense + durability + calculate + (mode !== "profile" ? wearMethods : "");
  const constants = [...new Set(source.match(/\bAT_[A-Z_0-9]+\b/g) ?? [])];
  const objectFields = [
    ...new Set(["Level", ...[...calculate.matchAll(/lpObj->([A-Za-z0-9_]+)/g)].map((m) => m[1]!)]),
  ].filter((name) => name !== "pInventory" && name !== "m_Resistance");
  const attributeFields = [
    ...new Set(["Durability", ...[...convert.matchAll(/p->([A-Za-z0-9_]+)/g)].map((m) => m[1]!)]),
  ].filter((name) => name !== "RequireClass" && name !== "Resistance");
  const fields = /\bDWORD\s+m_Number;[\s\S]*?\bBYTE\s+m_QuestItem;/.exec(header)?.[0];
  if (!fields) throw Error("Missing source CItem fields");
  let code = `#include <algorithm>\n#include <cstring>\n#include <iostream>\n#include <cstdint>\nusing BYTE=uint8_t;using WORD=uint16_t;using DWORD=uint32_t;using BOOL=int;\n#define FALSE 0\n#define TRUE 1\n#define MAX_ITEM_INDEX 32\n#define MAX_ITEM 512\n#define MAX_CLASSTYPE 4\n#define MAX_RESISTANCE 4\n#define MAX_ITEM_SPECIAL 8\n#define MAKE_ITEMNUM(g,i) ((g)*32+(i))\n#define LOGC_RED 0\n#define CLASS_WIZARD 0\n#define CLASS_KNIGHT 1\n#define CLASS_ELF 2\n#define CLASS_MAGUMSA 3\n#define ITEM_SWORD 0\n#define ITEM_AXE 32\n#define ITEM_MACE 64\n#define ITEM_SPEAR 96\n#define ITEM_BOW 128\n#define ITEM_STAFF 160\n#define ITEM_SHIELD 192\n#define ITEM_HELM 224\n#define ITEM_WING 384\n#define ITEM_HELPER 416\n#define RESISTANCE_POISON 0\n#define RESISTANCE_COLD 1\n#define RESISTANCE_THUNDER 2\n#define RESISTANCE_FIRE 3\n${["WEAPON_RIGHT", "WEAPON_LEFT", "HELM", "ARMOR", "PANTS", "GLOVES", "BOOTS", "WING", "HELPER", "AMULET", "RING_RIGHT", "RING_LEFT"].map((name, i) => `#define EQUIPMENT_${name} ${i}`).join("\n")}\n${constants.map((name, i) => `#define ${name} ${i + 1}`).join("\n")}\nstruct ITEM_ATTRIBUTE {${attributeFields.map((f) => `int ${f}=0;`).join("")}BYTE RequireClass[4]{};int Resistance[4]{};};ITEM_ATTRIBUTE ItemAttribute[512];\nint ItemGetDurability(int,int,int);void LogAddC(int,...){}void LogAdd(const char*,...){}\nclass CItem{public:${fields}\nvoid Convert(int,BYTE,BYTE,BYTE,BYTE,BYTE=1);int NormalWeaponDurabilityDown(int,int);int BowWeaponDurabilityDown(int,int);int StaffWeaponDurabilityDown(int,int);int ArmorDurabilityDown(int,int);BOOL CheckDurabilityState();void PlusSpecial(int*,int);int ItemDefense();BOOL IsItem(){return m_Type>=0;}void Value(){${mode === "item" ? "if(m_Type==469)m_Durability=m_BaseDurability;" : ""}};};\nstruct OBJECTSTRUCT {CItem pInventory[12]{};int m_Resistance[4]{};${objectFields.map((f) => `int ${f}=0;`).join("")}};using LPOBJECTSTRUCT=OBJECTSTRUCT*;OBJECTSTRUCT gObj[1];\nfloat gDecTimePerAttackSpeed=5.33f;DWORD gAttackSpeedTimeLimit=800;int gMinimumAttackSpeedTime=200;void GCReFillSend(int,...){}void gObjExtItemApply(LPOBJECTSTRUCT){}void gObjNextExpCal(LPOBJECTSTRUCT){}int Max3(int a,int b,int c){return std::max(a,std::max(b,c));}\n${source}\nint main(){int n,id;std::cin>>n;while(n--){std::cin>>id;auto &p=ItemAttribute[id];${attributeFields.map((f) => `std::cin>>p.${f};`).join("")}for(auto&i:p.RequireClass){int value;std::cin>>value;i=value;}for(int&i:p.Resistance)std::cin>>i;}int count;std::cin>>count;while(count--){gObj[0]=OBJECTSTRUCT{};auto&o=gObj[0];std::cin>>o.Class>>o.Level>>o.Strength>>o.Dexterity>>o.Energy>>gAttackSpeedTimeLimit>>gMinimumAttackSpeedTime>>gDecTimePerAttackSpeed;for(auto&i:o.pInventory){i.m_Type=-1;int type,level,wear,luck,additional;std::cin>>type>>level>>wear>>luck>>additional;if(type>=0){i.m_Level=level;i.m_Durability=wear;i.Convert(type,0,luck,additional,0,1);}}gObjCalCharacter(0);std::cout<<o.m_AttackDamageMinRight<<" "<<o.m_AttackDamageMaxRight<<" "<<o.m_AttackDamageMinLeft<<" "<<o.m_AttackDamageMaxLeft<<" "<<o.m_MagicDamageMin<<" "<<o.m_MagicDamageMax<<" "<<o.m_Defense<<" "<<o.m_SuccessfulBlocking<<" "<<o.m_AttackSpeed<<" "<<o.m_MagicSpeed<<" "<<o.m_CriticalDamage<<" "<<o.m_AttackRating<<" "<<o.m_DetectSpeedHackTime<<" "<<o.HaveWeaponInHand<<"\\n";}}`;
  if (mode === "wear" || mode === "armor")
    code =
      code.slice(0, code.indexOf("int main()")) +
      `int main(){int n,id;std::cin>>n;while(n--){std::cin>>id;auto &p=ItemAttribute[id];${attributeFields.map((f) => `std::cin>>p.${f};`).join("")}for(auto&i:p.RequireClass){int value;std::cin>>value;i=value;}for(int&i:p.Resistance)std::cin>>i;}int count;std::cin>>count;while(count--){int type,level,wear,counter,defense,additional;std::cin>>type>>level>>wear>>counter>>defense>>additional;CItem i{};i.m_Level=level;i.m_Durability=wear;i.Convert(type,0,0,additional,0,1);i.m_DurabilitySmall=counter;int ret=${mode === "armor" ? "i.ArmorDurabilityDown(defense,0)" : "type>=160?i.StaffWeaponDurabilityDown(defense,0):type>=128?i.BowWeaponDurabilityDown(defense,0):i.NormalWeaponDurabilityDown(defense,0)"};std::cout<<(int)i.m_DurabilitySmall<<" "<<(ret!=0)<<" "<<(int)i.m_Durability<<"\\n";}}`;
  if (mode === "item") {
    // Use the actual serial sender, not a reimplementation of its dur0 branch.
    const dsSource = (await readFile(root + "/Source/DSProtocol.cpp", "utf8")).replace(/\r/g, ""),
      sender = extract(dsSource, "void ItemSerialCreateSend(");
    code =
      code.slice(0, code.indexOf("int main()")) +
      `
#define PMHC_BYTE 0xC1
struct SDHP_ITEMCREATE {struct {BYTE c,headcode,size;}h;BYTE MapNumber,x,y,Level,Dur,Op1,Op2,Op3,NewOption;int Type,aIndex,lootindex;};
SDHP_ITEMCREATE sent;struct DB{void Send(char*p,int){sent=*(SDHP_ITEMCREATE*)p;}}cDBSMng;
${sender}
int main(){int n,id;std::cin>>n;while(n--){std::cin>>id;auto &p=ItemAttribute[id];${attributeFields.map((f) => `std::cin>>p.${f};`).join("")}for(auto&i:p.RequireClass){int value;std::cin>>value;i=value;}for(int&i:p.Resistance)std::cin>>i;}
std::cin>>n;while(n--){int type,level,dur,skill,luck,option,excellent;std::cin>>type>>level>>dur>>skill>>luck>>option>>excellent;
if(ItemAttribute[type].Serial){ItemSerialCreateSend(0,0,0,0,type,level,dur,skill,luck,option,0,excellent);dur=sent.Dur;}
CItem i{};i.m_Level=level;i.m_Durability=dur;i.Convert(type,skill,luck,option,excellent,1);
std::cout<<(int)i.m_Level<<" "<<(int)i.m_Durability<<" "<<(int)i.m_Option1<<" "<<(int)i.m_Option2<<" "<<(int)i.m_Option3<<" "<<(int)i.m_NewOption<<"\\n";}}
`;
  }
  const cpp = join(directory, "reference.cpp"),
    binary = join(directory, "reference");
  await writeFile(cpp, code);
  const result = spawnSync("g++", ["-std=c++17", "-O0", cpp, "-o", binary], { encoding: "utf8", timeout: 15000 });
  if (result.status !== 0) throw Error(result.stderr || String(result.error));
  return { binary, attributeFields };
}
