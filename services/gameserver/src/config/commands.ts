export interface CommandSyntax {
  readonly vault: string;
  readonly add: readonly [string, string, string, string];
  readonly reset: string;
  readonly grandReset: string;
  readonly pkClear: string;
  readonly time: string;
  readonly move: string;
  readonly online: string;
  readonly clearInventory: string;
  readonly post: string;
  readonly buy: string;
  readonly sell: string;
  readonly banPost: string;
  readonly unbanPost: string;
  readonly moveAll: string;
  readonly gmove: string;
  readonly marry: string;
  readonly accept: string;
  readonly buyVip: string;
  readonly exit: string;
  readonly unbanChar: string;
  readonly banChar: string;
  readonly traceMarry: string;
  readonly marryStatus: string;
  readonly divorce: string;
  readonly charInfo: string;
  readonly resetSkills: string;
  readonly drop: string;
  readonly reload: string;
  readonly evo: string;
  readonly setLevel: string;
  readonly setZen: string;
}
/** DarksTeam Syntax fields through .env. Missing/blank text keeps source defaults;
 * numeric Enable fields remain validated by their owning DataServer policy. */
export function readCommandSyntax(env: NodeJS.ProcessEnv = {}): CommandSyntax {
  const syntax = (name: string, fallback: string) => {
    const value = env[name];
    if (value === undefined || /^ *$/.test(value)) return fallback;
    if (!/^\/[A-Za-z][A-Za-z0-9_]{0,23} *$/.test(value)) throw Error(`Invalid ${name}`);
    return value.replace(/ +$/, "");
  };
  const result = {
    vault: syntax("MU_VAULT_COMMAND_SYNTAX", "/vault"),
    add: [
      syntax("MU_ADD_STR_SYNTAX", "/addstr"),
      syntax("MU_ADD_AGI_SYNTAX", "/addagi"),
      syntax("MU_ADD_VIT_SYNTAX", "/addvit"),
      syntax("MU_ADD_ENE_SYNTAX", "/addene"),
    ] as const,
    reset: syntax("MU_RESET_COMMAND_SYNTAX", "/reset"),
    grandReset: syntax("MU_GRAND_RESET_COMMAND_SYNTAX", "/grandreset"),
    pkClear: syntax("MU_PK_CLEAR_COMMAND_SYNTAX", "/pkclear"),
    time: syntax("MU_TIME_COMMAND_SYNTAX", "/time"),
    move: syntax("MU_MOVE_COMMAND_SYNTAX", "/move"),
    online: syntax("MU_ONLINE_COMMAND_SYNTAX", "/online"),
    clearInventory: syntax("MU_CLEAR_INVENTORY_COMMAND_SYNTAX", "/clearinventory"),
    post: syntax("MU_POST_COMMAND_SYNTAX", "/post"),
    buy: syntax("MU_BUY_COMMAND_SYNTAX", "/buy"),
    sell: syntax("MU_SELL_COMMAND_SYNTAX", "/sell"),
    banPost: syntax("MU_BANPOST_COMMAND_SYNTAX", "/banpost"),
    unbanPost: syntax("MU_UNBANPOST_COMMAND_SYNTAX", "/unbanpost"),
    buyVip: syntax("MU_BUYVIP_COMMAND_SYNTAX", "/buyvip"),
    exit: syntax("MU_EXIT_COMMAND_SYNTAX", "/exit"),
    unbanChar: syntax("MU_UNBANCHAR_COMMAND_SYNTAX", "/unbanchar"),
    banChar: syntax("MU_BANCHAR_COMMAND_SYNTAX", "/banchar"),
    traceMarry: syntax("MU_MARRY_TRACE_SYNTAX", "/tracemarry"),
    marryStatus: syntax("MU_MARRY_STATUS_SYNTAX", "/marrystatus"),
    divorce: syntax("MU_MARRY_DIVORCE_SYNTAX", "/divorce"),
    charInfo: syntax("MU_CHARINFO_COMMAND_SYNTAX", "/charinfo"),
    resetSkills: syntax("MU_RESETSKILLS_COMMAND_SYNTAX", "/resetskills"),
    drop: syntax("MU_DROP_COMMAND_SYNTAX", "/drop"),
    reload: syntax("MU_RELOAD_COMMAND_SYNTAX", "/reload"),
    evo: syntax("MU_EVO_COMMAND_SYNTAX", "/evo"),
    setLevel: syntax("MU_SETLEVEL_COMMAND_SYNTAX", "/setlevel"),
    setZen: syntax("MU_SETZEN_COMMAND_SYNTAX", "/setzen"),
    moveAll: syntax("MU_MOVEALL_COMMAND_SYNTAX", "/moveall"),
    gmove: syntax("MU_GMOVE_COMMAND_SYNTAX", "/gmove"),
    marry: syntax("MU_MARRY_COMMAND_SYNTAX", "/marry"),
    accept: syntax("MU_MARRY_ACCEPT_SYNTAX", "/accept"),
  };
  const names = [
    result.vault,
    ...result.add,
    result.reset,
    result.grandReset,
    result.pkClear,
    result.time,
    result.move,
    result.online,
    result.clearInventory,
    result.post,
    result.buy,
    result.sell,
    result.banPost,
    result.unbanPost,
    result.buyVip,
    result.exit,
    result.unbanChar,
    result.banChar,
    result.traceMarry,
    result.marryStatus,
    result.divorce,
    result.charInfo,
    result.resetSkills,
    result.drop,
    result.reload,
    result.evo,
    result.setLevel,
    result.setZen,
    result.moveAll,
    result.gmove,
    result.marry,
    result.accept,
  ].map((name) => name.toLowerCase());
  if (new Set(names).size !== names.length) throw Error("Duplicate command syntax");
  return Object.freeze({ ...result, add: Object.freeze(result.add) });
}
