import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
/** Compile original admitted cold application, full expiry body and active
 * MoveMonsterProc timing arithmetic. Poison never enters this ordinary scope. */
export async function buildColdReference(directory: string) {
  const root = "/home/zdev/Documents/GitHub/MU-0.97d-Full/Source/MuServer/gameserver/GameServer/Source/",
    user = (await readFile(root + "user.cpp", "utf8")).replace(/\r/g, ""),
    magic = (await readFile(root + "UserMagic.cpp", "utf8")).replace(/\r/g, ""),
    attack = (await readFile(root + "UserAttack.cpp", "utf8")).replace(/\r/g, "");
  const body = (s: string, key: string) => {
    const a = s.indexOf(key),
      b = s.indexOf("\n}", a);
    if (a < 0 || b < a) throw Error("Missing cold source " + key);
    return s.slice(a, b + 2);
  };
  const moveStart = user.indexOf("void MoveMonsterProc()"),
    a = user.indexOf("if( lpObj->DelayLevel )", moveStart),
    b = user.indexOf("if( (GetTickCount()-lpObj->PathTime)", a),
    c = attack.indexOf("else if( skill == AT_SKILL_SLOW )"),
    d = attack.indexOf("else if( skill == 51 )", c);
  if (moveStart < 0 || a < moveStart || b < a || c < 0 || d < c) throw Error("Missing cold blocks");
  const cpp = join(directory, "cold.cpp"),
    binary = join(directory, "cold");
  await writeFile(
    cpp,
    `#include <iostream>
#include <cstdint>
using BYTE=uint8_t;using DWORD=uint32_t;
#define OBJTYPE_MONSTER 2
#define AT_SKILL_SLOW 7
#define AT_SKILL_POISON 1
#define RESISTANCE_COLD 0
#define FALSE 0
struct Obj {char m_ColdBeattackCount=0;int m_PoisonBeattackCount=0,DelayLevel=0,m_ViewState=0,m_Index=512,Type=2,m_RecallMon=-1,m_MoveSpeed=9999,PathCur=0,PathDir[1]{};DWORD DelayActionTime=0;BYTE m_ViewSkillState=0;float Life=100;Obj*lpAttackObj=nullptr;};using LPOBJECTSTRUCT=Obj*;
int cancels=0;void GCMagicCancelSend(LPOBJECTSTRUCT,BYTE skill){if(skill!=7)throw 1;cancels++;}void gObjLifeCheck(LPOBJECTSTRUCT,LPOBJECTSTRUCT,int,int,int){throw 1;}int retResistance(LPOBJECTSTRUCT,int){return FALSE;}
${body(magic, "void gObjSkillBeAttackProc(LPOBJECTSTRUCT lpObj)\n{")}
int apply(LPOBJECTSTRUCT lpObj,LPOBJECTSTRUCT lpTargetObj){int skill=7,skillSuccess=1;${attack.slice(c, d).replace(/^else /, "")}return skillSuccess;}
DWORD duration(LPOBJECTSTRUCT lpObj){DWORD MoveTime;int DelayTime;${user.slice(a, b)}return MoveTime;}
int main(){int n;std::cin>>n;while(n--){Obj m,a;int flags,pulses,direction;std::cin>>flags>>pulses>>direction;m.m_ViewSkillState=flags;m.PathDir[0]=direction;cancels=0;apply(&a,&m);for(int i=0;i<pulses;i++)gObjSkillBeAttackProc(&m);std::cout<<int(m.m_ViewSkillState)<<" "<<m.DelayActionTime<<" "<<m.DelayLevel<<" "<<duration(&m)<<" "<<cancels<<" ";int second=apply(&a,&m);std::cout<<second<<"\\n";}}`,
  );
  const result = spawnSync("g++", ["-std=c++17", "-O0", cpp, "-o", binary], { encoding: "utf8", timeout: 15000 });
  if (result.status !== 0) throw Error(result.stderr || String(result.error));
  return binary;
}
