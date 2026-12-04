/** Plain C1/C2 packet boundaries only. C3/C4 require a separate verified codec. */
export class PacketFramer {
  private pending = Buffer.alloc(0);
  readonly maxPacket: number;
  constructor(maxPacket = 1024) {
    if (!Number.isInteger(maxPacket) || maxPacket < 4 || maxPacket > 65535) throw Error("Invalid packet limit");
    this.maxPacket = maxPacket;
  }
  push(chunk: Uint8Array): Buffer[] {
    const packets: Buffer[] = [];
    let at = 0;
    try {
      while (at < chunk.length) {
        if (this.pending.length === 0) {
          const kind = chunk[at];
          if (kind !== 0xc1 && kind !== 0xc2) throw Error("Unsupported packet marker");
          this.pending = Buffer.from([kind]);
          at++;
        }
        const header = this.pending[0] === 0xc1 ? 2 : 3;
        if (this.pending.length < header) {
          const n = Math.min(header - this.pending.length, chunk.length - at);
          this.pending = Buffer.concat([this.pending, chunk.subarray(at, at + n)]);
          at += n;
          if (this.pending.length < header) break;
        }
        const size = header === 2 ? this.pending[1]! : this.pending.readUInt16BE(1);
        if (size < header + 1 || size > this.maxPacket) throw Error("Invalid packet size");
        const n = Math.min(size - this.pending.length, chunk.length - at);
        this.pending = Buffer.concat([this.pending, chunk.subarray(at, at + n)]);
        at += n;
        if (this.pending.length < size) break;
        packets.push(this.pending);
        this.pending = Buffer.alloc(0);
        if (packets.length > 256) throw Error("Packet burst limit exceeded");
      }
      return packets;
    } catch (error) {
      this.pending = Buffer.alloc(0);
      throw error;
    }
  }
}
