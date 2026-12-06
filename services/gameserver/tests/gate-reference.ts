import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
/** Actual CGate::IsGate/GetGate bodies from Gate.cpp. Table rows and the Map 0
 * attribute function come from stdin; rand() replays the supplied draws. */
export async function buildGateReference(directory: string) {
  const source = (
      await readFile(
        "/home/zdev/Documents/GitHub/MU-0.97d-Full/Source/MuServer/gameserver/GameServer/Source/Gate.cpp",
        "utf8",
      )
    ).replace(/\r/g, ""),
    body = (key: string) => {
      const a = source.indexOf(key),
        b = source.indexOf("\n}", a);
      if (a < 0 || b < a) throw Error("Missing gate source " + key);
      return source.slice(a, b + 2);
    },
    code = `#include <iostream>
#include <vector>
#include <cstdint>
using BYTE=uint8_t;using BOOL=int;
#define FALSE 0
#define TRUE 1
#define MAX_GATE 256
struct Messages{const char*Get(int){return "m";}}lMsg;void LogAdd(const char*,...){}
std::vector<int> randoms;int draws=0;int nextRandom(){return randoms.at(draws++);}
#define rand nextRandom
struct MapClass{BYTE attr[65536];BYTE GetAttr(int x,int y){return attr[y*256+x];}}MapC[1];
class CGate{public:BYTE m_This[256],m_Flag[256],m_MapNumber[256],m_Sx[256],m_Sy[256],m_Ex[256],m_Ey[256],m_TargetGate[256],m_Dir[256],m_Level[256];
BOOL IsGate(int);int GetGate(int,short&,short&,BYTE&,BYTE&,short&);};CGate gGateC;
${body("BOOL CGate::IsGate(")}
${body("int CGate::GetGate(")}
int main(){int rows;std::cin>>rows;for(int i=0;i<256;i++)gGateC.m_This[i]=255;
for(int i=0;i<rows;i++){int n;std::cin>>n;gGateC.m_This[n]=n;int v[9];for(int&q:v)std::cin>>q;BYTE*f[9]={&gGateC.m_Flag[n],&gGateC.m_MapNumber[n],&gGateC.m_Sx[n],&gGateC.m_Sy[n],&gGateC.m_Ex[n],&gGateC.m_Ey[n],&gGateC.m_TargetGate[n],&gGateC.m_Dir[n],&gGateC.m_Level[n]};for(int q=0;q<9;q++)*f[q]=v[q];}
for(int i=0;i<65536;i++){int v;std::cin>>v;MapC[0].attr[i]=v;}
int cases;std::cin>>cases;while(cases--){int gate,n;std::cin>>gate>>n;randoms.assign(n,0);for(int&v:randoms)std::cin>>v;draws=0;short x=0,y=0,level=0;BYTE map=0,dir=0;int result=gGateC.GetGate(gate,x,y,map,dir,level);std::cout<<result<<" "<<x<<" "<<y<<" "<<(int)map<<" "<<(int)dir<<" "<<level<<" "<<draws<<"\\n";}}`,
    cpp = join(directory, "gate.cpp"),
    binary = join(directory, "gate");
  await writeFile(cpp, code);
  const result = spawnSync("g++", ["-std=c++17", "-O0", cpp, "-o", binary], { encoding: "utf8", timeout: 15000 });
  if (result.status !== 0) throw Error(result.stderr || String(result.error));
  return binary;
}
