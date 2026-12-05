import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
export async function buildMonsterStaggerReference(directory: string) {
  const root = "/home/zdev/Documents/GitHub/MU-0.97d-Full/Source/MuServer/gameserver/GameServer/Source/",
    user = (await readFile(root + "user.cpp", "utf8")).replace(/\r/g, ""),
    monster = (await readFile(root + "gObjMonster.cpp", "utf8")).replace(/\r/g, ""),
    header = await readFile(root + "user.h", "utf8");
  const body = (s: string, key: string) => {
    const a = s.indexOf(key),
      b = s.indexOf("\n}", a) + 2;
    if (a < 0 || b < 2) throw Error("Missing stagger source " + key);
    return s.slice(a, b);
  };
  const handler = body(monster, "void gObjMonsterStateProc("),
    a = handler.indexOf("case 4 :"),
    b = handler.indexOf("case 5 :", a);
  if (a < 0 || b < 0) throw Error("Missing state message4");
  const count = Number(/#define MAXMESSAGE\s+(\d+)/.exec(header)?.[1]);
  if (count !== 10) throw Error("Changed MAXMESSAGE");
  const code = `#include <iostream>\n#include <cstdint>\nusing DWORD=uint32_t;\n#define MAXMESSAGE ${count}\n#define OBJTYPE_MONSTER 2\n#define OBJTYPE_NPC 3\nDWORD now=0;DWORD GetTickCount(){return now;}struct Act{int Emotion=0,EmotionCount=0;};struct Obj{int m_Index=0,Type=2;Act m_ActState;};using LPOBJECTSTRUCT=Obj*;struct Message{int MsgCode=-1,SendUser=0,SubCode=0;DWORD MsgTime=0;}gSMMsg[1][MAXMESSAGE];int applied=0;void gObjMonsterStateProc(LPOBJECTSTRUCT lpObj,int code,int){applied++;switch(code){${handler.slice(a, b)}}}void gObjStateProc(LPOBJECTSTRUCT,int,int,int){}\n${body(user, "void gObjAddMsgSendDelay(")}\n${body(user, "void gObjMsgProc(")}\nint main(){Obj m;int count;std::cin>>count;while(count--){int op;std::cin>>op>>now;if(op==0)gObjAddMsgSendDelay(&m,4,0,100,0);else gObjMsgProc(&m);int occupied=0;for(auto&r:gSMMsg[0])occupied+=r.MsgCode>=0;std::cout<<occupied<<" "<<applied<<" "<<m.m_ActState.Emotion<<" "<<m.m_ActState.EmotionCount<<std::endl;}}`;
  const cpp = join(directory, "stagger.cpp"),
    binary = join(directory, "stagger");
  await writeFile(cpp, code);
  const build = spawnSync("g++", ["-std=c++17", "-O0", cpp, "-o", binary], { encoding: "utf8", timeout: 15000 });
  if (build.status !== 0) throw Error(build.stderr || String(build.error));
  return binary;
}
