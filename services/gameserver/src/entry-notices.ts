/** DTData/Common.ini [GameServer] ConnectNotice and [GMNotice] Enable, from MU_CONNECT_NOTICE and MU_GM_NOTICE_ENABLED. */
export interface EntryNotices {
  readonly connectNotice: string;
  readonly gmLoginNotice: boolean;
  readonly vipHint: boolean;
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
