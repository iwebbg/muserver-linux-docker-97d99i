import { createServer, type Socket } from "node:net";
import { PacketFramer } from "./protocol/framing.ts";
import { ConnectSession, greeting, parseRealms, type Realm } from "./protocol/connect.ts";
export function createConnectServer(realms: readonly Readonly<Realm>[], maxConnections = 256) {
  const configuration = parseRealms(realms),
    sockets = new Set<Socket>();
  const server = createServer((socket) => {
    if (sockets.size >= maxConnections) {
      socket.destroy();
      return;
    }
    sockets.add(socket);
    socket.setNoDelay(true);
    socket.setTimeout(15000, () => socket.destroy());
    const deadline = setTimeout(() => socket.destroy(), 30000);
    deadline.unref();
    const framer = new PacketFramer(1024),
      session = new ConnectSession(configuration);
    let received = 0;
    const send = (packet: Buffer) => {
      if (socket.writableLength + packet.length > 8192) throw Error("Output budget exceeded");
      socket.write(packet);
    };
    socket.on("error", () => socket.destroy());
    socket.once("close", () => {
      clearTimeout(deadline);
      sockets.delete(socket);
    });
    socket.on("data", (chunk) => {
      try {
        received += chunk.length;
        if (received > 4096) throw Error("Input budget exceeded");
        for (const packet of framer.push(chunk)) send(session.receive(packet));
      } catch {
        socket.destroy();
      }
    });
    send(greeting());
  });
  return {
    server,
    close: async () => {
      for (const socket of sockets) socket.destroy();
      if (server.listening) await new Promise<void>((yes, no) => server.close((error) => (error ? no(error) : yes())));
    },
  };
}
