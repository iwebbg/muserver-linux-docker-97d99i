import type { Messages } from "./config/messages.ts";
/** DTData/Commands.ini [MarryCommand] (the part /marry and /accept use), from MU_MARRY_COMMAND_*. */
export interface MarrySettings {
  readonly enabled: boolean;
  readonly minLevel: number;
  readonly price: number;
  readonly map: number;
  readonly husbandX: number;
  readonly husbandY: number;
  readonly wifeX: number;
  readonly wifeY: number;
  readonly requireHeart: boolean;
  readonly onlyForVips: boolean;
  readonly allowOnlineMarry: boolean;
  readonly allowTraceMarry: boolean;
  readonly blockedTraceMaps: readonly number[];
  readonly traceCooldown: number;
}
function blockedMaps(text: string) {
  const parts = text
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.some((p) => !/^\d{1,3}$/.test(p) || Number(p) > 255))
    throw Error("Invalid MU_MARRY_COMMAND_BLOCKED_TRACE_MAPS");
  return Object.freeze([...new Set(parts.map(Number))]);
}
export function readMarrySettings(env: NodeJS.ProcessEnv = {}): MarrySettings {
  const integer = (suffix: string, fallback: number, minimum: number, maximum: number) => {
    const name = `MU_MARRY_COMMAND_${suffix}`,
      value = env[name] ?? String(fallback);
    if (!/^\d+$/.test(value) || !(Number(value) >= minimum && Number(value) <= maximum)) throw Error(`Invalid ${name}`);
    return Number(value);
  };
  const flag = (suffix: string, fallback: number) => integer(suffix, fallback, 0, 1) === 1;
  return Object.freeze({
    enabled: flag("ENABLED", 1),
    minLevel: integer("MIN_LEVEL", 100, 1, 400),
    price: integer("PRICE", 10000, 0, 2000000000),
    map: integer("MAP", 2, 0, 255),
    husbandX: integer("HUSBAND_X", 209, 0, 255),
    husbandY: integer("HUSBAND_Y", 16, 0, 255),
    wifeX: integer("WIFE_X", 210, 0, 255),
    wifeY: integer("WIFE_Y", 16, 0, 255),
    requireHeart: flag("REQUIRE_HEART", 1),
    onlyForVips: flag("ONLY_FOR_VIPS", 0),
    allowOnlineMarry: flag("ALLOW_ONLINE_MARRY", 1),
    allowTraceMarry: flag("ALLOW_TRACE_MARRY", 1),
    blockedTraceMaps: blockedMaps(env.MU_MARRY_COMMAND_BLOCKED_TRACE_MAPS ?? ""),
    traceCooldown: integer("TRACE_COOLDOWN", 5, 0, 86400),
  });
}
export interface MarryParty {
  readonly name: string;
  readonly heroClass: number;
  readonly level: number;
  readonly money: number;
  readonly map: number;
  readonly x: number;
  readonly y: number;
  readonly married: boolean;
  readonly heart: boolean;
}
/** Elves (classes 32/33) are the wife, every other class the husband (assumption: the source is in a closed DLL). */
export const isWife = (heroClass: number) => heroClass >> 4 === 2;
/** The Heart of Love: item 14/11 with item level 3 (event items share 14/11; assumption, not read from a table). */
export function hasHeartOfLove(inventoryHex: string) {
  const bytes = Buffer.from(inventoryHex, "hex");
  for (let slot = 0; slot < 76; slot++) {
    const b = slot * 10;
    if (b + 10 > bytes.length) break;
    if ((bytes[b]! | ((bytes[b + 7]! & 128) << 1)) === 459 && ((bytes[b + 1]! >> 3) & 15) === 3) return true;
  }
  return false;
}
/** The first refusal text for `self` proposing to / accepting `mate`, or null when every rule holds. The texts follow
 * Messages.ini MSG54..MSG69 (self first, then the partner, in the order of the source's checks as far as known). */
export function marryRefusal(self: MarryParty, mate: MarryParty, s: MarrySettings, messages: Messages): string | null {
  const wife = (p: MarryParty) => isWife(p.heroClass),
    spot = (p: MarryParty) => (wife(p) ? ([s.wifeX, s.wifeY] as const) : ([s.husbandX, s.husbandY] as const)),
    at = (p: MarryParty) => p.map === s.map && p.x === spot(p)[0] && p.y === spot(p)[1],
    // "Your husband/wife": the partner's role.
    partner = (husband: number, wifeId: number) => messages.text(wife(mate) ? wifeId : husband);
  if (self.level < s.minLevel) return messages.text(64, s.minLevel);
  if (self.money < s.price) return messages.text(61, s.price);
  if (self.married) return messages.text(54);
  if (mate.married) return messages.text(55);
  if (wife(self) === wife(mate)) return messages.text(57);
  if (s.requireHeart && !self.heart) return messages.text(58);
  if (s.requireHeart && !mate.heart) return partner(59, 60);
  if (mate.money < s.price) return partner(62, 63);
  if (mate.level < s.minLevel) return partner(65, 66);
  if (!at(self)) return messages.text(67, ...spot(self));
  if (!at(mate)) return messages.text(wife(mate) ? 69 : 68, ...spot(mate));
  return null;
}
