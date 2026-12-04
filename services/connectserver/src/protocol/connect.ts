import { isIP } from "node:net";
/** References: EMU GProtocol.cpp CSConnectResultSend/CSServerListSend97/ServerInfoReq;
 * web client packages/protocol/src/connect-server.ts. Codes are raw, never +1. */
export interface Realm {
  code: number;
  host: string;
  port: number;
  load: number;
  online: boolean;
}
export function parseRealms(input: unknown): readonly Readonly<Realm>[] {
  if (!Array.isArray(input) || input.length > 255) throw Error("Expected at most 255 realms");
  const codes = new Set<number>();
  return Object.freeze(
    input.map((item: unknown) => {
      if (!item || typeof item !== "object") throw Error("Invalid realm");
      const r = item as Record<string, unknown>;
      if (
        typeof r.code !== "number" ||
        !Number.isInteger(r.code) ||
        r.code < 0 ||
        r.code > 65535 ||
        codes.has(r.code) ||
        typeof r.host !== "string" ||
        isIP(r.host) !== 4 ||
        Buffer.byteLength(r.host) > 15 ||
        typeof r.port !== "number" ||
        !Number.isInteger(r.port) ||
        r.port < 1 ||
        r.port > 65535 ||
        typeof r.load !== "number" ||
        !Number.isInteger(r.load) ||
        r.load < 0 ||
        r.load > 100 ||
        typeof r.online !== "boolean"
      )
        throw Error("Invalid or duplicate realm");
      codes.add(r.code);
      return Object.freeze({ code: r.code, host: r.host, port: r.port, load: r.load, online: r.online });
    }),
  );
}
export function greeting(): Buffer {
  return Buffer.from([0xc1, 4, 0, 1]);
}
export function serverList(realms: readonly Readonly<Realm>[]): Buffer {
  const active = realms.filter((r) => r.online);
  if (active.length > 255) throw Error("Realm count overflow");
  const out = Buffer.alloc(6 + active.length * 4);
  out[0] = 0xc2;
  out.writeUInt16BE(out.length, 1);
  out[3] = 0xf4;
  out[4] = 2;
  out[5] = active.length;
  active.forEach((r, i) => {
    const at = 6 + i * 4;
    out.writeUInt16LE(r.code, at);
    out[at + 2] = r.load;
    out[at + 3] = 0xcc;
  });
  return out;
}
export function redirect(realm: Readonly<Realm>): Buffer {
  const out = Buffer.alloc(22);
  out.set([0xc1, 22, 0xf4, 3]);
  out.write(realm.host, 4, 15, "ascii");
  out.writeUInt16LE(realm.port, 20);
  return out;
}
export class ConnectSession {
  private listed = false;
  private redirected = false;
  private requests = 0;
  private readonly realms: readonly Readonly<Realm>[];
  constructor(realms: readonly Readonly<Realm>[]) {
    this.realms = parseRealms(realms);
  }
  receive(packet: Buffer): Buffer {
    if (
      ++this.requests > 16 ||
      this.redirected ||
      packet[0] !== 0xc1 ||
      packet[1] !== packet.length ||
      packet[2] !== 0xf4
    )
      throw Error("Invalid ConnectServer request/state");
    if (packet.length === 4 && packet[3] === 2) {
      this.listed = true;
      return serverList(this.realms);
    }
    if (packet.length === 6 && packet[3] === 3 && this.listed) {
      const code = packet.readUInt16LE(4),
        realm = this.realms.find((r) => r.online && r.code === code);
      if (!realm) throw Error("Realm is unavailable");
      this.redirected = true;
      return redirect(realm);
    }
    throw Error("Unsupported ConnectServer request");
  }
}
