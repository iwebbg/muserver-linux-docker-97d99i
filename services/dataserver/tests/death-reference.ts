import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
/** Compile the complete read-only UserPk function, with transport/event/log
 * dependencies stubbed. Item presence/drop refusal and15-bit draws are inputs. */
export async function buildDeathReference(directory: string) {
  const root = "/home/zdev/Documents/GitHub/MU-0.97d-Full/Source/MuServer/gameserver/GameServer/Source/",
    pk = (await readFile(root + "UserPk.cpp", "utf8")).replace(/\r/g, ""),
    main = (await readFile(root + "Gamemain.cpp", "utf8")).replace(/\r/g, "");
  const start = pk.indexOf("void gObjUserDie(LPOBJECTSTRUCT lpObj, LPOBJECTSTRUCT lpTargetObj)"),
    end = pk.indexOf("\n}", start) + 2;
  const curveStart = main.indexOf("gLevelExperience[0] = 0;"),
    curveEnd = main.indexOf("\n\tchar MapAttrName", curveStart);
  if (start < 0 || end < 2 || curveStart < 0 || curveEnd < 0) throw Error("Missing death source body");
  const code = `#include <iostream>
#include <vector>
#include <string>
#include <cstdint>
using BYTE=uint8_t;using DWORD=uint32_t;using BOOL=int;
#define TRUE 1
#define FALSE 0
#define OBJTYPE_CHARACTER 1
#define OBJTYPE_MONSTER 2
#define PK_LEVEL_DEFAULT 3
#define MAX_INVENTORY 76
#define MAX_EQUIPMENT 12
//401 extends the source curve only for the existing Linux level400 cap.
#define MAX_LEVEL 401
#define MAP_INDEX_BLOODCASTLE1 11
#define BLOODCASTLE_STATE_PLAYING 1
#define BC_USER_DEAD 1
DWORD gLevelExperience[MAX_LEVEL];
extern std::string cells;struct StoredItem{int slot=0;int IsItem(){return cells[slot]!='0';}};
struct Obj{StoredItem pInventory[76];Obj(){for(int i=0;i<76;i++)pInventory[i].slot=i;}int Type=1,MapNumber=0,Class=0,m_Index=0,X=182,Y=128;short Level=1;int8_t m_PK_Level=3;int Experience=0,Money=0,WarehouseMoney=0;char AccountID[11]{},Name[11]{};};using LPOBJECTSTRUCT=Obj*;
struct Item{int Ipos=0;BYTE px=0,py=0;};using PMSG_ITEMTHROW=Item;using LPPMSG_ITEMTHROW=Item*;
int gPkItemDrop=0,gLanguage=0,touch=1,capacity=1,drawAt=0,draws[100];std::string cells;std::vector<int> attempts;int chosen=-1;
int refRandom(){if(drawAt>=100)throw 1;return draws[drawAt++];}
#define rand refRandom
BOOL gObjTargetGuildWarCheck(Obj*,Obj*){return FALSE;}BOOL gObjCanItemTouch(Obj*,int){return touch;}
int CGItemDropRequest(Item*p,int,int){int s=p->Ipos;attempts.push_back(s);if(capacity&&cells[s]=='2'){chosen=s;cells[s]='0';return 1;}return 0;}
struct Attr{const char*m_Name="";};using LPMONSTER_ATTRIBUTE=Attr*;struct Attrs{Attr*GetAttr(int){return nullptr;}}gMAttr;
struct Castle{void SetUserState(int,int){}int GetCurrentState(int){return 0;}void SearchUserDropQuestItem(int){}void SearchUserDeleteQuestItem(int){}}g_BloodCastle;
struct Msg{const char*Get(int){return "";}}lMsg;
template<class...T>void LogAddTD(const char*,T...){}void GDSetWarehouseMoney(int){}
${pk.slice(start, end)}
int main(){int n=0;${main.slice(curveStart, curveEnd)}std::cin>>n;while(n--){Obj a,k;k.Type=2;k.m_PK_Level=0;int level,pk;uint32_t exp;std::cin>>level>>pk>>exp>>a.Money>>a.WarehouseMoney>>touch>>capacity>>cells;a.Level=level;a.m_PK_Level=static_cast<int8_t>(pk);a.Experience=static_cast<int32_t>(exp);for(int&i:draws)std::cin>>i;attempts.clear();chosen=-1;drawAt=0;gObjUserDie(&a,&k);std::cout<<static_cast<uint32_t>(a.Experience)<<" "<<a.Money<<" "<<a.WarehouseMoney<<" "<<drawAt<<" "<<chosen<<" "<<attempts.size();for(int s:attempts)std::cout<<" "<<s;std::cout<<std::endl;}}
`;
  const cpp = join(directory, "death.cpp"),
    binary = join(directory, "death");
  await writeFile(cpp, code);
  const result = spawnSync("g++", ["-std=c++17", "-O0", "-fwrapv", cpp, "-o", binary], {
    encoding: "utf8",
    timeout: 15000,
  });
  if (result.status !== 0) throw Error(result.stderr || String(result.error));
  return binary;
}
