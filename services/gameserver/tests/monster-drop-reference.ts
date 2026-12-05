import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
export async function buildMonsterDropReference(directory: string) {
  const root = "/home/zdev/Documents/GitHub/MU-0.97d-Full/Source/MuServer/gameserver/GameServer/",
    item = (await readFile(root + "common/zzzitem.cpp", "utf8")).replace(/\r/g, ""),
    pool = (await readFile(root + "Source/MonsterItemMng.cpp", "utf8")).replace(/\r/g, ""),
    inventory = (await readFile(root + "Source/UserInventory.cpp", "utf8")).replace(/\r/g, ""),
    monster = (await readFile(root + "Source/gObjMonster.cpp", "utf8")).replace(/\r/g, "");
  const body = (s: string, key: string) => {
    const a = s.indexOf(key),
      b = s.indexOf("\n}", a);
    if (a < 0 || b < 0) throw Error("Missing drop reference " + key);
    return s.slice(a, b + 2);
  };
  const code = `#include <iostream>
#include <vector>
#include <cstdint>
#include <cstring>
using BYTE=uint8_t;using DWORD=uint32_t;using BOOL=int;
#define TRUE 1
#define FALSE 0
#define MAX_ITEM_INDEX 32
#define MAX_ITEM_TYPE 16
#define MAX_ITEM 512
#define MAX_LEVEL_MONSTER 150
#define MAX_MONSTER_LEVEL_ITEM_COUNT 1000
#define MAX_CLASSTYPE 4
#define MAX_WAREHOUSEITEMS 120
#define MAX_INVENTORY 76
#define MAKE_ITEMNUM(g,i) ((g)*32+(i))
uint32_t state=0;uint64_t draws=0;int nextRandom(){draws++;state=state*214013u+2531011u;return (state>>16)&32767;}
#define rand nextRandom
struct Attr{int Level=255,MondownFlag=0,Durability=0,Serial=0,Width=0,Height=0;BYTE RequireClass[4]{};};Attr ItemAttribute[512];
int gDevilSquareEvent=0,gEyesOfDevilSquareDropRate=3,gKeyOfDevilSquareDropRate=3;
template<class...T>void LogAdd(const char*,T...){}
${body(item, "int ItemGetDurability(")}
${body(item, "BOOL zzzItemLevel(")}
${body(item, "int GetLevelItem(")}
${body(item, "int ItemGetNumberMake(")}
// CItem conversion is inert except for pool-observed fields. Base durability
// uses the actual function above; Value's sole durability assignment is14/21.
struct CItem{int m_Type=-1,m_Level=0,m_Option1=0,m_Option2=0,m_Option3=0;float m_Durability=0,m_BaseDurability=0;BYTE m_RequireClass[4]{};bool m_serial=false;
 void Convert(int t,BYTE,BYTE,BYTE,BYTE a=0,BYTE=1){m_Type=t;if(t<0)return;auto&p=ItemAttribute[t];m_serial=p.Serial;std::memcpy(m_RequireClass,p.RequireClass,4);m_BaseDurability=ItemGetDurability(t,0,0)?ItemGetDurability(t,m_Level,a&127):0;if(t==469)m_Durability=m_BaseDurability;}
 BOOL IsItem(){return m_Type>=0;}};
struct Obj{int Class=0,m_RecallMon=-1,m_ItemRate=1,m_MoneyRate=1,Level=1,X=100,Y=100,MapNumber=0,Money=0,MonsterDieGetMoney=0,m_Index=0,WarehouseCount=0,m_nEventMoney=0;CItem pWarehouse[120];BYTE pWarehouseMap[120]{};};using LPOBJECTSTRUCT=Obj*;Obj gObj[1];
class CMonsterItemMng{public:CItem m_MonsterInvenItems[150][1000];int m_iMonsterInvenItemCount[150]{};char MonsterName[100]{};BYTE InsertItem(int,int,int,int,int,int,int);CItem*GetItem(int);void gObjGiveItemSearch(int,int);};CMonsterItemMng g_MonsterItemMng;
${body(pool, "BYTE CMonsterItemMng::InsertItem(")}
${body(pool, "CItem * CMonsterItemMng::GetItem(")}
${body(pool, "void CMonsterItemMng::gObjGiveItemSearch(")}
${body(inventory, "BYTE gObjWarehouseInsertItem(")}
${body(inventory, "void gObjGiveItemWarehouseSearch(")}
struct Drop{int id,level,dur,skill,luck,option,excellent,serial;};std::vector<Drop> dropped;struct Zen{int x,y,money;};std::vector<Zen> zen;
void ItemSerialCreateSend(int,int,int,int,int t,int l,int d,int s,int k,int o,int=-1,int e=0){dropped.push_back({t,l,d,s,k,o,e,1});}
struct Map{int MonsterItemDrop(int t,int l,float d,int,int,BYTE s,BYTE k,BYTE o,BYTE e,int,DWORD=0){dropped.push_back({t,l,(int)d,s,k,o,e,0});return 0;}void MoneyItemDrop(int m,int x,int y){zen.push_back({x,y,m});}}MapC[17];
BOOL gEventMonsterItemDrop(Obj*,Obj*){return FALSE;}struct Quest{BOOL MonsterItemDrop(Obj*){return FALSE;}}g_QuestInfo;BOOL AttackEvent55BagOpen(Obj*){return FALSE;}int gObjMonsterTopHitDamageUser(Obj*){return 0;}BOOL IsCanNotItemDtopInDevilSquare(int){return TRUE;}void LoveHeartCreateSend(){}
int gItemDropPer=0,gEvent1ItemDropTodayPercent=0,gEvent1ItemDropTodayCount=0,gEvent1ItemDropTodayMax=0;
${body(monster, "BYTE NewOptionRand(")}
${body(monster, "void gObjMonsterDieGiveItem(LPOBJECTSTRUCT lpObj, LPOBJECTSTRUCT lpTargetObj)\n{")}
void readItem(CItem&i){std::cin>>i.m_Type>>i.m_Level>>i.m_Durability;if(i.m_Type>=0){auto&p=ItemAttribute[i.m_Type];std::memcpy(i.m_RequireClass,p.RequireClass,4);i.m_serial=p.Serial;}}
int main(){int n,id;std::cin>>n;while(n--){std::cin>>id;auto&p=ItemAttribute[id];std::cin>>p.Level>>p.MondownFlag>>p.Durability>>p.Serial;p.Width=p.Height=1;for(auto&c:p.RequireClass){int x;std::cin>>x;c=x;}}
std::cin>>n;while(n--){int mode,level,maxlevel,enabled,eye,key,filled,money,itemrate,moneyrate,percent,bonus,x,y,ncommon,nwarehouse;uint32_t seed;
std::cin>>mode>>level>>maxlevel>>enabled>>eye>>key>>seed>>filled>>money>>itemrate>>moneyrate>>percent>>bonus>>x>>y>>ncommon>>nwarehouse;
Obj o,k;o.Level=level;o.Money=money;o.m_ItemRate=itemrate;o.m_MoneyRate=moneyrate;o.X=x;o.Y=y;k.MonsterDieGetMoney=bonus;std::memset(g_MonsterItemMng.m_iMonsterInvenItemCount,0,sizeof(g_MonsterItemMng.m_iMonsterInvenItemCount));
if(level>=0&&level<150){g_MonsterItemMng.m_iMonsterInvenItemCount[level]=filled;for(int i=0;i<filled;i++){auto&v=g_MonsterItemMng.m_MonsterInvenItems[level][i];v=CItem{};v.m_Type=1;v.m_Durability=18;}}
for(int i=0;i<ncommon;i++){CItem value;readItem(value);if(level>=0&&level<150)g_MonsterItemMng.m_MonsterInvenItems[level][i]=value;}
if(level>=0&&level<150&&ncommon)g_MonsterItemMng.m_iMonsterInvenItemCount[level]=ncommon;
o.WarehouseCount=nwarehouse;for(int i=0;i<nwarehouse;i++)readItem(o.pWarehouse[i]);
if(!std::cin){std::cerr<<"bad input mode="<<mode<<" level="<<level<<std::endl;return 2;}
state=seed;draws=0;gDevilSquareEvent=enabled;gEyesOfDevilSquareDropRate=eye;gKeyOfDevilSquareDropRate=key;gItemDropPer=percent;dropped.clear();zen.clear();
if(mode==1){g_MonsterItemMng.gObjGiveItemSearch(level,maxlevel);int count=level>=0&&level<150?g_MonsterItemMng.m_iMonsterInvenItemCount[level]:0;std::cout<<draws<<" "<<count;for(int i=0;i<count;i++){auto&v=g_MonsterItemMng.m_MonsterInvenItems[level][i];std::cout<<" "<<v.m_Type<<" "<<v.m_Level<<" "<<(int)v.m_Durability;}}
else if(mode==2){gObjGiveItemWarehouseSearch(&o,maxlevel);std::cout<<draws<<" "<<o.WarehouseCount;for(int i=0;i<o.WarehouseCount;i++){auto&v=o.pWarehouse[i];std::cout<<" "<<v.m_Type<<" "<<v.m_Level<<" "<<(int)v.m_Durability;}}
else{gObjMonsterDieGiveItem(&o,&k);std::cout<<draws<<" "<<dropped.size();for(auto&d:dropped)std::cout<<" "<<d.id<<" "<<d.level<<" "<<d.dur<<" "<<d.skill<<" "<<d.luck<<" "<<d.option<<" "<<d.excellent<<" "<<d.serial;std::cout<<" "<<zen.size();for(auto&z:zen)std::cout<<" "<<z.x<<" "<<z.y<<" "<<z.money;}
std::cout<<std::endl;}}
`;
  const cpp = join(directory, "monster-drop.cpp"),
    binary = join(directory, "monster-drop");
  await writeFile(cpp, code);
  const build = spawnSync(
    "g++",
    ["-std=c++17", "-O0", "-fwrapv", "-fsanitize=undefined", "-fno-sanitize-recover=all", cpp, "-o", binary],
    {
      encoding: "utf8",
      timeout: 15000,
    },
  );
  if (build.status !== 0) throw Error(build.stderr || String(build.error));
  return binary;
}
