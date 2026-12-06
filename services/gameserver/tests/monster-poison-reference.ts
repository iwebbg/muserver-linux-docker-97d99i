import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
export async function buildPoisonReference(directory: string) {
  const root = "/home/zdev/Documents/GitHub/MU-0.97d-Full/Source/MuServer/gameserver/GameServer/Source/",
    magic = (await readFile(root + "UserMagic.cpp", "utf8")).replace(/\r/g, ""),
    attack = (await readFile(root + "UserAttack.cpp", "utf8")).replace(/\r/g, ""),
    protocol = (await readFile(root + "ProtocolAttack.cpp", "utf8")).replace(/\r/g, "");
  const body = (s: string, key: string) => {
    const a = s.indexOf(key),
      b = s.indexOf("\n}", a);
    if (a < 0 || b < a) throw Error("Missing poison source " + key);
    return s.slice(a, b + 2);
  };
  const a = attack.indexOf("if( skill == AT_SKILL_POISON )"),
    b = attack.indexOf("else if( skill == 51 )", a);
  if (a < 0 || b < a) throw Error("Missing poison admission");
  const binary = join(directory, "poison"),
    cpp = binary + ".cpp";
  await writeFile(
    cpp,
    `#include <iostream>
#include <cstring>
#include <cstdint>
using BYTE=uint8_t;using WORD=uint16_t;
#define FALSE 0
#define AT_SKILL_POISON 1
#define AT_SKILL_SLOW 7
#define RESISTANCE_POISON 1
#define RESISTANCE_COLD 0
#define OBJTYPE_CHARACTER 1
#define PMHC_BYTE 0xc1
#define HIBYTE(n) (((n)>>8)&255)
#define LOBYTE(n) ((n)&255)
struct Obj {int m_Index=0,Type=2,m_PoisonBeattackCount=0,m_ColdBeattackCount=0,DelayActionTime=0,DelayLevel=0,m_ViewState=0;BYTE m_ViewSkillState=0;float Life=100;Obj*lpAttackObj=nullptr;};using LPOBJECTSTRUCT=Obj*;Obj gObj[1];
int sums[2]{},cancelled=0,sent=0;void GCMagicCancelSend(Obj*,BYTE n){cancelled=n;}void gObjLifeCheck(Obj*m,Obj*a,int damage,int type,int flag){if(type!=1||flag!=0)throw 1;if(m->Life>0&&damage>0)sums[a->m_Index]+=damage;}int retResistance(Obj*,int){return FALSE;}
struct Header{BYTE c,size,headcode;};struct PMSG_DAMAGE{Header h;BYTE subcode,DamageH,DamageL;};using LPBYTE=BYTE*;void DataSend(int,LPBYTE,int){sent++;}
${body(protocol, "void GCDamageSend(int aIndex, int damage)\n{")}
${body(magic, "void gObjSkillBeAttackProc(LPOBJECTSTRUCT lpObj)\n{")}
int apply(int skill,Obj*lpObj,Obj*lpTargetObj){int skillSuccess=1;${attack.slice(a, b)}return skillSuccess;}
int main(){int n;std::cin>>n;while(n--){Obj m,a,c;c.m_Index=1;int flags,coldAt;std::cin>>m.Life>>flags>>coldAt;m.m_ViewSkillState=flags;sums[0]=sums[1]=0;apply(1,&a,&m);for(int step=0;step<32;step++){if(step==coldAt)apply(7,&c,&m);if(step<20&&step%5==0)apply(1,&a,&m);cancelled=0;gObjSkillBeAttackProc(&m);uint32_t bits;std::memcpy(&bits,&m.Life,4);std::cout<<bits<<" "<<int(m.m_ViewSkillState)<<" "<<(m.m_PoisonBeattackCount>0)<<" "<<(m.m_ColdBeattackCount>0)<<" "<<sums[0]<<" "<<sums[1]<<" "<<cancelled<<"\\n";}}gObj[0].Type=2;GCDamageSend(0,123);if(sent)throw 1;}`,
  );
  const built = spawnSync("g++", ["-std=c++17", "-O0", cpp, "-o", binary], { encoding: "utf8", timeout: 15000 });
  if (built.status !== 0) throw Error(built.stderr || String(built.error));
  return binary;
}
