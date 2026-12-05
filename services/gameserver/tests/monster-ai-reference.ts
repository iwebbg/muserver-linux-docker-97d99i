import { readFile, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
const root = "/home/zdev/Documents/GitHub/MU-0.97d-Full/Source/MuServer/gameserver/GameServer/Source/";
export async function buildMonsterAiReference(directory: string) {
  const read = async (name: string) => (await readFile(root + name, "utf8")).replace(/\r/g, "");
  const [monster, user, map, viewport, math] = await Promise.all([
    read("gObjMonster.cpp"),
    read("user.cpp"),
    read("MapClass.cpp"),
    read("UserViewport.cpp"),
    read("zzzmathlib.cpp"),
  ]);
  const body = (s: string, signature: string) => {
    const a = s.indexOf(signature),
      b = s.indexOf("\n}", a) + 2;
    if (a < 0 || b < 2) throw Error("Missing AI reference " + signature);
    return s.slice(a, b);
  };
  const functions = [
    body(user, "BYTE GetPathPacketDirPos("),
    body(user, "int gObjCalDistance("),
    body(monster, "int gObjMonsterSearchEnemy("),
    body(monster, "BOOL gObjMonsterMoveCheck("),
    body(monster, "int gObjMonsterGetTargetPos("),
    body(monster, "void gObjMonsterMoveAction("),
    body(monster, "void gObjMonsterBaseAct(LPOBJECTSTRUCT lpObj)\n{"),
  ]
    .join("\n")
    .replace(/__try/g, "try")
    .replace(/__except\([^\n]*\)/g, "catch(...)");
  const angles = body(math, "void AngleMatrix (") + "\n" + body(math, "void VectorRotate (");
  const view =
    body(viewport, "void InitFrustrum()") +
    "\n" +
    body(viewport, "void CreateFrustrum(") +
    "\n" +
    body(viewport, "BOOL gObjCheckViewport(");
  const wall = body(map, "int MapClass::CheckWall(");
  const cpp = join(directory, "ai.cpp"),
    binary = join(directory, "ai");
  await writeFile(
    cpp,
    `#include <iostream>\n#include <cmath>\n#include <cstdint>\nusing BYTE=uint8_t;using BOOL=int;using vec3_t=float[3];\n#define TRUE 1\n#define FALSE 0\n#define MAX_OBJECT 5600\n#define MAX_MONVIEWPORTOBJECT 20\n#define OBJTYPE_CHARACTER 1\n#define OBJTYPE_MONSTER 2\n#define MON_ATTR_100 100\n#define AUTHORITY_ADMIN 2\n#define Q_PI 3.14159265358979323846f\n#define CHECK_LIMIT(n,max) ((n)>=0&&(n)<(max))\n#define TERRAIN_SIZE 256\n#define TERRAIN_INDEX_REPEAT(x,y) (((x)&255)+(((y)&255)*256))\n#define Vector(a,b,c,d) {(d)[0]=a;(d)[1]=b;(d)[2]=c;}\n#define DotProduct(x,y) ((x)[0]*(y)[0]+(x)[1]*(y)[1]+(x)[2]*(y)[2])\n${angles}\nint seed=1,draws=0;int nextRandom(){draws++;seed=(int)((uint32_t)seed*1664525u+1013904223u);return (uint32_t)seed>>17;}\n#define rand nextRandom\nstruct Act{int Emotion=0,EmotionCount=0,Move=0,Attack=0,Rest=0;};struct Vp{int number=-1,dis=0;};struct Obj{int m_Index=0,Class=0,Type=1,Live=1,Authority=0,Teleport=0,m_RecallMon=-1,X=100,Y=100,MapNumber=0,StartX=100,StartY=100,m_PosNum=0,TargetNumber=-1,m_Attribute=1,m_MoveRange=2,m_AttackType=0,m_AttackRange=1,m_ViewRange=10,m_AttackSpeed=1000,m_SkillHarden=0,NextActionTime=500,MTX=100,MTY=100,LastAttackerID=-1,PathStartEnd=0,m_Rest=0,Connected=3,Dir=3,m_PK_Count=0;int FrustrumX[4]{},FrustrumY[4]{};Act m_ActState;Vp VpPlayer2[20];};using LPOBJECTSTRUCT=Obj*;Obj gObj[5600];\nint FrustrumX[4]{},FrustrumY[4]{};${view}\nshort RoadPathTable[16]={-1,-1,0,-1,1,-1,1,0,1,1,0,1,-1,1,-1,0};struct Position{int m_Dis=10;};using LPMONSTER_POSITION=Position*;struct Spawns{Position m_Mp[1];}gMSetBase;struct MapClass{BYTE m_attrbuf[65536]{};BYTE GetAttr(int x,int y){return x<0||y<0||x>255||y>255?4:m_attrbuf[x+y*256];}BOOL GetStandAttr(int x,int y){return !(GetAttr(x,y)&14);}int CheckWall(int,int,int,int);}MapC[17];${wall}\nint gObjMonsterViewportIsCharacter(LPOBJECTSTRUCT p){for(int i=0;i<20;i++)if(p->VpPlayer2[i].number==p->TargetNumber)return i;return -1;}int gObjGuardSearchEnemy(LPOBJECTSTRUCT){return -1;}int gObjGetTargetPos(LPOBJECTSTRUCT,int,int,int&,int&){return FALSE;}void ChatSend(LPOBJECTSTRUCT,const char*,...){}int gEvent1=0;\n${functions}\nint main(){InitFrustrum();std::cout<<"vertices";for(int i=0;i<4;i++)std::cout<<" "<<FrustrumX[i]<<" "<<FrustrumY[i];std::cout<<"\\n";CreateFrustrum(100,100,0);std::cout<<"view ";for(int y=84;y<=116;y++)for(int x=84;x<=116;x++)std::cout<<gObjCheckViewport(0,x,y);std::cout<<"\\n";int count;std::cin>>count;while(count--){gObj[0]=Obj{};auto&m=gObj[0];m.Type=2;int mode;std::cin>>m.m_ActState.Emotion>>m.m_ActState.EmotionCount>>m.TargetNumber>>m.NextActionTime>>m.m_AttackRange>>m.m_AttackType>>m.m_MoveRange>>gMSetBase.m_Mp[0].m_Dis>>m.m_ViewRange>>mode>>seed>>m.m_ActState.Attack;for(int i=0;i<65536;i++){int x=i%256,y=i/256;MapC[0].m_attrbuf[i]=mode==0?0:mode==1&&((x+y)%7==0)?4:mode==2&&((x+y)%5==0)?2:mode==3&&((x+y)%11==0)?1:0;}for(int i=1;i<=3;i++){gObj[i]=Obj{};auto&a=gObj[i];std::cin>>a.X>>a.Y>>a.Live>>a.Authority;m.VpPlayer2[i-1].number=i;}CreateFrustrum(100,100,0);draws=0;gObjMonsterBaseAct(&m);std::cout<<m.m_ActState.Emotion<<" "<<m.m_ActState.EmotionCount<<" "<<m.TargetNumber<<" "<<m.NextActionTime<<" "<<m.m_ActState.Move<<" "<<m.MTX<<" "<<m.MTY<<" "<<m.m_ActState.Attack<<" "<<draws<<"\\n";}}`,
  );
  const run = spawnSync("g++", ["-std=c++17", "-O0", cpp, "-o", binary], { encoding: "utf8", timeout: 15000 });
  if (run.status !== 0) throw Error(run.stderr || String(run.error));
  return binary;
}
