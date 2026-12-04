---
name: mu-protocol
description: Implement or diagnose this MU 97d+99i server's binary protocol and session transitions using the C++ and web-client references.
---

Read ROADMAP.md and docs/STATUS.md. Trace both sender and receiver before choosing
a layout. Record the reference function/path and a compact expected byte vector.
Distinguish plain C1/C2 framing from encrypted C3/C4 and rolling/XOR transforms;
never apply a game-server transform blindly to ConnectServer traffic.
Handle TCP fragmentation/coalescing, invalid lengths and bounded buffering.
Use explicit Buffer endianness and fixed-width integer behavior, not C struct
padding assumptions. Verify exact response bytes and state ordering over sockets.
Do not claim real-client compatibility from unit tests. Unknown packets must not
advance session state. Do not modify the reference client or old server.
