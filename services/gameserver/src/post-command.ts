import { chatPacket } from "./chat.ts";
import { commandNotice } from "./vault-command.ts";
import { readFixedCommand, type FixedCommandSettings } from "./fixed-command.ts";
import type { Messages } from "./config/messages.ts";
/** Commands.ini [PostCommand] (/post) and [BuyCommand]/[SellCommand] (/buy, /sell): the fixed-price gates plus the
 * chat Color (0 private chat, 1 party chat, 2 guild chat, 3 dark blue) and, for /post, the Delay in seconds. */
export interface BroadcastCommandSettings extends FixedCommandSettings {
  readonly color: 0 | 1 | 2 | 3;
  readonly delay: number;
}
export function readBroadcastCommand(
  env: NodeJS.ProcessEnv,
  prefix: string,
  defaults: { minLevel: number; price: number; color: 0 | 1 | 2 | 3 },
  delay: boolean,
): BroadcastCommandSettings {
  const integer = (suffix: string, fallback: number, maximum: number) => {
    const name = `${prefix}_${suffix}`,
      value = env[name] ?? String(fallback);
    if (!/^\d+$/.test(value) || Number(value) > maximum) throw Error(`Invalid ${name}`);
    return Number(value);
  };
  return Object.freeze({
    ...readFixedCommand(env, prefix, defaults),
    color: integer("COLOR", defaults.color, 3) as 0 | 1 | 2 | 3,
    delay: delay ? integer("DELAY", 0, 3600) : 0,
  });
}
/** The relayed line. The reference client colours a chat line by its first character: a whisper packet is the
 * private colour, "~" party and "@" guild; colour 3 uses the blue left-hand notice. The mapping of Color to these
 * channels is the usual reading of the .ini comment and is not confirmed against the binary. The text is limited
 * to what one chat packet carries. */
export function broadcastPacket(color: 0 | 1 | 2 | 3, name: string, text: string) {
  switch (color) {
    case 0:
      return chatPacket(2, name, text);
    case 1:
      return chatPacket(0, name, "~" + text);
    case 2:
      return chatPacket(0, name, "@" + text);
    default:
      return commandNotice(`${name}: ${text}`);
  }
}
/** The longest text one relay can carry for the colour (a prefix takes one of the 59 characters). */
export const broadcastTextLimit = (color: 0 | 1 | 2 | 3) => (color === 1 || color === 2 ? 58 : 59);
/** MSG9 / MSG10: seconds until the next post is allowed. */
export function postDelayMessage(messages: Messages, seconds: number) {
  return messages.text(seconds === 1 ? 9 : 10, seconds);
}
