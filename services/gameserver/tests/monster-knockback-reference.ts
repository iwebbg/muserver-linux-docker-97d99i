import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
export async function buildKnockbackReference(directory: string, mode: "spring" | "queue") {
  const root = "/home/zdev/Documents/GitHub/MU-0.97d-Full/Source/MuServer/gameserver/GameServer/Source/",
    user = (await readFile(root + "user.cpp", "utf8")).replace(/\r/g, ""),
    attack = (await readFile(root + "UserAttack.cpp", "utf8")).replace(/\r/g, "");
  const body = (s: string, key: string) => {
    const a = s.indexOf(key),
      b = s.indexOf("\n}", a);
    if (a < 0 || b < a) throw Error("Missing knockback source " + key);
    return s.slice(a, b + 2);
  };
  let code: string;
  if (mode === "spring") {
    const road = user.match(/short RoadPathTable\[16\] = \{[^}]+\};/)?.[0];
    if (!road) throw Error("Missing RoadPathTable");
    code = `#include <iostream>
#include <cstdint>
using BYTE=uint8_t;using BOOL=int;
#define FALSE 0
#define TRUE 1
#define MAX_MAP 17
#define CHECK_LIMIT(v,m) ((v)>=0 && (v)<(m))
#define OBJTYPE_CHARACTER 1
#define PMHC_BYTE 0xc1
${road}
int raw=0,draws=0,attr=0,moves=0;int nextRandom(){draws++;return raw;}
#define rand nextRandom
void LogAdd(const char*,...){}
struct Header{BYTE c=0,headcode=0,size=0;};struct PMSG_POSISTION_SET{Header h;BYTE X=0,Y=0;};
struct Obj{int m_Index=0,MapNumber=0,Type=2,m_LastTeleportTime=0,Dir=7,X=100,Y=100,m_Rest=42,m_OldX=100,m_OldY=100,PathCount=3,PathTime=123;};using LPOBJECTSTRUCT=Obj*;Obj gObj[2];
struct Map{int GetAttr(int x,int y){return x<0 || y<0 || x>255 || y>255?4:attr;}void ClearStandAttr(int,int){}void SetStandAttr(int,int){}}MapC[17];
BOOL RecvPositionSetProc(PMSG_POSISTION_SET*p,int n){gObj[n].X=p->X;gObj[n].Y=p->Y;moves++;return TRUE;}
${body(attack, "BOOL gObjBackSpring(")}
int main(){int n;std::cin>>n;while(n--){gObj[0]=Obj{};gObj[1]=Obj{};std::cin>>gObj[0].X>>gObj[0].Y>>gObj[1].Dir>>raw>>attr;draws=moves=0;auto ok=gObjBackSpring(&gObj[0],&gObj[1]);auto&o=gObj[0];std::cout<<ok<<" "<<o.X<<" "<<o.Y<<" "<<o.Dir<<" "<<o.m_Rest<<" "<<o.PathCount<<" "<<o.PathTime<<" "<<draws<<" "<<moves<<"\\n";}}`;
  } else {
    code = `#include <iostream>
#include <cstdint>
#include <vector>
using DWORD=uint32_t;
#define MAXMESSAGE 10
#define OBJTYPE_MONSTER 2
#define OBJTYPE_NPC 3
DWORD now=0;DWORD GetTickCount(){return now;}
struct Obj{int m_Index=0,Type=2;};using LPOBJECTSTRUCT=Obj*;Obj gObj[2];
struct Msg{int MsgCode=-1,SendUser=0,SubCode=0;DWORD MsgTime=0;}gSMMsg[1][10];std::vector<int>applied;
void gObjMonsterStateProc(LPOBJECTSTRUCT,int code,int){applied.push_back(code);}void gObjStateProc(LPOBJECTSTRUCT,int,int,int){}
${body(user, "void gObjAddMsgSendDelay(")}
${body(user, "void gObjMsgProc(")}
int main(){int n;std::cin>>n;while(n--){int op;std::cin>>op>>now;applied.clear();if(op<4){int codes[]={0,4,1,2},delays[]={100,100,800,150};gObjAddMsgSendDelay(&gObj[0],codes[op],1,delays[op],0);}else gObjMsgProc(&gObj[0]);std::cout<<applied.size();for(int code:applied)std::cout<<" "<<code;std::cout<<"\\n";}}`;
  }
  const cpp = join(directory, mode + ".cpp"),
    binary = join(directory, mode);
  await writeFile(cpp, code);
  const result = spawnSync("g++", ["-std=c++17", "-O0", cpp, "-o", binary], { encoding: "utf8", timeout: 15000 });
  if (result.status !== 0) throw Error(result.stderr || String(result.error));
  return binary;
}
