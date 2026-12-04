import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
export interface ModulusKey {
  modulus: number[];
  factor: number[];
  xor: number[];
}
export interface GameProfile {
  version: Buffer;
  serial: Buffer;
  decrypt: ModulusKey;
}
/** Spe.h XorData; account XOR from common/winutil.cpp. */
const rolling = Buffer.from([
  0xe7, 0x6d, 0x3a, 0x89, 0xbc, 0xb2, 0x9f, 0x73, 0x23, 0xa8, 0xfe, 0xb6, 0x49, 0x5d, 0x39, 0x5d, 0x8a, 0xcb, 0x63,
  0x8d, 0xea, 0x7d, 0x2b, 0x5f, 0xc3, 0xb1, 0xe9, 0x83, 0x29, 0x51, 0xe8, 0x56,
]);
const accountXor = [0xfc, 0xcf, 0xab];
export async function readGameProfile(directory: string): Promise<GameProfile> {
  const cfgPath = resolve(directory, "lang/kor/commonloc.cfg"),
    keyPath = resolve(directory, "Dec1.dat");
  if ((await stat(cfgPath)).size > 16384 || (await stat(keyPath)).size !== 54)
    throw Error("Unsupported protocol input size");
  const cfg = await readFile(resolve(directory, "lang/kor/commonloc.cfg"), "utf8");
  const version = /^\s*ClientExeVersion\s*=\s*(\d)\.(\d{2})\.(\d{2})\s*$/m.exec(cfg);
  const serial = /^\s*ClientExeSerial\s*=\s*([\x21-\x7e]{16})\s*$/m.exec(cfg);
  if (!version || !serial) throw Error("Unsupported GameServer client version/serial configuration");
  const data = await readFile(resolve(directory, "Dec1.dat"));
  if (data.length !== 54 || data.readUInt16LE(0) !== 0x1112 || data.readUInt32LE(2) !== 54)
    throw Error("Unsupported Dec1 key file");
  const mask = [0x3f08a79b, 0xe25cc287, 0x93d27ab9, 0x20dea7bf];
  const groups = Array.from({ length: 3 }, (_, g) =>
    Array.from({ length: 4 }, (_, i) => (data.readUInt32LE(6 + g * 16 + i * 4) ^ mask[i]!) >>> 0),
  );
  const decrypt = { modulus: groups[0]!, factor: groups[1]!, xor: groups[2]! };
  if (decrypt.modulus.some((v) => v < 65536 || v > 262144) || decrypt.factor.some((v) => !v))
    throw Error("Unsupported modulus key range");
  return {
    version: Buffer.from(version.slice(1).join(""), "ascii"),
    serial: Buffer.from(serial[1]!, "ascii"),
    decrypt,
  };
}
function copyBits(target: Uint8Array, to: number, source: Uint8Array, from: number, length: number) {
  for (let i = 0; i < length; i++)
    if ((source[(from + i) >>> 3]! >>> (7 - ((from + i) & 7))) & 1)
      target[(to + i) >>> 3]! |= 1 << (7 - ((to + i) & 7));
}
/** SimpleModulus.cpp native 11->8-byte blocks, with uint32 multiply semantics. */
export function decrypt(input: Buffer, key: ModulusKey): Buffer {
  if (!input.length || input.length % 11 || input.length > 512) throw Error("Invalid encrypted block length");
  const blocks: Buffer[] = [];
  for (let offset = 0; offset < input.length; offset += 11) {
    const packed = input.subarray(offset, offset + 11),
      words = new Uint32Array(4);
    for (let i = 0; i < 4; i++) {
      const bytes = Buffer.alloc(4);
      copyBits(bytes, 0, packed, i * 18, 16);
      copyBits(bytes, 22, packed, i * 18 + 16, 2);
      words[i] = bytes.readUInt32LE();
    }
    let previous = words[3]! & 65535;
    for (let i = 2; i >= 0; i--) {
      words[i] = words[i]! ^ key.xor[i]! ^ previous;
      previous = words[i]! & 65535;
    }
    previous = 0;
    const block = Buffer.alloc(8);
    for (let i = 0; i < 4; i++) {
      const value = ((Math.imul(words[i]!, key.factor[i]!) >>> 0) % key.modulus[i]!) ^ key.xor[i]! ^ previous;
      block.writeUInt16LE(value & 65535, i * 2);
      previous = words[i]! & 65535;
    }
    const checksum = block.reduce((a, b) => a ^ b, 0xf8),
      size = packed[9]! ^ packed[10]! ^ 0x3d;
    if (checksum !== packed[10] || size < 1 || size > 8 || (offset + 11 < input.length && size !== 8))
      throw Error("Invalid encrypted block checksum/size");
    blocks.push(block.subarray(0, size));
  }
  return Buffer.concat(blocks);
}
export class GameFramer {
  private pending = Buffer.alloc(0);
  push(chunk: Buffer): Buffer[] {
    if (this.pending.length + chunk.length > 8192) throw Error("Game input buffer limit");
    this.pending = Buffer.concat([this.pending, chunk]);
    const packets: Buffer[] = [];
    while (this.pending.length >= 2) {
      if (this.pending[0] !== 0xc1 && this.pending[0] !== 0xc3) throw Error("Unsupported game framing");
      const size = this.pending[1]!;
      if (size < 3) throw Error("Invalid game frame size");
      if (this.pending.length < size) break;
      packets.push(Buffer.from(this.pending.subarray(0, size)));
      this.pending = Buffer.from(this.pending.subarray(size));
      if (packets.length > 16) throw Error("Game input burst limit");
    }
    return packets;
  }
}
export function decodePacket(
  wire: Buffer,
  profile: GameProfile,
  expectedSequence: number,
): { plain: Buffer; sequence: number | null } {
  let plain: Buffer,
    sequence: number | null = null;
  if (wire[0] === 0xc3) {
    const decoded = decrypt(wire.subarray(2), profile.decrypt);
    sequence = decoded[0]!;
    if (sequence !== expectedSequence) {
      decoded.fill(0);
      throw Error("Unexpected game sequence");
    }
    plain = Buffer.alloc(decoded.length + 1);
    plain[0] = 0xc1;
    plain[1] = plain.length;
    decoded.copy(plain, 2, 1);
    decoded.fill(0);
  } else plain = Buffer.from(wire);
  for (let i = plain.length - 1; i >= 3; i--) plain[i] = plain[i]! ^ plain[i - 1]! ^ rolling[i % 32]!;
  return { plain, sequence };
}
export function loginFields(plain: Buffer) {
  if (plain.length !== 49 || plain[2] !== 0xf1 || plain[3] !== 1) throw Error("Unsupported login packet");
  const text = (at: number) => {
    const bytes = Buffer.from(plain.subarray(at, at + 10));
    for (let i = 0; i < 10; i++) bytes[i] = bytes[i]! ^ accountXor[i % 3]!;
    const end = bytes.indexOf(0),
      part = bytes.subarray(0, end < 0 ? 10 : end);
    if (
      !part.length ||
      part.some((b) => b < 0x21 || b > 0x7e) ||
      (end >= 0 && bytes.subarray(end).some((b) => b !== 0))
    ) {
      bytes.fill(0);
      throw Error("Invalid login field");
    }
    const value = part.toString("ascii");
    bytes.fill(0);
    return value;
  };
  return { account: text(4), password: text(14), version: plain.subarray(28, 33), serial: plain.subarray(33, 49) };
}
export function greeting(id: number, profile: GameProfile) {
  const packet = Buffer.from([0xc1, 12, 0xf1, 0, 1, id >>> 8, id & 255, 0, 0, 0, 0, 0]);
  profile.version.copy(packet, 7);
  return packet;
}
export function loginResult(result: number) {
  return Buffer.from([0xc1, 5, 0xf1, 1, result]);
}
