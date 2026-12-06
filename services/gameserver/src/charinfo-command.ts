import type { Messages } from "./config/messages.ts";
import { vipActive, vipDate } from "./vip-command.ts";
/** DTData/Commands.ini [CharInfoCommand], from MU_CHARINFO_COMMAND_*. */
export interface CharInfoSettings {
  readonly enabled: boolean;
  readonly showResets: boolean;
  readonly showGrandResets: boolean;
  readonly showMarry: boolean;
  readonly showVipStatus: boolean;
}
export function readCharInfoSettings(env: NodeJS.ProcessEnv = {}): CharInfoSettings {
  const flag = (suffix: string) => {
    const name = `MU_CHARINFO_COMMAND_${suffix}`,
      value = env[name] ?? "1";
    if (value !== "0" && value !== "1") throw Error(`Invalid ${name}`);
    return value === "1";
  };
  return Object.freeze({
    enabled: flag("ENABLED"),
    showResets: flag("SHOW_RESETS"),
    showGrandResets: flag("SHOW_GRAND_RESETS"),
    showMarry: flag("SHOW_MARRY"),
    showVipStatus: flag("SHOW_VIP_STATUS"),
  });
}
/** The /charinfo lines (MSG238..MSG243) in the ini's order: resets, grand resets, marriage, VIP. */
export function charInfoLines(
  s: CharInfoSettings,
  messages: Messages,
  who: { resets: number; grandResets: number; marryName: string; vipUntil: number },
  nowMs = Date.now(),
) {
  const lines: string[] = [];
  if (s.showResets) lines.push(messages.text(238, who.resets));
  if (s.showGrandResets) lines.push(messages.text(239, who.grandResets));
  if (s.showMarry) lines.push(who.marryName ? messages.text(240, who.marryName) : messages.text(241));
  if (s.showVipStatus)
    lines.push(vipActive(who.vipUntil, nowMs) ? messages.text(242, vipDate(who.vipUntil)) : messages.text(243));
  return lines;
}
