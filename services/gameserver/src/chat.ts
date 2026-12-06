import { commandText } from "./vault-command.ts";
import type { Actor, World } from "./world.ts";
/** ProtocolChat.cpp PChatProc/CGChatWhisperRecv. Relayed packets carry the authenticated sender name (the
 * source relays whatever the client wrote only because the original fix forces the real name). */
export function chatPacket(opcode: 0 | 2, name: string, text: string) {
  if (!/^[\x21-\x7e][\x20-\x7e]{0,9}$/.test(name) || !/^[\x20-\x7e]{1,59}$/.test(text))
    throw Error("Invalid chat relay");
  const packet = Buffer.alloc(14 + text.length);
  packet.set([0xc1, packet.length, opcode]);
  packet.write(name, 3, "ascii");
  packet.write(text, 13, "ascii");
  return packet;
}
/** C1/02: recipient10 then NUL-terminated text of 1..59 characters. */
export function parseWhisper(packet: Buffer) {
  if (packet[0] !== 0xc1 || packet[1] !== packet.length || packet[2] !== 2 || packet.length < 15 || packet.length > 73)
    throw Error("Invalid whisper framing");
  const nameEnd = packet.indexOf(0, 3),
    end = packet.indexOf(0, 13);
  if (
    end < 14 ||
    end > 72 ||
    packet.subarray(end + 1).some((b) => b !== 0) ||
    !packet.subarray(13, end).every((b) => b >= 32 && b <= 126)
  )
    throw Error("Invalid whisper text");
  const recipient = packet.toString("ascii", 3, nameEnd >= 3 && nameEnd < 13 ? nameEnd : 13);
  if (!/^[\x21-\x7e][\x20-\x7e]*$/.test(recipient)) throw Error("Invalid whisper recipient");
  return { recipient, text: packet.toString("ascii", 13, end) };
}
/** GCServerMsgSend(0): the whisper recipient is not connected. */
export const whisperFailurePacket = Buffer.from([0xc1, 4, 0x0c, 0]);
/** Normal chat goes to the speaker and the viewport, '~' to the whole party, '!' and '@' (notice, guild)
 * are not implemented. Returns false for texts it does not handle. */
export function relayChat(world: World, actor: Actor, packet: Buffer) {
  const text = commandText(packet);
  if (text.startsWith("/") || text.startsWith("!") || text.startsWith("@")) return false;
  if (text.startsWith("~")) {
    const party = world.parties.book.partyOf(actor),
      body = text.slice(1);
    if (!party || body.length === 0) return true;
    const relay = chatPacket(0, actor.hero.Name, body);
    for (const member of world.parties.book.members(party))
      if (world.actors.get(member.id) === member) member.send(relay);
    return true;
  }
  const relay = chatPacket(0, actor.hero.Name, text);
  actor.send(relay);
  world.equipmentChanged(actor, relay);
  return true;
}
export function relayWhisper(world: World, actor: Actor, packet: Buffer) {
  const { recipient, text } = parseWhisper(packet);
  let target: Actor | undefined;
  for (const other of world.actors.values()) if (other.hero.Name === recipient) target = other;
  if (!target) return actor.send(whisperFailurePacket);
  if (target !== actor) target.send(chatPacket(2, actor.hero.Name, text));
}
