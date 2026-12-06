/** DTData/Common.ini [GameServer] ConnectNotice and [GMNotice] Enable, from MU_CONNECT_NOTICE and MU_GM_NOTICE_ENABLED. */
export interface EntryNotices {
  readonly connectNotice: string;
  readonly gmLoginNotice: boolean;
  readonly vipHint: boolean;
}
/** MU_MAX_ONLINE: 0 = unlimited, else 1..100000 logged-in connections. */
export function readMaxOnline(env: NodeJS.ProcessEnv = {}) {
  const value = env.MU_MAX_ONLINE ?? "100";
  if (!/^\d{1,6}$/.test(value) || Number(value) > 100000) throw Error("Invalid MU_MAX_ONLINE");
  return Number(value);
}
/** MU_MAX_ZEN_IN_VAULT (the same setting the DataServer enforces). */
export function readVaultMaxZen(env: NodeJS.ProcessEnv = {}) {
  const value = env.MU_MAX_ZEN_IN_VAULT ?? "100000000";
  if (!/^\d{1,10}$/.test(value) || Number(value) < 1 || Number(value) > 2000000000)
    throw Error("Invalid MU_MAX_ZEN_IN_VAULT");
  return Number(value);
}
/** MU_ALLOW_KILLERS_TO_MOVE / MU_ALLOW_KILLERS_TO_USE_SHOPS (Common.ini [Other]), both default 0. */
export function readKillerRules(env: NodeJS.ProcessEnv = {}) {
  const flag = (name: string) => {
    const value = env[name] ?? "0";
    if (value !== "0" && value !== "1") throw Error(`Invalid ${name}`);
    return value === "1";
  };
  return Object.freeze({ move: flag("MU_ALLOW_KILLERS_TO_MOVE"), shops: flag("MU_ALLOW_KILLERS_TO_USE_SHOPS") });
}
export function readEntryNotices(env: NodeJS.ProcessEnv = {}): EntryNotices {
  const text = env.MU_CONNECT_NOTICE ?? "",
    flag = (name: string) => {
      const value = env[name] ?? "1";
      if (value !== "0" && value !== "1") throw Error(`Invalid ${name}`);
      return value === "1";
    };
  if (!/^[\x20-\x7e]{0,100}$/.test(text)) throw Error("Invalid MU_CONNECT_NOTICE");
  return Object.freeze({
    connectNotice: text,
    gmLoginNotice: flag("MU_GM_NOTICE_ENABLED"),
    vipHint: flag("MU_VIP_ENABLED"),
  });
}
