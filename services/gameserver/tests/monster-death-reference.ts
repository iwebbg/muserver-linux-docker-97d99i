import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
/** Actual queue bodies and case1; unrelated actions and transport are observers. */
export async function buildMonsterDeathReference(directory: string, mode: "messages" | "money" = "messages") {
  const root = "/home/zdev/Documents/GitHub/MU-0.97d-Full/Source/MuServer/gameserver/GameServer/Source/",
    user = (await readFile(root + "user.cpp", "utf8")).replace(/\r/g, ""),
    monster = (await readFile(root + "gObjMonster.cpp", "utf8")).replace(/\r/g, "");
  const body = (source: string, key: string) => {
    const a = source.indexOf(key),
      b = source.indexOf("\n}", a);
    if (a < 0 || b < a) throw Error("Missing death source " + key);
    return source.slice(a, b + 2);
  };
  const handler = body(monster, "void gObjMonsterStateProc("),
    a = handler.indexOf("case 1 :"),
    b = handler.indexOf("case 2 :", a),
    process = body(monster, "void gObjMonsterProcess("),
    end = process.indexOf("\n\tif( (GetTickCount()-lpObj->CurActionTime)");
  if (a < 0 || b < a || end < 0 || !process.slice(0, end).includes("if( lpObj->Live == 0 ) return;"))
    throw Error("Changed corpse dispatch source");
  let code = `#include <iostream>
#include <cstdint>
#include <vector>
using DWORD=uint32_t;
#define MAXMESSAGE 10
#define OBJTYPE_MONSTER 2
#define OBJTYPE_NPC 3
DWORD now=0;DWORD GetTickCount(){return now;}
struct Obj{int m_Index=0,Type=2,Live=0,NextActionTime=0,m_RecallMon=-1;};using LPOBJECTSTRUCT=Obj*;Obj gObj[2];
struct Message{int MsgCode=-1,SendUser=0,SubCode=0;DWORD MsgTime=0;}gSMMsg[1][MAXMESSAGE];std::vector<int>applied;int drops=0;
void gObjMonsterDieGiveItem(LPOBJECTSTRUCT,LPOBJECTSTRUCT){drops++;}void gObjMonsterCallKill(int){}
void gObjMonsterStateProc(LPOBJECTSTRUCT lpObj,int code,int aIndex){applied.push_back(code);switch(code){${handler.slice(a, b)}}}
void gObjStateProc(LPOBJECTSTRUCT,int,int,int){}
${body(user, "void gObjAddMsgSendDelay(")}
${body(user, "void gObjMsgProc(")}
${process.slice(0, end)}
}
int main(){int n;std::cin>>n;while(n--){int op;std::cin>>op>>now;if(op<3){int code=op==0?0:op==1?4:1;gObjAddMsgSendDelay(&gObj[0],code,1,code==1?800:100,0);}else gObjMonsterProcess(&gObj[0]);
std::cout<<drops<<" "<<gObj[0].NextActionTime;for(auto code:applied)std::cout<<" "<<code;std::cout<<"\\n";}}
`;
  if (mode === "money") {
    const calc = (await readFile(root + "UserCalc.cpp", "utf8")).replace(/\r/g, "");
    code = `#include <iostream>
#define MAX_HITDAMAGE 40
struct Hit{int number=-1,HitDamage=1;};struct Obj{int Money=0,MaxLife=1,m_Index=0;Hit sHD[40];};using LPOBJECTSTRUCT=Obj*;Obj gObj[40];int rewards[40];
void gObjMonsterHitDamageUserDel(LPOBJECTSTRUCT){}int gObjMonsterExpSingle(LPOBJECTSTRUCT a,LPOBJECTSTRUCT,int,int){return rewards[a->m_Index];}void GCKillPlayerExpSend(int,int,int,int,int){}
${body(calc, "void gObjMonsterExpDivision(")}
int main(){int n;std::cin>>n;while(n--){Obj m;int count;std::cin>>count;for(int i=0;i<count;i++){std::cin>>rewards[i];gObj[i].m_Index=i;m.sHD[i].number=i;}gObjMonsterExpDivision(&m,&gObj[0],0,0);std::cout<<m.Money<<"\\n";}}
`;
  }
  const cpp = join(directory, "death-message.cpp"),
    binary = join(directory, "death-message");
  await writeFile(cpp, code);
  const run = spawnSync("g++", ["-std=c++17", "-O0", "-fwrapv", cpp, "-o", binary], {
    encoding: "utf8",
    timeout: 15000,
  });
  if (run.status !== 0) throw Error(run.stderr || String(run.error));
  return binary;
}
