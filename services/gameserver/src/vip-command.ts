import type { Messages } from "./config/messages.ts";
/** An active VIP: the character's expiry (epoch seconds) is still ahead. */
export function vipActive(vipUntil: number | undefined, nowMs = Date.now()) {
  return Number.isInteger(vipUntil) && vipUntil! * 1000 > nowMs;
}
/** The %s of MSG222/232/233: dd.mm.yyyy hh:mm in server (UTC) time. The format is not confirmed against the binary. */
export function vipDate(seconds: number) {
  const d = new Date(seconds * 1000),
    p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getUTCDate())}.${p(d.getUTCMonth() + 1)}.${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}
/** Replies of the durable buy-vip: MSG220..229 (the refusals carry the missing value as `limit`; an active VIP
 * gets MSG221 and its expiry MSG222); the success adds MSG230 (bonus) and MSG232 (expiry) when there is a bonus. */
export function buyVipMessages(
  result: { ok: boolean; reason: string; limit: number | null; vipUntil: number },
  messages: Messages,
  bonusExp: number,
  days: number,
) {
  const need = () => {
    if (!Number.isSafeInteger(result.limit) || result.limit! < 0) throw Error("Invalid VIP limit");
    return result.limit!;
  };
  if (result.ok)
    return [
      days === 1 ? messages.text(228) : messages.text(229, days),
      ...(bonusExp > 0 ? [messages.text(230, bonusExp)] : []),
      messages.text(232, vipDate(result.vipUntil)),
    ];
  switch (result.reason) {
    case "disabled":
      return [messages.text(220)];
    case "already":
      return [messages.text(221), messages.text(222, vipDate(need()))];
    case "level":
      return [messages.text(223, need())];
    case "money":
      return [messages.text(224, need())];
    case "credits":
      return [messages.text(225, need())];
    case "resets":
      return [messages.text(226, need())];
    case "grand_resets":
      return [messages.text(227, need())];
    default:
      throw Error("Invalid buy-vip reason");
  }
}
/** MU_VIP_DURATION_DAYS (1..3650, default 7), the figure of the "purchased for N days" text. */
export function readVipDuration(env: NodeJS.ProcessEnv = {}) {
  const value = env.MU_VIP_DURATION_DAYS ?? "7";
  if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 3650) throw Error("Invalid MU_VIP_DURATION_DAYS");
  return Number(value);
}
