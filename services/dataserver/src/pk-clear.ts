import type { PkClearSettings } from "./config/pk-clear.ts";
export const pkClearFields = ["Money", "PkLevel", "PkCount", "PkTime"] as const;
export interface PkClearHero {
  cLevel: number;
  Money: number;
  PkLevel: number;
  PkCount: number | null;
  PkTime: number | null;
  CtlCode: number;
  IsVip: number;
  VipExpirationTime: number;
}
/** Source neutral PK3/0/0 and PKClearCommand formulas. CharacterNotKiller and
 * count-factor floor1 follow the website's PreviewCharacterPkClear/PkClearPriceMode. */
export function clearPk(hero: PkClearHero, policy: PkClearSettings, now: number) {
  const integer = (n: number, min: number, max: number) => Number.isInteger(n) && n >= min && n <= max;
  if (
    !integer(hero.cLevel, 1, 400) ||
    !integer(hero.Money, 0, 2000000000) ||
    !integer(hero.PkLevel, 0, 6) ||
    [hero.PkCount, hero.PkTime].some((n) => n !== null && !integer(n, -2147483648, 2147483647)) ||
    !integer(hero.CtlCode, 0, 255) ||
    !integer(hero.IsVip, 0, 1) ||
    !integer(hero.VipExpirationTime, 0, 2147483647) ||
    !Number.isFinite(now)
  )
    throw Error("Invalid PK clear state");
  const state = { Money: hero.Money, PkLevel: hero.PkLevel, PkCount: hero.PkCount, PkTime: hero.PkTime },
    price =
      policy.price *
      (policy.zenFormula === 1 ? hero.PkLevel : policy.zenFormula === 2 ? Math.max(1, hero.PkCount ?? 0) : 1),
    reason = !policy.enabled
      ? "disabled"
      : hero.cLevel < policy.minLevel
        ? "level"
        : policy.onlyGm && (hero.CtlCode & 8) === 0
          ? "gm"
          : policy.onlyVip && (hero.IsVip !== 1 || hero.VipExpirationTime <= now)
            ? "vip"
            : hero.PkLevel <= 3
              ? "no_kills"
              : !Number.isSafeInteger(price) || price > 2000000000
                ? "price_limit"
                : hero.Money < price
                  ? "money"
                  : "cleared";
  const limit = reason === "level" ? policy.minLevel : reason === "money" ? price : null;
  if (reason !== "cleared") return { ok: false, reason, limit, ...state };
  return { ok: true, reason, Money: hero.Money - price, PkLevel: 3, PkCount: 0, PkTime: 0 };
}
