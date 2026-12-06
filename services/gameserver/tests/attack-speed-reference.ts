import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
/** Compile literal supplied CGAttack/SpeedHackCheck bodies; only external side
 * effects are stubs. Tick source is held constant for one received packet. */
export async function buildAttackSpeedReference(directory: string) {
  const root = "/home/zdev/Documents/GitHub/MU-0.97d-Full/Source/MuServer/gameserver/GameServer/Source/";
  const body = async (file: string, key: string) => {
    const text = (await readFile(root + file, "utf8")).replace(/\r/g, "");
    const start = text.indexOf(key),
      end = text.indexOf("\n}", start);
    if (start < 0 || end < start) throw Error("Missing attack speed source " + key);
    return text.slice(start, end + 2);
  };
  const code = `#include <iostream>
#include <cstdint>
using DWORD=uint32_t;using BOOL=int;using BYTE=uint8_t;
#define FALSE 0
#define TRUE 1
#define MAX_OBJECT 2
#define MAKEWORD(l,h) ((int)(l)|((int)(h)<<8))
struct Obj {DWORD m_LastAttackTime=0,m_SumLastAttackTime=0,m_DetectCount=0;int m_DetectSpeedHackTime=800,m_DetectedHackKickCount=0,m_SpeedHackPenalty=0,HaveWeaponInHand=1;bool Live=true;int Class=0,Dir=0,UseMagicNumber=0;char AccountID[11]{},Name[11]{};};using LPOBJECTSTRUCT=Obj*;Obj gObj[2];
struct Msg{BYTE NumberL=1,NumberH=0,DirDis=0,AttackAction=0;};using LPPMSG_ATTACK=Msg*;
DWORD tick=0,gHackCheckCount=3;int gSpeedHackPenalty=3,gIsKickDetecHackCountLimit=0,gDetectedHackKickCount=15,bIsIgnorePacketSpeedHackDetect=0,result=0;
DWORD GetTickCount(){return tick;}void CloseClient(int){result=2;}void LogAdd(const char*,...){}void LogAddTD(const char*,...){}void GCActionSend(LPOBJECTSTRUCT,int,int){}void gObjAttack(LPOBJECTSTRUCT,LPOBJECTSTRUCT,void*,int,int){result=0;}struct Messages{const char*Get(int){return "";}}lMsg;
class CObjUseSkill{public:BOOL SpeedHackCheck(int);};
${await body("ProtocolAttack.cpp", "void CGAttack(LPPMSG_ATTACK lpMsg, int aIndex)\n{")}
${await body("ObjUseSkill.cpp", "BOOL CObjUseSkill::SpeedHackCheck(")}
int main(){int n;std::cin>>n;while(n--){auto&o=gObj[0];o=Obj{};int spell;std::cin>>spell>>tick>>o.m_DetectSpeedHackTime>>o.HaveWeaponInHand>>gHackCheckCount>>gSpeedHackPenalty>>gIsKickDetecHackCountLimit>>gDetectedHackKickCount>>bIsIgnorePacketSpeedHackDetect>>o.m_LastAttackTime>>o.m_SumLastAttackTime>>o.m_DetectCount>>o.m_DetectedHackKickCount>>o.m_SpeedHackPenalty;result=1;if(spell){CObjUseSkill use;auto ok=use.SpeedHackCheck(0);if(result!=2)result=ok?0:1;}else{Msg m;CGAttack(&m,0);}std::cout<<result<<" "<<o.m_LastAttackTime<<" "<<o.m_SumLastAttackTime<<" "<<o.m_DetectCount<<" "<<o.m_DetectedHackKickCount<<" "<<o.m_SpeedHackPenalty<<"\\n";}}`;
  const cpp = join(directory, "speed.cpp"),
    binary = join(directory, "speed");
  await writeFile(cpp, code);
  const result = spawnSync("g++", ["-std=c++17", "-O0", "-fwrapv", cpp, "-o", binary], {
    encoding: "utf8",
    timeout: 15000,
  });
  if (result.status !== 0) throw Error(result.stderr || String(result.error));
  return binary;
}
