import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
export async function buildScrollReference(directory: string) {
  const root = "/home/zdev/Documents/GitHub/MU-0.97d-Full/Source/MuServer/gameserver/GameServer/";
  const read = async (path: string) => (await readFile(root + path, "utf8")).replace(/\r/g, "");
  const magic = await read("Source/MagicInf.cpp"),
    user = await read("Source/UserMagic.cpp"),
    use = await read("Source/ProtocolUseItem.cpp"),
    table = await read("Source/MagicDamage.cpp"),
    item = await read("common/zzzitem.cpp"),
    constants = await read("Include/public.h");
  const body = (s: string, key: string) => {
    const a = s.indexOf(key),
      b = s.indexOf("\n}", a);
    if (a < 0 || b < a) throw Error("Missing scroll source " + key);
    return s.slice(a, b + 2);
  };
  const start = use.indexOf("else if( (citem->m_Type >= MAKE_ITEMNUM(15,0))"),
    end = use.indexOf("else if( citem->m_Type == MAKE_ITEMNUM(14,10)", start);
  if (start < 0 || end < start) throw Error("Missing scroll item-use branch");
  const mapping = body(magic, "int GetSkillNumberInex("),
    keys = [...new Set(mapping.match(/\bAT_[A-Z_0-9]+\b/g) ?? [])],
    defines = keys
      .map((key) => {
        const value = new RegExp("\\b" + key + "\\s*=\\s*(\\d+)").exec(constants)?.[1];
        if (!value) throw Error("Missing scroll constant " + key);
        return `#define ${key} ${value}`;
      })
      .join("\n"),
    a = item.indexOf("int ItemLevel = p->Level;"),
    b = item.indexOf("if( p->RequireEnergy )", a);
  if (a < 0 || b < a) throw Error("Missing item requirement source");
  const cpp = `#include <iostream>
#include <cstdint>
using BYTE=uint8_t;using WORD=uint16_t;using BOOL=int;
#define MAX_MAGIC 20
#define MAX_SKILL 256
#define MAX_CLASSTYPE 4
#define MAX_ITEM_INDEX 32
#define FALSE 0
#define TRUE 1
#define MAKE_ITEMNUM(g,i) ((g)*32+(i))
${defines}
struct Messages {const char*Get(int){return "";}}lMsg;void LogAdd(const char*,...){}
struct Table {int energy=0,rule=1;int SkillGet(int){return 1;}int SkillGetRequireEnergy(int){return energy;}int SkillGetRequireClass(int,int,int);BYTE m_RequireClass[256][4]{};};Table MagicDamageC;
${body(table, "int CMagicDamage::SkillGetRequireClass(int Cclass, int ChangeUP,").replace("CMagicDamage::", "Table::")}
${mapping}
struct CMagicInf {BYTE m_Skill=255,m_Level=0;int m_DamageMin=0,m_DamageMax=0;BOOL IsMagic(){return m_Skill!=255;}int Set(BYTE,BYTE,BYTE);};
${body(magic, "int CMagicInf::Set(BYTE aType,")}
struct Attributes{int Level=0,RequireStrength=0,RequireDexterity=0;};
struct CItem {int m_Type=0,m_Level=0;WORD m_RequireStrength=0,m_RequireDexterity=0;int rules[4]{1,0,0,1};bool cleared=false;bool IsClass(int base,int evolved){int rule=rules[base];return rule!=0 && (rule==1 || rule==evolved+1);}void Clear(){cleared=true;}void Convert(Attributes*p){int Attribute2=0;${item.slice(a, b)}}};
struct Obj {int Life=60,Energy=0,Strength=0,Dexterity=0,Class=0,ChangeUP=0,MagicCount=0;CMagicInf Magic[20];CItem pInventory[76];};using LPOBJECTSTRUCT=Obj*;Obj gObj[1];int g_EnergyCheckOff=1;
${body(user, "int gObjMagicAdd(LPOBJECTSTRUCT lpObj, BYTE Type,")}
int learned=-1,number=-1,deleted=-1,refill=0;
void GCReFillSend(int,WORD,int,int){refill=1;}void GCInventoryItemDeleteSend(int,int pos,int){deleted=pos;}void gObjInventoryItemSet(int,int,int){}void GCMagicListOneSend(int,int pos,int skill,int,int){learned=pos;number=skill;}
void useScroll(){int aIndex=0,pos=12;auto*citem=&gObj[0].pInventory[pos];if(false){}${use.slice(start, end)}}
int main(){int n;std::cin>>n;while(n--){gObj[0]=Obj{};auto&o=gObj[0];auto&i=o.pInventory[12];Attributes p;int cls;std::cin>>i.m_Type>>cls>>o.Energy>>o.Strength>>o.Dexterity>>p.Level>>p.RequireStrength>>p.RequireDexterity>>MagicDamageC.energy;for(int&r:i.rules)std::cin>>r;for(int c=0;c<4;c++){int rule;std::cin>>rule;for(int s=0;s<256;s++)MagicDamageC.m_RequireClass[s][c]=rule;}o.Class=cls>>4;o.ChangeUP=cls&1;for(auto&m:o.Magic){int skill;std::cin>>skill;m.m_Skill=skill;}i.Convert(&p);learned=number=deleted=-1;refill=0;useScroll();std::cout<<learned<<" "<<number<<" "<<deleted<<" "<<refill<<" "<<i.m_RequireStrength<<" "<<i.m_RequireDexterity<<"\\n";}}`;
  const path = join(directory, "scroll.cpp"),
    binary = join(directory, "scroll");
  await writeFile(path, cpp);
  const out = spawnSync("g++", ["-std=c++17", "-O0", "-fwrapv", path, "-o", binary], {
    encoding: "utf8",
    timeout: 15000,
  });
  if (out.status !== 0) throw Error(out.stderr || String(out.error));
  return binary;
}
