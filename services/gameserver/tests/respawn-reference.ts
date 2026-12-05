import { readFile, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
/** Compile actual source GetPosition/GetBoxPosition and gObjMonsterRegen.
 * Viewport hooks are counted, hit reset is inert; the functions' placement,
 * random order, special43 branch and failure state are unchanged. */
export async function buildRespawnReference(directory: string) {
  const root = "/home/zdev/Documents/GitHub/MU-0.97d-Full/Source/MuServer/gameserver/GameServer/Source/";
  const population = (await readFile(root + "MonsterSetBase.cpp", "utf8")).replace(/\r/g, ""),
    monsters = (await readFile(root + "gObjMonster.cpp", "utf8")).replace(/\r/g, "");
  const body = (s: string, signature: string) => {
    const begin = s.indexOf(signature),
      end = s.indexOf("\n}", begin) + 2;
    if (begin < 0 || end < 2) throw Error("Missing respawn source function");
    return s.slice(begin, end);
  };
  const functions =
    body(population, "BOOL CMonsterSetBase::GetBoxPosition(") +
    "\n" +
    body(population, "BOOL CMonsterSetBase::GetPosition(") +
    "\n" +
    body(monsters, "BOOL gObjMonsterRegen(");
  const cpp = join(directory, "respawn.cpp"),
    binary = join(directory, "respawn");
  await writeFile(
    cpp,
    `#include <iostream>\n#include <cstdint>\n#include <vector>\nusing BYTE=uint8_t;using DWORD=uint32_t;using BOOL=int;\n#define TRUE 1\n#define FALSE 0\n#define MAX_MONSTER 4200\n#define OBJST_DYING 3\n#define __try try\n#define __except(...) catch(...)\nint draws=0,mode=0,seed=1;int nextRandom(){draws++;seed=(int)((uint32_t)seed*1664525u+1013904223u);return ((uint32_t)seed>>17);}\n#define rand nextRandom\nvoid LogAdd(const char*,...){}\nstruct Map{int GetAttr(int x,int y){if(x<0||x>255||y<0||y>255)return 4;if(mode==1)return 4;if(mode==2)return (x+y)%3==0?1:0;return 0;}}MapC[17];\nstruct Spawn{int m_ArrangeType=0,m_W=0,m_H=0,m_X=0,m_Y=0;};struct CMonsterSetBase{Spawn m_Mp[4200];BOOL GetPosition(int,short,short&,short&);BOOL GetBoxPosition(int,int,int,int,int,short&,short&); }gMSetBase;\nstruct Act{int Attack=1,EmotionCount=1,Escape=1,Move=1,Rest=1,Emotion=1;};struct Obj{int Class=0,m_Index=0,m_PosNum=0,Live=0,m_State=0,DieRegen=1,TargetNumber=1,NextActionTime=0;DWORD RegenTime=0;short MapNumber=0,X=101,Y=100,TX=0,TY=0,MTX=0,MTY=0;BYTE StartX=0,StartY=0;Act m_ActState;};using LPOBJECTSTRUCT=Obj*;int removed=0;void gObjViewportListProtocolDestroy(LPOBJECTSTRUCT){removed++;}void gObjViewportClose(LPOBJECTSTRUCT){}void gObjMonsterHitDamageInit(LPOBJECTSTRUCT){}DWORD GetTickCount(){return 1000;}\n${functions}\nint main(){int count;std::cin>>count;while(count--){Obj m;Spawn&s=gMSetBase.m_Mp[0];std::cin>>m.Class>>s.m_ArrangeType>>s.m_X>>s.m_Y>>s.m_W>>s.m_H>>mode>>seed;draws=0;removed=0;bool ok=gObjMonsterRegen(&m);std::cout<<ok<<" "<<m.MapNumber<<" "<<m.X<<" "<<m.Y<<" "<<draws<<" "<<m.NextActionTime<<" "<<removed<<"\\n";}}`,
  );
  const build = spawnSync("g++", ["-std=c++17", "-O0", cpp, "-o", binary], { encoding: "utf8", timeout: 15000 });
  if (build.status !== 0) throw Error(build.stderr || String(build.error));
  return binary;
}
