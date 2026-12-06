import type { Messages } from "./config/messages.ts";
export interface TimeCommandSettings {
  readonly enabled: boolean;
  /** DTData/Commands.ini [TimeCommand] Type: 0 server time (UTC), 1 the server's local time. */
  readonly type: 0 | 1;
  /** [TimeCommand] OnlyForVIPs: MSG234 for everyone without an active VIP. */
  readonly onlyForVips: boolean;
}
/** MU_TIME_COMMAND_ENABLED (default 1) and MU_TIME_COMMAND_TYPE (default 0). OnlyForVIPs is MU_TIME_COMMAND_ONLY_FOR_VIPS. */
export function readTimeCommandSettings(env: NodeJS.ProcessEnv = {}): TimeCommandSettings {
  const flag = (name: string, fallback: string) => {
    const value = env[name] ?? fallback;
    if (value !== "0" && value !== "1") throw Error(`Invalid ${name}`);
    return Number(value) as 0 | 1;
  };
  return Object.freeze({
    enabled: flag("MU_TIME_COMMAND_ENABLED", "1") === 1,
    type: flag("MU_TIME_COMMAND_TYPE", "0"),
    onlyForVips: flag("MU_TIME_COMMAND_ONLY_FOR_VIPS", "0") === 1,
  });
}
/** The command takes no arguments: "/time" is the command, "/time x" is a usage error. */
export function timeCommand(text: string, syntax = "/time"): "time" | "usage" | "unsupported" {
  return text === syntax ? "time" : text.startsWith(syntax + " ") ? "usage" : "unsupported";
}
/** MSG80 disabled; MSG81 "The server time is: hh:mm, dd.mm.yy"; MSG82 "The local time is: ...". The day-month-year
 * argument order is the usual reading of the format and is not confirmed against the binary. */
export function timeCommandMessage(settings: TimeCommandSettings, messages: Messages, now: Date) {
  if (!settings.enabled) return messages.text(80);
  const utc = settings.type === 0,
    parts = utc
      ? [now.getUTCHours(), now.getUTCMinutes(), now.getUTCDate(), now.getUTCMonth() + 1, now.getUTCFullYear() % 100]
      : [now.getHours(), now.getMinutes(), now.getDate(), now.getMonth() + 1, now.getFullYear() % 100];
  return messages.text(utc ? 81 : 82, ...parts);
}
