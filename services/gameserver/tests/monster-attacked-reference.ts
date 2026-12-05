import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
export async function buildMonsterAttackedReference(directory: string) {
  const root = "/home/zdev/Documents/GitHub/MU-0.97d-Full/Source/MuServer/gameserver/GameServer/Source/",
    monster = (await readFile(root + "gObjMonster.cpp", "utf8")).replace(/\r/g, ""),
    map = (await readFile(root + "MapClass.cpp", "utf8")).replace(/\r/g, ""),
    user = (await readFile(root + "user.cpp", "utf8")).replace(/\r/g, "");
  const body = (s: string, key: string) => {
      const a = s.indexOf(key),
        b = s.indexOf("\n}", a) + 2;
      if (a < 0 || b < 2) throw Error("Missing attacked source " + key);
      return s.slice(a, b);
    },
    handler = body(monster, "void gObjMonsterStateProc("),
    a = handler.indexOf("case 0 :"),
    b = handler.indexOf("case 1 :", a);
  if (a < 0 || b < a) throw Error("Missing monster case0");
  const binary = join(directory, "attacked"),
    cpp = binary + ".cpp";
  await writeFile(
    cpp,
    `#include <iostream>\n#include <cmath>\n#include <cstdint>\nusing BYTE=uint8_t;\n#define MAX_OBJECT 3\n#define OBJTYPE_MONSTER 2\n#define OBJST_PLAYING 3\n#define TRUE 1\n#define TERRAIN_SIZE 256\n#define TERRAIN_INDEX_REPEAT(x,y) (((x)&255)+(((y)&255)*256))\n#define CHECK_LIMIT(n,max) ((n)>=0&&(n)<(max))\nint seed=1,draws=0;int nextRandom(){draws++;seed=(int)((uint32_t)seed*1664525u+1013904223u);return (uint32_t)seed>>17;}\n#define rand nextRandom\nstruct Act{int Emotion=0,EmotionCount=0,Attack=0;};struct Obj{int m_Attribute=1,Live=1,m_State=3,PathStartEnd=0,m_RecallMon=-1,MapNumber=0,X=100,Y=100,m_AttackType=0,m_AttackRange=1,TargetNumber=-1,Type=1;float Life=100,MaxLife=100;Act m_ActState;};using LPOBJECTSTRUCT=Obj*;Obj gObj[3];struct MapClass{BYTE m_attrbuf[65536]{};BYTE GetAttr(int x,int y){return m_attrbuf[x+y*256];}BYTE CheckWall2(int,int,int,int);}MapC[1];${body(map, "BYTE MapClass::CheckWall2(")}\n${body(user, "int gObjCalDistance(")}\nvoid apply(LPOBJECTSTRUCT lpObj,int aMsgCode,int aIndex){switch(aMsgCode){${handler.slice(a, b)}}}\nint main(){int n;std::cin>>n;while(n--){for(auto&o:gObj)o=Obj{};auto&m=gObj[0];m.Type=2;int mode;std::cin>>m.m_Attribute>>m.m_ActState.Emotion>>m.m_ActState.EmotionCount>>m.TargetNumber>>m.m_ActState.Attack>>m.PathStartEnd>>m.Life>>m.MaxLife>>m.m_AttackRange>>m.m_AttackType>>gObj[1].X>>gObj[1].Y>>gObj[1].Live>>mode>>seed;gObj[2].X=98;gObj[2].Y=101;for(int i=0;i<65536;i++){int x=i%256,y=i/256;MapC[0].m_attrbuf[i]=mode==1&&((x+y)%7==0)?4:mode==2&&((x+y)%5==0)?2:mode==3&&((x+y)%11==0)?1:mode==4&&((x+y)%3==0)?6:0;}draws=0;apply(&m,0,1);std::cout<<m.m_ActState.Emotion<<" "<<m.m_ActState.EmotionCount<<" "<<m.TargetNumber<<" "<<m.m_ActState.Attack<<" "<<draws<<" "<<int(MapC[0].CheckWall2(100,100,gObj[1].X,gObj[1].Y))<<std::endl;}}`,
  );
  const build = spawnSync("g++", ["-std=c++17", "-O0", cpp, "-o", binary], { encoding: "utf8", timeout: 15000 });
  if (build.status !== 0) throw Error(build.stderr || String(build.error));
  return binary;
}
