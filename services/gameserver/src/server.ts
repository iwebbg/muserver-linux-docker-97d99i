import { learnedSkillId, scrollFingerprint } from "./skills/learning.ts";
import { scrollReply } from "./scroll.ts";
import { spellAttack } from "./spell-combat.ts";
import { spellVitals } from "./spell-cost.ts";
import { skillFingerprint } from "./skills/definitions.ts";
import type { SpellCost } from "./pve-combat.ts";
import { ordinaryDeathItem } from "./death-item.ts";
import { ordinaryDeathPenalty } from "./death-penalty.ts";
import { validateGround, dropResult, pickupRefused, pickupResult } from "./ground.ts";
import { restVitals, restPackets, restRecoveryReply } from "./rest-recovery.ts";
import { readPotionSettings, type PotionSettings } from "./config/potions.ts";
import { potionReply, potionRefused, potionRecoveryReply } from "./potion.ts";
import { maximumAbility, regenerateMana, manaRegenerationPacket } from "./mana-regeneration.ts";
import { statAllocation, statAllocationReply } from "./stat-allocation.ts";
import { normalAttack } from "./normal-combat.ts";
import type { Monster } from "./monsters.ts";
import type { ReceivedHit } from "./monster-combat.ts";
import {
  combatCostReply,
  experienceReply,
  receivedDamageReply,
  respawnReply,
  manaRegenerationReply,
} from "./combat-replies.ts";
import type { CombatCost, ExperienceAward } from "./pve-combat.ts";
import { isPartyRosterRequest, parsePartyAnswer, parsePartyRemove, parsePartyRequest } from "./party-packets.ts";
import { pkClearMessage, validatePkClearReply } from "./pk-clear.ts";
import { resetCommand, resetCommandMessage, validateResetReply } from "./reset-command.ts";
import { readCommandSyntax, type CommandSyntax } from "./config/commands.ts";
import { statCommand, statCommandMessage, statNames, statReplyFields, validateStatReply } from "./stat-command.ts";
import { relayChat, relayWhisper } from "./chat.ts";
import type { TradeSettlement } from "./trade-service.ts";
import {
  isTradeCancel,
  parseTradeAnswer,
  parseTradeMoney,
  parseTradeReady,
  parseTradeRequest,
} from "./trade-packets.ts";
import type { MoveDestination } from "./config/move-system.ts";
import { bareCommand, readFixedCommand, textCommand, type FixedCommandSettings } from "./fixed-command.ts";
import { parseGmove, parseMoveAll, type GmDestination } from "./gm-move.ts";
import { newsRotation, type NewsSystem } from "./config/news.ts";
import { afkCheck, type AntiAfkSettings } from "./config/anti-afk.ts";
import { readEntryNotices, type EntryNotices } from "./entry-notices.ts";
import { readExitSettings, type ExitSettings } from "./exit-command.ts";
import { charInfoLines, readCharInfoSettings, type CharInfoSettings } from "./charinfo-command.ts";
import {
  hasHeartOfLove,
  isWife,
  marryRefusal,
  readMarrySettings,
  type MarryParty,
  type MarrySettings,
} from "./marry-command.ts";
import {
  broadcastPacket,
  broadcastTextLimit,
  postDelayMessage,
  readBroadcastCommand,
  type BroadcastCommandSettings,
} from "./post-command.ts";
import { GameMasters, parseGmSystem } from "./config/gm-system.ts";
import { moveCell, moveChargeMessage, moveCommand, moveRefusal } from "./move-command.ts";
import { readTimeCommandSettings, timeCommand, timeCommandMessage, type TimeCommandSettings } from "./time-command.ts";
import { readMessagesSync, type Messages } from "./config/messages.ts";
import { commandText, vaultCommand, commandNotice, vaultCommandMessage } from "./vault-command.ts";
import { repairResult, repairedDurability } from "./repair-packets.ts";
import {
  validateVault,
  vaultOpenPackets,
  vaultMovePackets,
  vaultClosed,
  vaultLock,
  vaultMoneyPackets,
  vaultMoneyRefused,
  type VaultSnapshot,
} from "./vault-packets.ts";
import { inventoryStackPackets } from "./inventory-stack-packets.ts";
import { shopTalk, shopItems, purchaseResult, saleResult, moneyResult, quantityResult } from "./shop-packets.ts";
import { inventoryMoveResult, equipmentChange } from "./character-packets.ts";
import { log } from "./logger.ts";
import { createServer, type Socket } from "node:net";
import { randomUUID, createHash } from "node:crypto";
import {
  GameFramer,
  encodeServerC3,
  decodePacket,
  loginFields,
  greeting,
  loginResult,
  type GameProfile,
} from "./protocol.ts";
import {
  characterList,
  createResult,
  mapEntry,
  inventory,
  skills,
  options,
  validateHero,
  type Hero,
} from "./character-packets.ts";
import { World, type Actor } from "./world.ts";
import { maximumPackets, wingBonus, withWingBonus } from "./wing-bonus.ts";
import { GM_DROP_SOURCE, parseGmDrop } from "./drop-command.ts";
import type { NpcBuffer } from "./config/npc-buffers.ts";
import { NPC_BUFFER_TEXTS, npcBufferRefusal } from "./npc-buffer.ts";
import { buyVipMessages, vipActive, vipDate } from "./vip-command.ts";
export interface AuthReply {
  result: number;
  account?: string;
  token?: string;
  ttlMs?: number;
}
export function createGameServer(
  profile: GameProfile,
  authUrl: string,
  secret: string,
  serverName = "MU97d",
  characters?: {
    url: string;
    world: World;
    commandSyntax?: CommandSyntax;
    messages?: Messages;
    timeCommand?: TimeCommandSettings;
    moveSystem?: ReadonlyMap<string, MoveDestination>;
    gameMasters?: GameMasters;
    onlineCommand?: FixedCommandSettings;
    /** MU_VIP_DURATION_DAYS (only the success text uses it; the DataServer owns the real value). */
    vipSettings?: { durationDays: number };
    clearInventoryCommand?: FixedCommandSettings;
    resetSkillsCommand?: FixedCommandSettings;
    evoCommand?: FixedCommandSettings;
    postCommand?: BroadcastCommandSettings;
    buyCommand?: BroadcastCommandSettings;
    sellCommand?: BroadcastCommandSettings;
    banPostEnabled?: boolean;
    dropEnabled?: boolean;
    reloadEnabled?: boolean;
    setLevelEnabled?: boolean;
    setZenEnabled?: boolean;
    unbanPostEnabled?: boolean;
    banCharEnabled?: boolean;
    unbanCharEnabled?: boolean;
    moveAllEnabled?: boolean;
    marryCommand?: MarrySettings;
    charInfo?: CharInfoSettings;
    exitCommand?: ExitSettings;
    entryNotices?: EntryNotices;
    /** Most logged-in connections (0 = no limit). */
    maxOnline?: number;
    potions?: PotionSettings;
    allowKillers?: { move: boolean; shops: boolean };
    /** MU_MAX_ZEN_IN_VAULT (the DataServer owns the real limit; this validates its replies). */
    vaultMaxZen?: number;
    news?: NewsSystem;
    antiAfk?: AntiAfkSettings;
    /** Test hook: the wall clock the EventManager follows. */
    eventClock?: () => Date;
    /** Test hook: milliseconds between AFK checks instead of checkMinutes. */
    afkIntervalMs?: number;
    /** Test hook: milliseconds between news sections instead of repeatMinutes. */
    newsIntervalMs?: number;
    gmoveEnabled?: boolean;
  },
) {
  if (secret.length < 32 || !/^http:\/\//.test(authUrl)) throw Error("Invalid internal AuthServer configuration");
  const commandSyntax = characters?.commandSyntax ?? readCommandSyntax(),
    messages = characters?.messages ?? readMessagesSync(),
    timeSettings = characters?.timeCommand ?? readTimeCommandSettings(),
    moveTable = characters?.moveSystem ?? new Map<string, MoveDestination>(),
    clearSettings =
      characters?.clearInventoryCommand ??
      readFixedCommand({}, "MU_CLEAR_INVENTORY_COMMAND", { minLevel: 1, price: 100000 }),
    evoSettings = characters?.evoCommand ?? readFixedCommand({}, "MU_EVO_COMMAND", { minLevel: 150, price: 100000 }),
    resetSkillsSettings =
      characters?.resetSkillsCommand ??
      readFixedCommand({}, "MU_RESETSKILLS_COMMAND", { minLevel: 1, price: 10000000 }),
    postSettings =
      characters?.postCommand ??
      readBroadcastCommand({}, "MU_POST_COMMAND", { minLevel: 50, price: 100000, color: 0 }, true),
    buySettings =
      characters?.buyCommand ??
      readBroadcastCommand({}, "MU_BUY_COMMAND", { minLevel: 50, price: 100000, color: 2 }, false),
    sellSettings =
      characters?.sellCommand ??
      readBroadcastCommand({}, "MU_SELL_COMMAND", { minLevel: 50, price: 100000, color: 1 }, false),
    banPostEnabled = characters?.banPostEnabled ?? true,
    dropEnabled = characters?.dropEnabled ?? true,
    reloadEnabled = characters?.reloadEnabled ?? true,
    setLevelEnabled = characters?.setLevelEnabled ?? true,
    setZenEnabled = characters?.setZenEnabled ?? true,
    unbanPostEnabled = characters?.unbanPostEnabled ?? true,
    banCharEnabled = characters?.banCharEnabled ?? true,
    unbanCharEnabled = characters?.unbanCharEnabled ?? true,
    moveAllEnabled = characters?.moveAllEnabled ?? true,
    entryNoticeSettings = characters?.entryNotices ?? { connectNotice: "", gmLoginNotice: false, vipHint: false },
    maxOnline = characters?.maxOnline ?? 0,
    potionSettings = characters?.potions ?? readPotionSettings(),
    allowKillers = characters?.allowKillers ?? { move: false, shops: false },
    vaultMaxZen = characters?.vaultMaxZen ?? 100000000,
    authenticated = new Set<string>(),
    exitSettings = characters?.exitCommand ?? readExitSettings(),
    charInfoSettings = characters?.charInfo ?? readCharInfoSettings(),
    traceReady = new WeakMap<Actor, number>(),
    marrySettings = characters?.marryCommand ?? readMarrySettings(),
    /** Pending /marry proposals by the invited player: the proposer and the answer deadline (10 s). */
    marriages = new Map<Actor, { from: Actor; until: number }>(),
    gmoveEnabled = characters?.gmoveEnabled ?? true,
    gameMasters = characters?.gameMasters ?? parseGmSystem({ enabled: 1, gameMasters: [] }),
    vipSettings = characters?.vipSettings ?? { durationDays: 7 },
    onlineSettings =
      characters?.onlineCommand ?? readFixedCommand({}, "MU_ONLINE_COMMAND", { minLevel: 1, price: 100000 });
  let gmDropGeneration = 0;
  const isGm = (target: Actor) => (target.hero.CtlCode & 8) !== 0 || gameMasters.isGameMaster(target.hero.Name);
  const broadcasts = [
    {
      name: "post",
      syntax: commandSyntax.post,
      fallback: "/post",
      settings: postSettings,
      ids: { disabled: 1, usage: 2, level: 3, money: 4, gm: 5, resets: 6, banned: 7, credits: 8 },
    },
    {
      name: "buy",
      syntax: commandSyntax.buy,
      fallback: "/buy",
      settings: buySettings,
      ids: { disabled: 85, usage: 86, level: 87, money: 88, gm: 89, resets: 90, banned: 0, credits: 91 },
    },
    {
      name: "sell",
      syntax: commandSyntax.sell,
      fallback: "/sell",
      settings: sellSettings,
      ids: { disabled: 92, usage: 93, level: 94, money: 95, gm: 96, resets: 97, banned: 0, credits: 98 },
    },
  ];
  const owner = randomUUID();
  const clients = new Map<Socket, { tail: Promise<void>; release: () => Promise<void> }>();
  const slots = new Set<number>();
  let closing = false;
  const worldTimer = characters ? setInterval(() => characters.world.tick(), 50) : undefined;
  worldTimer?.unref();
  const api = async (path: string, input: unknown) => {
    const response = await fetch(new URL(path, authUrl), {
      method: "POST",
      headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(2500),
    });
    if (!response.ok) {
      log("error", "auth_request_failed", { operation: path.slice(1), status: response.status });
      throw Error("Authentication unavailable");
    }
    return response.json();
  };
  const data = async (path: string, input: unknown) => {
    if (!characters) throw Error("Character service unavailable");
    const response = await fetch(new URL("/characters/" + path, characters.url), {
      method: "POST",
      headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(2500),
    });
    if (!response.ok) {
      log("error", "data_request_failed", { operation: path, status: response.status });
      throw Error("Character request rejected");
    }
    return response.json();
  };
  const ready = characters ? characters.world.ground.start(data, owner) : Promise.resolve();
  void ready.catch(() => log("error", "ground_owner_unavailable"));
  const news = characters?.news,
    nextNews = news?.enabled ? newsRotation(news) : null,
    newsTimer = nextNews
      ? setInterval(
          () => {
            for (const line of nextNews())
              for (const other of characters!.world.actors.values()) other.send(commandNotice(line));
          },
          characters?.newsIntervalMs ?? news!.repeatMinutes * 60000,
        )
      : undefined;
  newsTimer?.unref();
  const eventTimer = characters?.world.events.settings.managerEnabled
    ? setInterval(() => {
        const w = characters!.world,
          say = (id: number, ...args: number[]) => {
            const line = commandNotice(messages.text(id, ...args));
            for (const other of w.actors.values()) other.send(line);
          };
        for (const change of w.events.tick(characters!.eventClock?.() ?? new Date())) {
          if (change.kind === "partyBonus") {
            if (change.phase === "end") say(303);
            else {
              say(301);
              say(302, w.events.partyBonus);
            }
          } else if (change.kind === "happyHour") {
            if (change.phase === "end") say(299);
            else {
              say(297);
              say(
                298,
                w.gameplay.experienceRate + w.events.expBonus,
                Math.min(100, w.gameplay.itemDropPercent + w.events.dropBonus),
              );
            }
          }
        }
      }, 1000)
    : undefined;
  eventTimer?.unref();
  const server = createServer((socket) => {
    if (closing || clients.size >= 256) {
      socket.destroy();
      return;
    }
    let id = 4800;
    while (slots.has(id)) id++;
    slots.add(id);
    const connection = randomUUID(),
      framer = new GameFramer();
    log("debug", "connection_opened", { connection });
    let sequence = 0,
      attempts = 0,
      pending = 0,
      closed = false,
      accepting = true,
      lease: { account: string; owner: string; connection: string; token: string } | null = null,
      renewing = false;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    let lastPostAt = 0;
    let inventoryRevision = 0;
    let outgoingSequence = 0;
    let conversation: { merchant: number; expires: number } | null = null;
    let vault: VaultSnapshot | null = null;
    let warehouseMoney: number | null = null;
    /** performance.now() after which the next healing (0) / mana (1) potion may be used (Common.ini UsageDelay). */
    const potionReadyAt: [number, number] = [0, 0];
    let actor: Actor | null = null,
      listed = new Set<string>(),
      scheduledRevision = 0,
      saving = Promise.resolve(),
      releasing: Promise<void> | null = null;
    /** A fixed-price command (/online, /post, ...): the fenced DataServer `command-charge` checks the level, resets and
     * credits thresholds and debits the price once. Returns the reply when the price was paid; a refusal is answered here
     * with the command's DarksTeam texts (the limit fills their %d), a stale or closed connection returns null. */
    const fixedCharge = async (
      current: Actor,
      command: string,
      rule: Pick<FixedCommandSettings, "price" | "minLevel" | "minResets" | "requiredCredits" | "onlyForVips">,
      texts: {
        level: number;
        money: number;
        resets?: number;
        grand_resets?: number;
        credits?: number;
        banned?: number;
      },
      operation = "command-charge",
      { minGrandResets = 0, vipText = 234, ...extra }: { postBan?: 1; minGrandResets?: number; vipText?: number } = {},
    ) => {
      characters?.world.sync(current);
      const request = {
        ...lease,
        name: current.hero.Name,
        epoch: current.epoch,
        request: randomUUID(),
        revision: inventoryRevision,
        inventoryHash: createHash("sha256").update(Buffer.from(current.hero.Inventory, "hex")).digest("hex"),
        command,
        price: rule.price,
        minLevel: rule.minLevel,
        minResets: rule.minResets,
        minGrandResets,
        minCredits: rule.requiredCredits,
        vipOnly: rule.onlyForVips ? 1 : 0,
        ...extra,
      };
      let result;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          result = await data(operation, request);
          break;
        } catch (error) {
          if (attempt === 1 || closed || closing) throw error;
        }
      }
      if (closed || closing || actor !== current) return null;
      if (
        typeof result?.ok !== "boolean" ||
        ((operation === "command-charge" || operation === "reset-skills" || operation === "evolve") &&
          result.Inventory !== current.hero.Inventory) ||
        result.revision !== inventoryRevision + (result.ok ? 1 : 0) ||
        !Number.isInteger(result.Money) ||
        result.Money < 0 ||
        result.Money !== current.hero.Money - (result.ok ? rule.price : 0)
      )
        throw Error("Invalid command charge reply");
      inventoryRevision = result.revision;
      if (!result.ok) {
        const id =
          result.reason === "vip"
            ? vipText
            : texts[result.reason as "level" | "money" | "resets" | "grand_resets" | "credits" | "banned"];
        if (id === undefined) throw Error("Invalid command charge refusal");
        if (result.reason === "banned" || result.reason === "vip") send(commandNotice(messages.text(id)));
        else if (!Number.isSafeInteger(result.limit) || result.limit < 0) throw Error("Invalid command charge refusal");
        else send(commandNotice(messages.text(id, result.limit)));
        return null;
      }
      if (result.Money !== current.hero.Money) send(moneyResult(result.Money));
      current.hero.Money = result.Money;
      return result as { Inventory: string };
    };
    let buffing = false;
    /** Talking to a buffer NPC (config/commands/NPCBuffers.json): conditions, "already buffed" check, fenced charge
     * of the price, then the effect. A second click while one is in flight is ignored. */
    const talkToBuffer = async (current: Actor, row: NpcBuffer) => {
      const world = characters?.world,
        combat = world?.combat;
      if (!world || !combat || buffing || !combat.npcBufferSupported(row.type)) return;
      const texts = NPC_BUFFER_TEXTS[row.type];
      buffing = true;
      try {
        world.sync(current);
        const refusal = npcBufferRefusal(row, {
          level: current.hero.cLevel,
          resets: current.resets ?? 0,
          grandResets: current.grandResets ?? 0,
          vip: vipActive(current.vipUntil),
        });
        if (refusal) {
          send(commandNotice(messages.text(refusal[0], ...(refusal[1] === undefined ? [] : [refusal[1]]))));
          return;
        }
        if (combat.npcBufferActive(current, row.type)) {
          send(commandNotice(messages.text(texts.already)));
          return;
        }
        if (current.hero.Life <= 0 || current.travel) return;
        const result = await fixedCharge(
          current,
          `npcbuffer${row.type}`,
          {
            price: row.price,
            minLevel: row.minLevel,
            minResets: row.minResets,
            requiredCredits: 0,
            onlyForVips: row.vipOnly === 1,
          },
          { level: 245, money: 251, resets: 247, grand_resets: 249 },
          "command-charge",
          { minGrandResets: row.minGrandResets, vipText: 244 },
        );
        if (!result || world.actors.get(current.id) !== current || current.hero.Life <= 0) return;
        if (combat.applyNpcBuffer(current, row.type)) send(commandNotice(messages.text(texts.done)));
      } finally {
        buffing = false;
      }
    };
    let saveTimer: ReturnType<typeof setInterval> | undefined;
    let afkTimer: ReturnType<typeof setInterval> | undefined;
    let afkActive = true;
    const send = (packet: Buffer) => {
      if (!socket.destroyed) {
        if (
          packet[0] === 0xc1 &&
          (packet[2] === 0x22 ||
            packet[2] === 0x19 ||
            packet[2] === 0x16 ||
            packet[2] === 0x24 ||
            packet[2] === 0x30 ||
            packet[2] === 0x1e ||
            packet[2] === 0x1c ||
            packet[2] === 0x36 ||
            (packet[2] === 0xf3 && packet[3] === 4))
        ) {
          packet = encodeServerC3(packet, outgoingSequence, profile);
          outgoingSequence = (outgoingSequence + 1) & 255;
        }
        if (socket.writableLength + packet.length > 131072) {
          socket.destroy();
          return;
        }
        socket.write(packet);
      }
    };
    const flush = () => {
      if (actor) characters?.world.sync(actor);
      if (!actor || !lease || actor.revision <= scheduledRevision) return saving;
      const snapshot = {
        ...lease,
        name: actor.hero.Name,
        epoch: actor.epoch,
        revision: actor.revision,
        map: actor.hero.MapNumber,
        x: actor.hero.MapPosX,
        y: actor.hero.MapPosY,
        direction: actor.hero.MapDir,
      };
      scheduledRevision = actor.revision;
      saving = saving.then(async () => {
        const result = await data("save", snapshot);
        if (result.ok !== true) throw Error("Character save rejected");
        log("debug", "position_saved", {
          connection,
          account: snapshot.account,
          character: snapshot.name,
          revision: snapshot.revision,
          map: snapshot.map,
          x: snapshot.x,
          y: snapshot.y,
        });
      });
      return saving;
    };
    const release = async () => {
      if (releasing) return releasing;
      if (!lease && !actor) return;
      releasing = (async () => {
        clearInterval(saveTimer);
        clearInterval(afkTimer);
        const current = actor;
        if (current) characters?.world.remove(current);
        try {
          await flush();
          if (current && lease) await data("leave", { ...lease, name: current.hero.Name, epoch: current.epoch });
        } catch {
          log("error", "disconnect_save_failed", {
            connection,
            account: lease?.account,
            character: current?.hero.Name,
          });
        }
        actor = null;
        conversation = null;
        vault = null;
        const old = lease;
        lease = null;
        if (old)
          try {
            await api("/release", old);
          } catch {
            log("warn", "session_release_failed", { connection, account: old.account });
          }
      })();
      await releasing;
    };
    const state = { tail: Promise.resolve(), release };
    const combatCost = async (current: Actor, cost: CombatCost) => {
      if (closed || closing || !lease || actor !== current) return false;
      const request = {
        ...lease,
        name: current.hero.Name,
        epoch: current.epoch,
        request: randomUUID(),
        revision: inventoryRevision,
        ...cost,
        inventoryHash: createHash("sha256").update(Buffer.from(current.hero.Inventory, "hex")).digest("hex"),
      };
      let result;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          result = await data("combat-cost", request);
          break;
        } catch (error) {
          if (attempt === 1 || closed || closing) throw error;
        }
      }
      if (closed || closing || actor !== current) return false;
      const { next, packets } = combatCostReply(current.hero, result, inventoryRevision, cost);
      current.hero.Inventory = next.Inventory;
      inventoryRevision = result.revision;
      for (const packet of packets) send(packet);
      return result.ok;
    };
    const tradeMove = async (current: Actor, move: Buffer) => {
      const trades = characters!.world.trades,
        from = move[3]!,
        to = move[9]!,
        source = move[4]!,
        destination = move[10]!,
        refuse = () => send(inventoryMoveResult(current.hero, 0, false)),
        matches = (bytes: Buffer) =>
          bytes.length === 10 &&
          bytes[0] === move[5] &&
          bytes[1] === move[6] &&
          bytes[2] === move[7] &&
          bytes[7] === move[8];
      if (!trades.isOpen(current)) return refuse();
      const reply = (cell: number, bytes: Buffer) =>
        send(Buffer.from([0xc1, 9, 0x24, 1, cell, bytes[0]!, bytes[1]!, bytes[2]!, bytes[7]!]));
      if (from === 0 && to === 1) {
        const held = Buffer.from(current.hero.Inventory, "hex").subarray(source * 10, source * 10 + 10);
        if (source < 12 || source > 75 || !matches(held)) return refuse();
        const stored = trades.offer(current, source, destination);
        return stored ? reply(destination, stored) : refuse();
      }
      if (from === 1 && to === 1) {
        const offer = trades.offered(current, source);
        if (!offer || !matches(offer.bytes)) return refuse();
        const stored = trades.shift(current, source, destination);
        return stored ? reply(destination, stored) : refuse();
      }
      if (from !== 1 || to !== 0) return refuse();
      const offer = trades.offered(current, source);
      if (!offer || !matches(offer.bytes) || destination < 12 || destination > 75) return refuse();
      if (destination !== offer.slot) {
        const bag = Buffer.from(current.hero.Inventory, "hex");
        if (bag.subarray(destination * 10, destination * 10 + 10).some((b) => b !== 255)) return refuse();
        const request = {
          ...lease,
          name: current.hero.Name,
          epoch: current.epoch,
          request: randomUUID(),
          revision: inventoryRevision,
          source: offer.slot,
          destination,
          item: move.subarray(5, 9).toString("hex"),
        };
        let result;
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            result = await data("move", request);
            break;
          } catch (error) {
            if (attempt === 1 || closed || closing) throw error;
          }
        }
        if (closed || closing || actor !== current) return;
        if (!result || typeof result.ok !== "boolean" || result.revision !== inventoryRevision + (result.ok ? 1 : 0))
          throw Error("Invalid trade withdrawal move");
        if (!result.ok || result.merge != null) return refuse();
        current.hero.Inventory = validateHero({ ...current.hero, Inventory: result.Inventory }).Inventory;
        inventoryRevision = result.revision;
      }
      if (!trades.withdraw(current, source)) return refuse();
      send(inventoryMoveResult(current.hero, destination, true));
    };
    const tradeLease = (current: Actor) => ({
      ...lease!,
      name: current.hero.Name,
      epoch: current.epoch,
      revision: inventoryRevision,
      inventoryHash: createHash("sha256").update(Buffer.from(current.hero.Inventory, "hex")).digest("hex"),
    });
    const tradeApply = (current: Actor, side: { Inventory: string; Money: number; revision: number }) => {
      if (closed || closing || actor !== current) return;
      current.hero = validateHero({ ...current.hero, Inventory: side.Inventory, Money: side.Money });
      inventoryRevision = side.revision;
    };
    const tradeSettle = async (current: Actor, settlement: TradeSettlement): Promise<1 | 2> => {
      if (closed || closing || !lease || actor !== current) return 2;
      const mine = settlement.a.actor === current ? settlement.a : settlement.b,
        peer = mine === settlement.a ? settlement.b : settlement.a,
        mineLease = tradeLease(current),
        peerLease = peer.actor.tradeLease?.();
      if (!peerLease) return 2;
      const party = (side: typeof mine, held: typeof mineLease) => ({
          ...held,
          money: side.money,
          offers: side.offers.map((o) => ({ slot: o.slot, item: o.bytes.toString("hex") })),
        }),
        request = {
          request: randomUUID(),
          a: mine === settlement.a ? party(mine, mineLease) : party(peer, peerLease),
          b: mine === settlement.a ? party(peer, peerLease) : party(mine, mineLease),
        };
      let result;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          result = await data("trade-settle", request);
          break;
        } catch {
          if (attempt === 1 || closed || closing) return 2;
        }
      }
      const sides = result?.ok === true ? [result.a, result.b] : [];
      if (
        result?.ok !== true ||
        sides.some(
          (side: any) =>
            typeof side?.Inventory !== "string" ||
            side.Inventory.length !== 1520 ||
            !Number.isInteger(side.Money) ||
            !Number.isInteger(side.revision),
        ) ||
        result.a.revision !== request.a.revision + 1 ||
        result.b.revision !== request.b.revision + 1
      )
        return 2;
      const [mineResult, peerResult] = mine === settlement.a ? [result.a, result.b] : [result.b, result.a];
      tradeApply(current, mineResult);
      peer.actor.tradeApply?.(peerResult);
      return 1;
    };
    const helperCost = async (current: Actor, cost: 1 | 3) => {
      if (closed || closing || !lease || actor !== current) return false;
      const request = {
        ...lease,
        name: current.hero.Name,
        epoch: current.epoch,
        request: randomUUID(),
        revision: inventoryRevision,
        life: current.hero.Life,
        cost,
        inventoryHash: createHash("sha256").update(Buffer.from(current.hero.Inventory, "hex")).digest("hex"),
      };
      let result;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          result = await data("helper-cost", request);
          break;
        } catch (error) {
          if (attempt === 1 || closed || closing) throw error;
        }
      }
      if (closed || closing || actor !== current) return false;
      const expected = result?.ok ? Math.fround(current.hero.Life - cost) : current.hero.Life;
      if (
        typeof result?.ok !== "boolean" ||
        result.Life !== expected ||
        result.Inventory !== current.hero.Inventory ||
        result.revision !== inventoryRevision + (result.ok ? 1 : 0)
      )
        throw Error("Invalid helper cost reply");
      inventoryRevision = result.revision;
      if (!result.ok) return false;
      current.hero = { ...current.hero, Life: result.Life };
      const refill = Buffer.from([0xc1, 7, 0x26, 0xff, 0, 0, 0]);
      refill.writeUInt16BE(Math.trunc(result.Life) & 65535, 4);
      send(refill);
      return true;
    };
    const healed = async (current: Actor, heal: number) => {
      if (closed || closing || !lease || actor !== current || !(current.hero.Life > 0)) return false;
      const request = {
        ...lease,
        name: current.hero.Name,
        epoch: current.epoch,
        request: randomUUID(),
        revision: inventoryRevision,
        life: current.hero.Life,
        heal,
        inventoryHash: createHash("sha256").update(Buffer.from(current.hero.Inventory, "hex")).digest("hex"),
      };
      let result;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          result = await data("life-heal", request);
          break;
        } catch (error) {
          if (attempt === 1 || closed || closing) throw error;
        }
      }
      if (closed || closing || actor !== current) return false;
      if (
        result?.ok !== true ||
        result.Life !== Math.min(withWingBonus(current.hero).MaxLife, Math.fround(current.hero.Life + heal)) ||
        result.Inventory !== current.hero.Inventory ||
        result.revision !== inventoryRevision + 1
      )
        throw Error("Invalid life heal reply");
      inventoryRevision = result.revision;
      current.hero = { ...current.hero, Life: result.Life };
      const refill = Buffer.from([0xc1, 7, 0x26, 0xff, 0, 0, 0]);
      refill.writeUInt16BE(Math.trunc(result.Life) & 65535, 4);
      send(refill);
      return true;
    };
    const spellCost = async (current: Actor, cost: SpellCost) => {
      if (closed || closing || !lease || actor !== current) return false;
      const skill = characters!.world.skillDefinition(cost.skill);
      if (!skill) return false;
      const ability = current.ability ?? 0,
        request = {
          ...lease,
          name: current.hero.Name,
          epoch: current.epoch,
          request: randomUUID(),
          revision: inventoryRevision,
          ...cost,
          ...(cost.heal !== undefined ? { life: current.hero.Life } : {}),
          skillHash: skillFingerprint(skill),
          ability,
          inventoryHash: createHash("sha256").update(Buffer.from(current.hero.Inventory, "hex")).digest("hex"),
        };
      let result;
      for (let attempt = 0; attempt < 2; attempt++)
        try {
          result = await data("spell-cost", request);
          break;
        } catch (error) {
          if (attempt === 1 || closed || closing) throw error;
        }
      if (closed || closing || actor !== current) return false;
      const expected = spellVitals(
          { ...current.hero, MagicList: characters!.world.magicList(current) },
          ability,
          skill,
        ),
        wear = combatCostReply(current.hero, result, inventoryRevision, { ammo: false, wear: cost.wear });
      const healed =
        cost.heal === undefined
          ? current.hero.Life
          : expected.ok
            ? Math.min(withWingBonus(current.hero).MaxLife, Math.fround(current.hero.Life + cost.heal))
            : current.hero.Life;
      if (
        result.ok !== expected.ok ||
        result.Mana !== expected.Mana ||
        result.Ability !== expected.Ability ||
        (cost.heal !== undefined && result.Life !== healed)
      )
        throw Error("Invalid spell resource reply");
      current.hero = { ...wear.next, Mana: result.Mana, Life: healed };
      if (cost.heal !== undefined && result.ok) {
        const refill = Buffer.from([0xc1, 7, 0x26, 0xff, 0, 0, 0]);
        refill.writeUInt16BE(Math.trunc(healed) & 65535, 4);
        send(refill);
      }
      current.ability = result.Ability;
      inventoryRevision = result.revision;
      for (const packet of wear.packets) send(packet);
      return result.ok;
    };
    const receiveDamage = async (current: Actor, hit: ReceivedHit) => {
      if (closed || closing || !lease || actor !== current) return false;
      const fatal = Math.max(0, Math.fround(Math.fround(current.hero.Life) - Math.fround(hit.damage))) === 0;
      const apply = async () => {
        if (closed || closing || !lease || actor !== current) return false;
        const request: any = {
          ...lease,
          name: current.hero.Name,
          epoch: current.epoch,
          request: randomUUID(),
          revision: inventoryRevision,
          ...hit,
          life: current.hero.Life,
          inventoryHash: createHash("sha256").update(Buffer.from(current.hero.Inventory, "hex")).digest("hex"),
        };
        const world = characters!.world,
          ground = world.ground;
        let dropReplies = true;
        let prepared: any, choice: ReturnType<typeof ordinaryDeathItem> | undefined;
        if (fatal) {
          world.sync(current);
          const merchant =
            conversation && conversation.expires > performance.now()
              ? world.merchant(current, conversation.merchant)
              : null;
          dropReplies = conversation === null || (!!merchant && merchant.shop !== 11);
          request.death = {
            map: current.hero.MapNumber,
            x: current.hero.MapPosX,
            y: current.hero.MapPosY,
            worldRevision: ground.revision,
            allowed:
              world.valid(current.hero.MapNumber, current.hero.MapPosX, current.hero.MapPosY) &&
              (conversation === null || (!!merchant && merchant.shop !== 11)),
            warehouseMoney,
            draws: [],
          };
          prepared = await data("prepare-death", request);
          if (closed || closing || actor !== current) return false;
          if (
            !prepared ||
            prepared.revision !== inventoryRevision ||
            prepared.worldRevision !== ground.revision ||
            prepared.hasSpace !== ground.hasSpace(current.hero.MapNumber) ||
            !Array.isArray(prepared.occupied) ||
            !Array.isArray(prepared.droppable) ||
            prepared.occupied.length > 76 ||
            prepared.droppable.length > 76 ||
            new Set(prepared.occupied).size !== prepared.occupied.length ||
            new Set(prepared.droppable).size !== prepared.droppable.length ||
            prepared.droppable.some((s: any) => !prepared.occupied.includes(s))
          )
            throw Error("Invalid death preparation");
          const injury = receivedDamageReply(
              current.hero,
              { ...prepared, revision: inventoryRevision + 1 },
              inventoryRevision,
              hit,
            ),
            bytes = Buffer.from(injury.next.Inventory, "hex"),
            occupied: number[] = [];
          for (let slot = 0; slot < 76; slot++)
            if (!(bytes[slot * 10] === 255 && bytes[slot * 10 + 7]! & 128)) occupied.push(slot);
          if (JSON.stringify(occupied) !== JSON.stringify(prepared.occupied)) throw Error("Invalid death occupancy");
          choice = ordinaryDeathItem(
            current.hero.PkLevel,
            true,
            (s) => occupied.includes(s),
            (s) => request.death.allowed && prepared.hasSpace && prepared.droppable.includes(s),
            () => {
              const n = world.combat.deathDraw();
              request.death.draws.push(n);
              return n;
            },
          );
        }
        let result;
        for (let attempt = 0; attempt < 2; attempt++)
          try {
            result = await data("received-damage", request);
            break;
          } catch (error) {
            if (attempt === 1 || closed || closing) throw error;
          }
        if (!fatal && (closed || closing || actor !== current)) return false;
        const injury = receivedDamageReply(
          current.hero,
          fatal && result?.ok ? { ...result, Inventory: prepared.Inventory } : result,
          inventoryRevision,
          hit,
        );
        let next = injury.next;
        if (fatal && result.ok) {
          const death = result.death,
            penalty = ordinaryDeathPenalty(current.hero, warehouseMoney ?? 0),
            bytes = Buffer.from(injury.next.Inventory, "hex");
          if (
            !death ||
            death.slot !== choice!.slot ||
            JSON.stringify(death.attempts) !== JSON.stringify(choice!.attempts) ||
            death.Experience !== penalty.Experience ||
            death.Money !== penalty.Money ||
            death.WarehouseMoney !== (warehouseMoney === null ? null : penalty.WarehouseMoney) ||
            death.worldRevision !== ground.revision + (choice!.slot !== null ? 1 : 0)
          )
            throw Error("Invalid lethal penalty reply");
          if (choice!.slot !== null) {
            const item = validateGround(death.ground),
              slot = choice!.slot;
            if (
              item.map !== request.death.map ||
              item.x !== request.death.x ||
              item.y !== request.death.y ||
              item.item !== bytes.subarray(slot * 10, slot * 10 + 10).toString("hex")
            )
              throw Error("Invalid lethal ground transfer");
            bytes.fill(255, slot * 10, slot * 10 + 10);
          } else if (death.ground !== null) throw Error("Unexpected death ground item");
          if (bytes.toString("hex") !== result.Inventory) throw Error("Invalid lethal inventory");
          next = validateHero({
            ...next,
            Inventory: result.Inventory,
            Experience: death.Experience,
            Money: death.Money,
          });
        }
        current.hero = next;
        inventoryRevision = result.revision;
        for (const packet of injury.packets) send(packet);
        if (result.ok && hit.mana !== undefined && !fatal)
          send(manaRegenerationPacket(next.Mana, current.ability ?? 0));
        if (fatal && result.ok) {
          const death = result.death;
          warehouseMoney = death.WarehouseMoney;
          for (const slot of choice!.attempts) {
            const success = slot === choice!.slot && slot === choice!.attempts[choice!.attempts.length - 1];
            if (dropReplies) send(dropResult(slot, success));
            if (success && slot < 7) {
              const packet = equipmentChange(next, id, slot);
              send(packet);
              if (world.actors.get(current.id) === current) world.equipmentChanged(current, packet);
            }
          }
          if (world.actors.get(current.id) === current) world.playerDied(current);
          if (death.ground) {
            const item = validateGround(death.ground);
            ground.add(item, death.worldRevision);
            ground.refresh(world.actors, item.key);
          }
          current.potionFill = undefined;
          current.rest = undefined;
        }
        return result.ok;
      };
      if (!fatal) return apply();
      const world = characters!.world,
        releaseHold = world.holdForLethal(current);
      try {
        return await world.ground.run(async () => {
          try {
            return await apply();
          } catch (error) {
            await world.ground.reconcile();
            throw error;
          }
        });
      } finally {
        releaseHold();
      }
    };
    const queueMonsterAttack = (current: Actor, monster: Monster) => {
      if (closed || closing || actor !== current || pending >= 16) return;
      pending++;
      const queued = state.tail.then(async () => {
        try {
          if (!closed && !closing && actor === current) await characters!.world.combat.monsterAttack(monster, current);
        } finally {
          pending--;
        }
      });
      state.tail = queued.catch(() => {
        log("error", "monster_attack_failed", { connection, character: current.hero.Name });
        socket.destroy();
      });
      return state.tail;
    };
    const regenerate = async (current: Actor) => {
      if (closed || closing || !lease || actor !== current || !characters!.world.combatProfile(current)) return;
      characters!.world.sync(current);
      const ability = current.ability!,
        safe = characters!.world.safe(current),
        expected = regenerateMana(withWingBonus(current.hero), ability, safe);
      if (!expected.changed) return;
      // AG is transient source world state; an AG-only tick needs no DB roundtrip.
      if (expected.Mana === current.hero.Mana) {
        current.ability = expected.Ability;
        send(manaRegenerationPacket(expected.Mana, expected.Ability));
        return;
      }
      const request = {
        ...lease,
        name: current.hero.Name,
        epoch: current.epoch,
        request: randomUUID(),
        revision: inventoryRevision,
        mana: current.hero.Mana,
        ability,
        safe,
        inventoryHash: createHash("sha256").update(Buffer.from(current.hero.Inventory, "hex")).digest("hex"),
      };
      let result;
      for (let attempt = 0; attempt < 2; attempt++)
        try {
          result = await data("mana-regeneration", request);
          break;
        } catch (error) {
          if (attempt === 1 || closed || closing) throw error;
        }
      if (closed || closing || actor !== current) return;
      const reply = manaRegenerationReply(current.hero, result, inventoryRevision, ability, safe);
      current.hero = reply.next;
      current.ability = reply.ability;
      inventoryRevision = result.revision;
      if (reply.packet) send(reply.packet);
    };
    const queueManaRegeneration = (current: Actor) => {
      if (closed || closing || actor !== current || pending >= 16) return;
      pending++;
      const queued = state.tail.then(async () => {
        try {
          await regenerate(current);
        } finally {
          pending--;
        }
      });
      state.tail = queued.catch(() => {
        log("error", "mana_regeneration_failed", { connection, character: current.hero.Name });
        socket.destroy();
      });
      return state.tail;
    };
    const rest = async (current: Actor) => {
      if (
        closed ||
        closing ||
        !lease ||
        actor !== current ||
        !current.rest ||
        current.hero.Life <= 0 ||
        !characters!.world.combatProfile(current)
      )
        return;
      current.restCount = ((current.restCount ?? 0) + 1) % 5;
      if (current.restCount !== 0) return;
      const expected = restVitals(withWingBonus(current.hero));
      if (expected.Life === current.hero.Life && expected.Mana === current.hero.Mana) {
        for (const packet of restPackets(current.hero, current.ability!)) send(packet);
        return;
      }
      const request = {
        ...lease,
        name: current.hero.Name,
        epoch: current.epoch,
        request: randomUUID(),
        revision: inventoryRevision,
        life: current.hero.Life,
        mana: current.hero.Mana,
        inventoryHash: createHash("sha256").update(Buffer.from(current.hero.Inventory, "hex")).digest("hex"),
      };
      let result;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          result = await data("rest-recovery", request);
          break;
        } catch (error) {
          if (attempt === 1 || closed || closing) throw error;
        }
      }
      if (closed || closing || actor !== current) return;
      const reply = restRecoveryReply(current.hero, result, inventoryRevision, current.ability!);
      current.hero = reply.next;
      inventoryRevision = result.revision;
      for (const packet of reply.packets) send(packet);
    };
    const wingWear = async (current: Actor) => {
      if (closed || closing || !lease || actor !== current) return;
      const request = {
        ...lease,
        name: current.hero.Name,
        epoch: current.epoch,
        request: randomUUID(),
        revision: inventoryRevision,
        inventoryHash: createHash("sha256").update(Buffer.from(current.hero.Inventory, "hex")).digest("hex"),
      };
      let result;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          result = await data("wing-wear", request);
          break;
        } catch (error) {
          if (attempt === 1 || closed || closing) throw error;
        }
      }
      if (closed || closing || actor !== current) return;
      const before = Buffer.from(current.hero.Inventory, "hex"),
        after = typeof result?.Inventory === "string" ? Buffer.from(result.Inventory, "hex") : null;
      if (
        typeof result?.ok !== "boolean" ||
        !after ||
        after.length !== 760 ||
        result.revision !== inventoryRevision + (result.ok ? 1 : 0) ||
        (result.ok
          ? before[72]! < 1 ||
            result.durability !== before[72]! - 1 ||
            !before.subarray(0, 72).equals(after.subarray(0, 72)) ||
            !before.subarray(73).equals(after.subarray(73))
          : !before.equals(after))
      )
        throw Error("Invalid wing wear reply");
      inventoryRevision = result.revision;
      if (!result.ok) return;
      current.hero = { ...current.hero, Inventory: result.Inventory };
      send(Buffer.from([0xc1, 6, 0x2a, 7, result.durability, 0]));
    };
    const queueWingWear = (current: Actor) => {
      if (closed || closing || actor !== current || pending >= 16) return;
      pending++;
      const queued = state.tail.then(async () => {
        try {
          await wingWear(current);
        } finally {
          pending--;
        }
      });
      state.tail = queued.catch(() => {
        log("error", "wing_wear_failed", { connection, character: current.hero.Name });
        socket.destroy();
      });
      return state.tail;
    };
    /** A party member's Heal lands on this connection's own character, in this connection's queue. */
    const queueHealed = (current: Actor, heal: number) => {
      if (closed || closing || actor !== current || pending >= 16) return Promise.resolve(false);
      pending++;
      let ok = false;
      const queued = state.tail.then(async () => {
        try {
          ok = await healed(current, heal);
        } finally {
          pending--;
        }
      });
      state.tail = queued.catch(() => {
        log("error", "life_heal_failed", { connection, character: current.hero.Name });
        socket.destroy();
      });
      return queued.then(
        () => ok,
        () => false,
      );
    };
    const queueRestRecovery = (current: Actor) => {
      if (closed || closing || actor !== current || pending >= 16) return;
      pending++;
      const queued = state.tail.then(async () => {
        try {
          await rest(current);
        } finally {
          pending--;
        }
      });
      state.tail = queued.catch(() => {
        log("error", "rest_recovery_failed", { connection, character: current.hero.Name });
        socket.destroy();
      });
      return state.tail;
    };
    const recover = async (current: Actor) => {
      if (closed || closing || !lease || actor !== current) return;
      if (current.hero.Life <= 0) {
        current.potionFill = undefined;
        return;
      }
      if (!current.potionFill || current.potionFill.remaining <= 0 || !characters!.world.combatProfile(current)) return;
      const fill = { ...current.potionFill },
        request = {
          ...lease,
          name: current.hero.Name,
          epoch: current.epoch,
          request: randomUUID(),
          revision: inventoryRevision,
          life: current.hero.Life,
          fill,
          inventoryHash: createHash("sha256").update(Buffer.from(current.hero.Inventory, "hex")).digest("hex"),
        };
      let result;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          result = await data("potion-recovery", request);
          break;
        } catch (error) {
          if (attempt === 1 || closed || closing) throw error;
        }
      }
      if (closed || closing || actor !== current) return;
      const reply = potionRecoveryReply(current.hero, result, inventoryRevision, fill);
      current.hero = reply.next;
      current.potionFill = reply.fillLife.remaining > 0 ? reply.fillLife : undefined;
      inventoryRevision = result.revision;
      send(reply.packet);
    };
    const queuePotionRecovery = (current: Actor) => {
      if (closed || closing || actor !== current || pending >= 16) return;
      pending++;
      const queued = state.tail.then(async () => {
        try {
          await recover(current);
        } finally {
          pending--;
        }
      });
      state.tail = queued.catch(() => {
        log("error", "potion_recovery_failed", { connection, character: current.hero.Name });
        socket.destroy();
      });
      return state.tail;
    };
    const revive = async (current: Actor) => {
      if (closed || closing || !lease || actor !== current) return;
      const position = characters!.world.respawnPosition(current);
      if (!position) return;
      await flush();
      if (closed || closing || actor !== current) return;
      const positionRevision = current.revision + 1,
        request = {
          ...lease,
          name: current.hero.Name,
          epoch: current.epoch,
          request: randomUUID(),
          revision: inventoryRevision,
          positionRevision,
          sourceMap: current.hero.MapNumber,
          ...position,
          inventoryHash: createHash("sha256").update(Buffer.from(current.hero.Inventory, "hex")).digest("hex"),
        };
      let result;
      for (let attempt = 0; attempt < 2; attempt++)
        try {
          result = await data("respawn", request);
          break;
        } catch (error) {
          if (attempt === 1 || closed || closing) throw error;
        }
      if (closed || closing || actor !== current) return;
      const { next, packet } = respawnReply(
        current.hero,
        result,
        inventoryRevision,
        position,
        positionRevision,
        current.ability,
      );
      inventoryRevision = result.revision;
      scheduledRevision = positionRevision;
      conversation = null;
      vault = null;
      characters!.world.playerRevived(current, next, positionRevision, packet);
    };
    const queueRespawn = (current: Actor) => {
      if (closed || closing || actor !== current || pending >= 16) return;
      pending++;
      const queued = state.tail.then(async () => {
        try {
          await revive(current);
        } finally {
          pending--;
        }
      });
      state.tail = queued.catch(() => {
        log("error", "respawn_failed", { connection, character: current.hero.Name });
        socket.destroy();
      });
      return state.tail;
    };
    const grantExperience = async (current: Actor, award: ExperienceAward) => {
      if (closed || closing || !lease || actor !== current || current.hero.Life <= 0) return;
      const request = {
        ...lease,
        name: current.hero.Name,
        epoch: current.epoch,
        request: randomUUID(),
        revision: inventoryRevision,
        experience: award.experience,
        preserveMana: award.preserveMana === true,
      };
      let result;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          result = await data("experience", request);
          break;
        } catch (error) {
          if (attempt === 1 || closed || closing) throw error;
        }
      }
      if (closed || closing || actor !== current) return;
      const { next, packets } = experienceReply(current.hero, result, inventoryRevision, award);
      current.hero = next;
      inventoryRevision = result.revision;
      for (const packet of packets) send(packet);
      if (!result.ok)
        log("warn", "experience_refused", { connection, character: current.hero.Name, reason: result.reason });
    };
    const awardExperience = (current: Actor, award: ExperienceAward, immediate: boolean) => {
      if (immediate) return grantExperience(current, award);
      if (closed || closing || actor !== current) return;
      if (pending >= 16) {
        socket.destroy();
        return;
      }
      pending++;
      const delivery = state.tail.then(async () => {
        try {
          await grantExperience(current, award);
        } finally {
          pending--;
        }
      });
      state.tail = delivery.catch(() => {
        log("error", "experience_delivery_failed", { connection, character: current.hero.Name });
        socket.destroy();
      });
      return delivery;
    };
    clients.set(socket, state);
    const deadline = setTimeout(() => socket.destroy(), 15000);
    deadline.unref();
    socket.setNoDelay(true);
    socket.setTimeout(30000, () => socket.destroy());
    socket.on("error", () => socket.destroy());
    socket.once("close", () => {
      log("info", "connection_closed", { connection, account: lease?.account, character: actor?.hero.Name });
      closed = true;
      authenticated.delete(connection);
      accepting = false;
      clearTimeout(deadline);
      clearInterval(heartbeat);
      slots.delete(id);
      void release();
      // Shutdown must await both late login compensation and durable disconnect saves.
      void state.tail.then(async () => {
        await release();
        clients.delete(socket);
      });
    });
    socket.write(greeting(id, profile));
    const receive = async (wire: Buffer) => {
      let plain: Buffer | undefined;
      try {
        if (closed || closing || !accepting) return;
        const decoded = decodePacket(wire, profile, sequence);
        plain = decoded.plain;
        log("debug", "packet_received", {
          connection,
          opcode: plain[2],
          subcode: [0xf1, 0xf3].includes(plain[2]!) ? plain[3] : undefined,
        });
        if (decoded.sequence !== null) sequence = (sequence + 1) & 255;
        if (lease) {
          if (plain[2] === 0x0e && plain[3] === 0 && [12, 16].includes(plain.length)) return;
          if (plain[2] === 0xf1 && plain[3] === 2 && plain.length === 5 && plain[4]! <= 2) {
            log("info", "close_requested", { connection, account: lease.account, result: plain[4] });
            clearInterval(saveTimer);
            const old = actor;
            if (old) characters?.world.remove(old); // Freeze the timed route before its final checkpoint.
            await flush();
            if (old) {
              await data("leave", { ...lease, name: old.hero.Name, epoch: old.epoch });
              actor = null;
            }
            listed.clear();
            send(Buffer.from([0xc1, 5, 0xf1, 2, plain[4]!]));
            if (plain[4] !== 1) {
              accepting = false;
              socket.end();
            }
            return;
          }
          if (plain[2] === 0xf3 && plain[3] === 0 && plain.length === 4 && !actor) {
            const result = await data("list", lease);
            const packet = characterList(result.characters);
            listed = new Set(result.characters.map((hero: Hero) => hero.Name));
            send(packet);
            return;
          }
          const nameAt = (at: number) => {
            const bytes = plain!.subarray(at, at + 10),
              end = bytes.indexOf(0),
              part = bytes.subarray(0, end < 0 ? 10 : end);
            if (
              part.length < 4 ||
              part.some((b) => b < 0x21 || b > 0x7e) ||
              (end >= 0 && bytes.subarray(end).some((b) => b !== 0))
            )
              throw Error("Unsupported character name");
            return part.toString("ascii");
          };
          if (plain[2] === 0xf3 && plain[3] === 1 && plain.length === 15 && !actor) {
            const result = await data("create", { ...lease, name: nameAt(4), classCode: plain[14] });
            send(createResult(result));
            return;
          }
          if (plain[2] === 0xf3 && plain[3] === 3 && plain.length === 14 && !actor) {
            const name = nameAt(4);
            if (!listed.has(name)) throw Error("Character not in owned roster");
            await ready;
            if (!characters?.world.ground.available) throw Error("Ground owner unavailable");
            const result = await data("select", { ...lease, name });
            const hero = validateHero(result.hero);
            const packets = [
              mapEntry(hero, result.levelRules),
              inventory(hero),
              skills(hero, characters?.world.heroMagic(hero)),
              options(result.options),
            ];
            if (closed || closing) return;
            if (
              !characters ||
              !characters.world.valid(hero.MapNumber, hero.MapPosX, hero.MapPosY) ||
              typeof result.epoch !== "string"
            )
              throw Error("Invalid character admission");
            if (!Number.isSafeInteger(result.inventoryRevision) || result.inventoryRevision < 0)
              throw Error("Invalid inventory revision");
            inventoryRevision = result.inventoryRevision;
            warehouseMoney = null;
            actor = {
              id,
              hero,
              account: lease.account,
              epoch: result.epoch,
              revision: 0,
              visible: new Set(),
              send,
              disconnect: () => socket.destroy(),
              vipUntil: Number.isSafeInteger(result.vipUntil) && result.vipUntil > 0 ? result.vipUntil : 0,
              resets: Number.isSafeInteger(result.resets) && result.resets > 0 ? result.resets : 0,
              grandResets: Number.isSafeInteger(result.grandResets) && result.grandResets > 0 ? result.grandResets : 0,
            };
            const selected = actor;
            selected.marryName = typeof result.marryName === "string" ? result.marryName : "";
            selected.inventoryFence = {
              get revision() {
                return inventoryRevision;
              },
              set revision(value: number) {
                inventoryRevision = value;
              },
            };
            selected.restRecovery = () => queueRestRecovery(selected);
            selected.recoverPotion = () => queuePotionRecovery(selected);
            selected.regenerateMana = () => queueManaRegeneration(selected);
            selected.respawn = () => queueRespawn(selected);
            selected.receivedDamage = (hit) => receiveDamage(selected, hit);
            selected.busy = () => conversation !== null || vault !== null;
            selected.monsterAttack = (monster) => queueMonsterAttack(selected, monster);
            selected.spellCost = (cost) => spellCost(selected, cost);
            selected.combatCost = (cost) => combatCost(selected, cost);
            selected.helperCost = (cost) => helperCost(selected, cost);
            selected.healed = (heal) => queueHealed(selected, heal);
            selected.wingWear = () => queueWingWear(selected);
            selected.tradeSettle = (settlement) => tradeSettle(selected, settlement);
            selected.tradeLease = () => tradeLease(selected);
            selected.tradeApply = (side) => tradeApply(selected, side);
            selected.awardExperience = (award, immediate) => awardExperience(selected, award, immediate);
            scheduledRevision = 0;
            saving = Promise.resolve();
            for (const packet of packets) send(packet);
            characters.world.add(actor);
            if (result.vipExpired === true) send(commandNotice(messages.text(263)));
            else if (vipActive(actor.vipUntil)) send(commandNotice(messages.text(233, vipDate(actor.vipUntil!))));
            else if (entryNoticeSettings.vipHint) {
              send(commandNotice(messages.text(235)));
              send(commandNotice(messages.text(236)));
            }
            if (entryNoticeSettings.connectNotice) send(commandNotice(entryNoticeSettings.connectNotice));
            const gmRow = gameMasters.find(actor.hero.Name);
            if (gmRow) send(commandNotice(messages.text(262, gmRow.expireDay, gmRow.expireMonth, gmRow.expireYear)));
            else if (gameMasters.expired(actor.hero.Name)) send(commandNotice(messages.text(311)));
            if (entryNoticeSettings.gmLoginNotice && isGm(actor)) {
              const line = commandNotice(messages.text(260, actor.hero.Name));
              for (const other of characters.world.actors.values()) other.send(line);
            }
            log("info", "character_entered", {
              connection,
              account: lease.account,
              character: hero.Name,
              map: hero.MapNumber,
              x: hero.MapPosX,
              y: hero.MapPosY,
            });
            saveTimer = setInterval(() => {
              void flush().catch(() => {
                log("error", "checkpoint_failed", { connection, character: actor?.hero.Name });
                accepting = false;
                socket.destroy();
              });
            }, 1000);
            saveTimer.unref();
            const afk = characters.antiAfk,
              afkState = { warnings: 0 };
            if (afk?.enabled) {
              const watched = actor;
              afkTimer = setInterval(
                () => {
                  if (
                    closed ||
                    closing ||
                    actor !== watched ||
                    watched.hero.Life <= 0 ||
                    characters.world.actors.get(watched.id) !== watched
                  )
                    return;
                  const verdict = afkCheck(afk, afkState, {
                    active: afkActive,
                    vip: vipActive(watched.vipUntil),
                    map: watched.hero.MapNumber,
                    x: watched.hero.MapPosX,
                    y: watched.hero.MapPosY,
                  });
                  afkActive = false;
                  if (verdict.kind === "ok") return;
                  if (verdict.kind === "warn") {
                    if (afk.showWarnings) {
                      send(commandNotice(messages.text(312)));
                      send(commandNotice(messages.text(313, verdict.count, afk.maxWarnings)));
                    }
                    return;
                  }
                  send(commandNotice(messages.text(afk.action === 0 ? 314 : 315, verdict.count, afk.maxWarnings)));
                  if (afk.action === 1) {
                    accepting = false;
                    socket.end();
                    return;
                  }
                  const town = characters.world.townPosition();
                  if (town) characters.world.warp(watched, town.map, town.x, town.y, town.direction);
                },
                characters.afkIntervalMs ?? afk.checkMinutes * 60000,
              );
              afkTimer.unref();
            }
            return;
          }
          if (actor && characters) {
            afkActive = true;
            if (actor.hero.Life <= 0) return; // Only heartbeat and normal close/switch above remain valid.
            if (plain[2] === 0xf3 && plain[3] === 6) {
              const stat = statAllocation(plain, wire[0]!),
                current = actor,
                request = {
                  ...lease,
                  name: current.hero.Name,
                  epoch: current.epoch,
                  request: randomUUID(),
                  revision: inventoryRevision,
                  stat,
                };
              let result;
              for (let attempt = 0; attempt < 2; attempt++)
                try {
                  result = await data("allocate-stat", request);
                  break;
                } catch (error) {
                  if (attempt === 1 || closed || closing) throw error;
                }
              if (closed || closing || actor !== current) return;
              const { next, packet } = statAllocationReply(current.hero, result, inventoryRevision, stat);
              current.hero = next;
              inventoryRevision = result.revision;
              send(packet);
              return;
            }
            if (plain[2] === 0x00) {
              const text = commandText(plain),
                normalReset = resetCommand(text, commandSyntax.reset),
                grandReset = resetCommand(text, commandSyntax.grandReset),
                grand = grandReset !== "unsupported",
                reset = grand ? grandReset : normalReset,
                resetSyntax = grand ? commandSyntax.grandReset : commandSyntax.reset;
              if (text.startsWith("/") && characters.world.trades.isOpen(actor)) {
                send(commandNotice("Close your trade window first."));
                return;
              }
              const time = timeCommand(text, commandSyntax.time);
              if (time !== "unsupported") {
                if (time === "time" && timeSettings.enabled && timeSettings.onlyForVips && !vipActive(actor.vipUntil)) {
                  send(commandNotice(messages.text(234)));
                  return;
                }
                send(
                  commandNotice(
                    time === "usage"
                      ? `Usage: ${commandSyntax.time}.`
                      : timeCommandMessage(timeSettings, messages, new Date()),
                  ),
                );
                return;
              }
              for (const channel of broadcasts) {
                const line = textCommand(text, channel.syntax);
                if (!line) continue;
                const current = actor,
                  settings = channel.settings,
                  body = line.text;
                if (!settings.enabled) {
                  send(commandNotice(messages.text(channel.ids.disabled)));
                  return;
                }
                if (body === "" || body.length > broadcastTextLimit(settings.color) || !/^[\x20-\x7e]+$/.test(body)) {
                  send(commandNotice(messages.text(channel.ids.usage).replace(channel.fallback, channel.syntax)));
                  return;
                }
                if (settings.onlyForGm && !isGm(current)) {
                  send(commandNotice(messages.text(channel.ids.gm)));
                  return;
                }
                const wait = Math.ceil((lastPostAt + settings.delay * 1000 - Date.now()) / 1000);
                if (channel.name === "post" && settings.delay > 0 && wait > 0) {
                  send(commandNotice(postDelayMessage(messages, wait)));
                  return;
                }
                const paid = await fixedCharge(
                  current,
                  channel.name,
                  settings,
                  {
                    level: channel.ids.level,
                    money: channel.ids.money,
                    resets: channel.ids.resets,
                    credits: channel.ids.credits,
                    ...(channel.ids.banned ? { banned: channel.ids.banned } : {}),
                  },
                  "command-charge",
                  channel.name === "post" ? { postBan: 1 } : {},
                );
                if (!paid || characters.world.actors.get(current.id) !== current) return;
                if (channel.name === "post") lastPostAt = Date.now();
                const packet = broadcastPacket(settings.color, current.hero.Name, body);
                for (const other of characters.world.actors.values()) other.send(packet);
                return;
              }
              for (const ban of [
                {
                  syntax: commandSyntax.banPost,
                  banned: 1 as const,
                  enabled: banPostEnabled,
                  ids: [158, 159, 160, 161, 162],
                  operation: "set-post-ban",
                  permission: "banpost" as const,
                  base: "/banpost",
                },
                {
                  syntax: commandSyntax.unbanPost,
                  banned: 0 as const,
                  enabled: unbanPostEnabled,
                  ids: [163, 164, 165, 166, 162],
                  operation: "set-post-ban",
                  permission: "unbanpost" as const,
                  base: "/unbanpost",
                },
                {
                  syntax: commandSyntax.banChar,
                  banned: 1 as const,
                  enabled: banCharEnabled,
                  ids: [167, 168, 169, 170, 171],
                  operation: "set-char-ban",
                  permission: "banchar" as const,
                  base: "/banchar",
                },
                {
                  syntax: commandSyntax.unbanChar,
                  banned: 0 as const,
                  enabled: unbanCharEnabled,
                  ids: [172, 173, 174, 175, 176],
                  operation: "set-char-ban",
                  permission: "unbanchar" as const,
                  base: "/unbanchar",
                },
              ]) {
                const line = textCommand(text, ban.syntax);
                if (!line) continue;
                const current = actor,
                  [disabled, only, usage, done, denied] = ban.ids as [number, number, number, number, number];
                if (!ban.enabled) {
                  send(commandNotice(messages.text(disabled)));
                  return;
                }
                if (!isGm(current)) {
                  send(commandNotice(messages.text(only)));
                  return;
                }
                if (!gameMasters.can(current.hero.Name, ban.permission)) {
                  send(commandNotice(messages.text(denied)));
                  return;
                }
                if (!/^[\x21-\x7e]{1,10}$/.test(line.text)) {
                  send(commandNotice(messages.text(usage).replace(ban.base, ban.syntax)));
                  return;
                }
                let result;
                for (let attempt = 0; attempt < 2; attempt++) {
                  try {
                    result = await data(ban.operation, {
                      ...lease,
                      name: current.hero.Name,
                      epoch: current.epoch,
                      target: line.text,
                      banned: ban.banned,
                    });
                    break;
                  } catch (error) {
                    if (attempt === 1 || closed || closing) throw error;
                  }
                }
                if (closed || closing || actor !== current) return;
                if (typeof result?.ok !== "boolean" || typeof result.target !== "string")
                  throw Error("Invalid post ban reply");
                if (result.ok && ban.operation === "set-char-ban" && ban.banned) {
                  // A blocked character may not stay in the game: its connection is closed.
                  const online = [...characters.world.actors.values()].find((a) => a.hero.Name === result.target);
                  if (online && online !== current) online.disconnect();
                }
                send(commandNotice(result.ok ? messages.text(done, result.target) : "No such character."));
                return;
              }
              const reloadLine = textCommand(text, commandSyntax.reload);
              if (reloadLine) {
                const current = actor,
                  world = characters.world;
                if (!reloadEnabled) {
                  send(commandNotice(messages.text(177)));
                  return;
                }
                if (!isGm(current)) {
                  send(commandNotice(messages.text(178)));
                  return;
                }
                if (!gameMasters.can(current.hero.Name, "reload")) {
                  send(commandNotice(messages.text(183)));
                  return;
                }
                // 1 Monsters, 2 Shops (MSG180); 3 Tables (item drops, Zen drops, experience rules) is an addition.
                const what =
                  { "1": 1, monsters: 1, "2": 2, shops: 2, "3": 3, tables: 3 }[reloadLine.text.toLowerCase()] ?? 0;
                if (what === 0) {
                  send(commandNotice(messages.text(179)));
                  send(commandNotice(`${messages.text(180)}, 3 - Tables`));
                  return;
                }
                try {
                  if (what === 1) await world.reloadMonsters();
                  else if (what === 3) await world.reloadTables!();
                  else {
                    const result = await data("reload-shops", {
                      ...lease,
                      name: current.hero.Name,
                      epoch: current.epoch,
                    });
                    if (result.ok !== true) throw Error("Shop reload refused");
                  }
                } catch {
                  send(
                    commandNotice(
                      `The ${["", "monsters", "shops", "tables"][what]} could not be reloaded; nothing changed.`,
                    ),
                  );
                  return;
                }
                send(
                  commandNotice(
                    what === 1 ? messages.text(181) : what === 2 ? messages.text(182) : "Tables reloaded successfully.",
                  ),
                );
                return;
              }
              const gmDrop = textCommand(text, commandSyntax.drop);
              if (gmDrop) {
                const current = actor,
                  world = characters.world;
                if (!dropEnabled) {
                  send(commandNotice(messages.text(153)));
                  return;
                }
                if (!isGm(current)) {
                  send(commandNotice(messages.text(154)));
                  return;
                }
                if (!gameMasters.can(current.hero.Name, "drop")) {
                  send(commandNotice(messages.text(157)));
                  return;
                }
                const item = parseGmDrop(gmDrop.text, world.dropDefinitions());
                world.sync(current);
                if (!item || world.monsters.has(GM_DROP_SOURCE)) {
                  send(commandNotice(messages.text(155).replace("/drop", commandSyntax.drop)));
                  return;
                }
                if (current.travel || current.hero.Life <= 0) return;
                try {
                  gmDropGeneration = Math.max(gmDropGeneration + 1, Math.floor(Date.now() / 1000));
                  await world.ground.awardItems({
                    source: GM_DROP_SOURCE,
                    generation: gmDropGeneration,
                    request: randomUUID(),
                    drops: [
                      {
                        map: current.hero.MapNumber,
                        x: current.hero.MapPosX,
                        y: current.hero.MapPosY,
                        item,
                        looter: null,
                      },
                    ],
                  });
                } catch {
                  send(commandNotice(messages.text(155).replace("/drop", commandSyntax.drop)));
                  return;
                }
                send(commandNotice(messages.text(156)));
                return;
              }
              for (const set of [
                { field: "level" as const, syntax: commandSyntax.setLevel, enabled: setLevelEnabled, max: 400 },
                { field: "zen" as const, syntax: commandSyntax.setZen, enabled: setZenEnabled, max: 2000000000 },
              ]) {
                const line = textCommand(text, set.syntax);
                if (!line) continue;
                // DarksTeam has no texts for these two commands (Messages.ini stops at the permission check).
                const current = actor,
                  world = characters.world,
                  match = /^([\x21-\x7e]{1,10}) (\d{1,10})$/.exec(line.text),
                  value = match ? Number(match[2]) : -1;
                if (!set.enabled) {
                  send(commandNotice(`The ${set.syntax.slice(1)} command is currently disabled.`));
                  return;
                }
                if (!isGm(current)) {
                  send(commandNotice(`Only Game Masters can use the ${set.syntax.slice(1)} command.`));
                  return;
                }
                if (!gameMasters.can(current.hero.Name, set.field === "level" ? "setlevel" : "setzen")) {
                  send(commandNotice(`You are not allowed to use the ${set.syntax.slice(1)} command.`));
                  return;
                }
                if (!match || value < (set.field === "level" ? 1 : 0) || value > set.max) {
                  send(
                    commandNotice(`Usage: ${set.syntax} <name> <${set.field === "level" ? "level 1-400" : "zen"}>.`),
                  );
                  return;
                }
                let result;
                for (let attempt = 0; attempt < 2; attempt++) {
                  try {
                    result = await data("set-character-value", {
                      ...lease,
                      name: current.hero.Name,
                      epoch: current.epoch,
                      target: match[1],
                      field: set.field,
                      value,
                    });
                    break;
                  } catch (error) {
                    if (attempt === 1 || closed || closing) throw error;
                  }
                }
                if (closed || closing || actor !== current) return;
                if (typeof result?.ok !== "boolean" || typeof result.target !== "string")
                  throw Error("Invalid set value reply");
                if (!result.ok) {
                  send(commandNotice("No such character."));
                  return;
                }
                const online = [...world.actors.values()].find((a) => a.hero.Name === result.target);
                // The stored values are authoritative: an online target is disconnected and re-enters with them.
                send(
                  commandNotice(
                    `${result.target}: ${set.field} set to ${value}${online ? " (disconnected to apply)" : ""}.`,
                  ),
                );
                if (online) online.disconnect();
                return;
              }
              const exit = bareCommand(text, commandSyntax.exit);
              if (exit !== "unsupported") {
                const current = actor;
                if (!exitSettings.enabled) send(commandNotice(messages.text(83)));
                else if (exitSettings.onlyForVips && !vipActive(current.vipUntil))
                  send(commandNotice(messages.text(234)));
                else if (exit === "usage") send(commandNotice(`Usage: ${commandSyntax.exit}.`));
                else if (conversation !== null || vault !== null || current.travel || current.hero.Life <= 0)
                  send(commandNotice(messages.text(84)));
                else if (exitSettings.force) current.disconnect();
                else
                  setTimeout(() => {
                    if (!closed && !closing && actor === current) current.disconnect();
                  }, exitSettings.delayMs).unref();
                return;
              }
              const charInfo = bareCommand(text, commandSyntax.charInfo);
              if (charInfo !== "unsupported") {
                if (!charInfoSettings.enabled) send(commandNotice(messages.text(237)));
                else if (charInfo === "usage") send(commandNotice(`Usage: ${commandSyntax.charInfo}.`));
                else
                  for (const line of charInfoLines(charInfoSettings, messages, {
                    resets: actor.resets ?? 0,
                    grandResets: actor.grandResets ?? 0,
                    marryName: actor.marryName ?? "",
                    vipUntil: actor.vipUntil ?? 0,
                  }))
                    send(commandNotice(line));
                return;
              }
              const marryOther = [
                { kind: "divorce", syntax: commandSyntax.divorce },
                { kind: "status", syntax: commandSyntax.marryStatus },
                { kind: "trace", syntax: commandSyntax.traceMarry },
              ].find((c) => bareCommand(text, c.syntax) !== "unsupported");
              if (marryOther) {
                const current = actor,
                  world = characters.world;
                if (!marrySettings.enabled) {
                  send(commandNotice(messages.text(40)));
                  return;
                }
                if (marrySettings.onlyForVips && !vipActive(current.vipUntil)) {
                  send(commandNotice(messages.text(234)));
                  return;
                }
                if (bareCommand(text, marryOther.syntax) === "usage") {
                  send(commandNotice(`Usage: ${marryOther.syntax}.`));
                  return;
                }
                const spouseName = current.marryName ?? "";
                if (spouseName === "") {
                  send(commandNotice(messages.text(43)));
                  return;
                }
                const spouse = [...world.actors.values()].find((a) => a.hero.Name === spouseName),
                  // "Your husband/wife": the partner's role (a non-Elf is the husband).
                  partnerIsWife = spouse ? isWife(spouse.hero.Class) : !isWife(current.hero.Class);
                if (marryOther.kind === "divorce") {
                  if (conversation !== null || vault !== null || current.travel || current.hero.Life <= 0) {
                    send(commandNotice(vault !== null ? messages.text(122) : "Close your NPC window first."));
                    return;
                  }
                  let result;
                  for (let attempt = 0; attempt < 2; attempt++) {
                    try {
                      result = await data("divorce", { ...lease, name: current.hero.Name, epoch: current.epoch });
                      break;
                    } catch (error) {
                      if (attempt === 1 || closed || closing) throw error;
                    }
                  }
                  if (closed || closing || actor !== current) return;
                  if (typeof result?.ok !== "boolean" || typeof result.spouse !== "string")
                    throw Error("Invalid divorce reply");
                  current.marryName = "";
                  if (!result.ok) {
                    send(commandNotice(messages.text(43)));
                    return;
                  }
                  send(commandNotice(messages.text(78)));
                  if (spouse && spouse.marryName === current.hero.Name) {
                    spouse.marryName = "";
                    spouse.send(commandNotice(messages.text(79)));
                  }
                  return;
                }
                if (marryOther.kind === "status") {
                  if (!marrySettings.allowOnlineMarry) {
                    send(commandNotice(messages.text(114)));
                    return;
                  }
                  send(commandNotice(messages.text(53, spouseName)));
                  send(commandNotice(messages.text(spouse ? (partnerIsWife ? 47 : 46) : partnerIsWife ? 45 : 44)));
                  return;
                }
                // /tracemarry
                if (!marrySettings.allowTraceMarry) {
                  send(commandNotice(messages.text(316)));
                  return;
                }
                if (!spouse) {
                  send(commandNotice(messages.text(partnerIsWife ? 45 : 44)));
                  return;
                }
                const waitSeconds = Math.ceil(((traceReady.get(current) ?? 0) - Date.now()) / 1000);
                if (waitSeconds > 0) {
                  send(commandNotice(messages.text(317, waitSeconds)));
                  return;
                }
                world.sync(spouse);
                world.sync(current);
                if (
                  marrySettings.blockedTraceMaps.includes(spouse.hero.MapNumber) ||
                  conversation !== null ||
                  vault !== null ||
                  current.travel ||
                  current.hero.Life <= 0 ||
                  (current.hero.PkLevel >= 6 && !allowKillers.move) ||
                  !world.valid(spouse.hero.MapNumber, spouse.hero.MapPosX, spouse.hero.MapPosY)
                ) {
                  send(commandNotice(messages.text(316)));
                  return;
                }
                traceReady.set(current, Date.now() + marrySettings.traceCooldown * 1000);
                world.warp(current, spouse.hero.MapNumber, spouse.hero.MapPosX, spouse.hero.MapPosY);
                send(commandNotice(messages.text(partnerIsWife ? 51 : 52)));
                return;
              }
              const marryLine = textCommand(text, commandSyntax.marry),
                acceptLine = bareCommand(text, commandSyntax.accept);
              if (marryLine || acceptLine !== "unsupported") {
                const current = actor,
                  world = characters.world,
                  party = (a: Actor): MarryParty => {
                    world.sync(a);
                    return {
                      name: a.hero.Name,
                      heroClass: a.hero.Class,
                      level: a.hero.cLevel,
                      money: a.hero.Money,
                      map: a.hero.MapNumber,
                      x: a.hero.MapPosX,
                      y: a.hero.MapPosY,
                      married: (a.marryName ?? "") !== "",
                      heart: hasHeartOfLove(a.hero.Inventory),
                    };
                  };
                if (!marrySettings.enabled) {
                  send(commandNotice(messages.text(40)));
                  return;
                }
                if (marrySettings.onlyForVips && !vipActive(current.vipUntil)) {
                  send(commandNotice(messages.text(234)));
                  return;
                }
                if (conversation !== null || vault !== null || current.travel || current.hero.Life <= 0) {
                  send(commandNotice(vault !== null ? messages.text(122) : "Close your NPC window first."));
                  return;
                }
                if (marryLine) {
                  const name = marryLine.text;
                  if (!/^[\x21-\x7e]{1,10}$/.test(name)) {
                    send(commandNotice(`Usage: ${commandSyntax.marry} <player name>.`));
                    return;
                  }
                  const target = [...world.actors.values()].find(
                    (a) => a.hero.Name.toLowerCase() === name.toLowerCase(),
                  );
                  if (!target) {
                    send(commandNotice(messages.text(42, name)));
                    return;
                  }
                  if (target === current) {
                    send(commandNotice(messages.text(56)));
                    return;
                  }
                  const refusal = marryRefusal(party(current), party(target), marrySettings, messages);
                  if (refusal) {
                    send(commandNotice(refusal));
                    return;
                  }
                  marriages.set(target, { from: current, until: Date.now() + 10000 });
                  target.send(commandNotice(messages.text(70, current.hero.Name)));
                  target.send(commandNotice(messages.text(72)));
                  send(commandNotice(messages.text(71)));
                  send(commandNotice(messages.text(72)));
                  return;
                }
                if (acceptLine === "usage") {
                  send(commandNotice(`Usage: ${commandSyntax.accept}.`));
                  return;
                }
                const proposal = marriages.get(current);
                if (!proposal) {
                  send(commandNotice(messages.text(73)));
                  return;
                }
                marriages.delete(current);
                if (Date.now() > proposal.until) {
                  send(commandNotice(messages.text(74)));
                  return;
                }
                const from = proposal.from;
                if (world.actors.get(from.id) !== from || !from.inventoryFence) {
                  send(commandNotice(messages.text(75)));
                  return;
                }
                const refusal = marryRefusal(party(from), party(current), marrySettings, messages);
                if (refusal) {
                  send(commandNotice(refusal));
                  from.send(commandNotice(refusal));
                  return;
                }
                const hash = (a: Actor) =>
                  createHash("sha256").update(Buffer.from(a.hero.Inventory, "hex")).digest("hex");
                let result;
                try {
                  result = await data("marry", {
                    ...lease,
                    name: current.hero.Name,
                    epoch: current.epoch,
                    request: randomUUID(),
                    revision: inventoryRevision,
                    inventoryHash: hash(current),
                    price: marrySettings.price,
                    minLevel: marrySettings.minLevel,
                    spouse: {
                      account: from.account,
                      name: from.hero.Name,
                      epoch: from.epoch,
                      revision: from.inventoryFence.revision,
                      inventoryHash: hash(from),
                    },
                  });
                } catch (error) {
                  if (closed || closing) throw error;
                  send(commandNotice(messages.text(194)));
                  return;
                }
                if (closed || closing || actor !== current) return;
                const price = marrySettings.price;
                if (
                  typeof result?.ok !== "boolean" ||
                  !Number.isInteger(result.Money) ||
                  !Number.isInteger(result.spouseMoney) ||
                  result.revision !== inventoryRevision + (result.ok ? 1 : 0) ||
                  result.Money !== current.hero.Money - (result.ok ? price : 0) ||
                  result.spouseMoney !== from.hero.Money - (result.ok ? price : 0)
                )
                  throw Error("Invalid marry reply");
                inventoryRevision = result.revision;
                if (!result.ok) {
                  const mateWife = isWife(current.hero.Class);
                  const text: Record<string, string> = {
                    married: messages.text(54),
                    spouse_married: messages.text(55),
                    level: messages.text(64, marrySettings.minLevel),
                    spouse_level: messages.text(mateWife ? 66 : 65),
                    money: messages.text(61, price),
                    spouse_money: messages.text(mateWife ? 63 : 62),
                  };
                  const line = text[result.reason];
                  if (line === undefined) throw Error("Invalid marry refusal");
                  send(commandNotice(line));
                  from.send(commandNotice(line));
                  return;
                }
                from.inventoryFence.revision = result.spouseRevision;
                if (price > 0) {
                  send(moneyResult(result.Money));
                  from.send(moneyResult(result.spouseMoney));
                }
                current.hero.Money = result.Money;
                from.hero.Money = result.spouseMoney;
                current.marryName = from.hero.Name;
                from.marryName = current.hero.Name;
                for (const other of world.actors.values()) {
                  if (other === current || other === from) other.send(commandNotice(messages.text(76)));
                  const [husband, wife] = isWife(current.hero.Class)
                    ? [from.hero.Name, current.hero.Name]
                    : [current.hero.Name, from.hero.Name];
                  other.send(commandNotice(messages.text(77, husband, wife)));
                }
                return;
              }
              for (const gmMove of [
                { syntax: commandSyntax.moveAll, all: true, enabled: moveAllEnabled },
                { syntax: commandSyntax.gmove, all: false, enabled: gmoveEnabled },
              ]) {
                const line = textCommand(text, gmMove.syntax);
                if (!line) continue;
                const current = actor,
                  world = characters.world;
                if (!gmMove.enabled) {
                  send(commandNotice(gmMove.all ? messages.text(111) : "GMove command is currently disabled."));
                  return;
                }
                if (!isGm(current)) {
                  send(commandNotice(gmMove.all ? messages.text(112) : "Only Game Masters can use the gmove command."));
                  return;
                }
                if (!gameMasters.can(current.hero.Name, "moveall")) {
                  send(commandNotice(messages.text(114)));
                  return;
                }
                const parsed: (GmDestination & { name?: string }) | null = gmMove.all
                  ? parseMoveAll(line.text)
                  : parseGmove(line.text);
                const wanted = (parsed?.name ?? "").toLowerCase();
                if (!parsed) {
                  send(
                    commandNotice(
                      gmMove.all
                        ? messages.text(113).replace("/moveall", gmMove.syntax)
                        : `Usage: ${gmMove.syntax} <name> <map> <x> <y>.`,
                    ),
                  );
                  return;
                }
                if (!world.valid(parsed.map, parsed.x, parsed.y)) {
                  send(commandNotice(messages.text(194)));
                  return;
                }
                const targets = [...world.actors.values()].filter(
                  (a) => a !== current && (gmMove.all || a.hero.Name.toLowerCase() === wanted),
                );
                if (!gmMove.all && targets.length === 0) {
                  send(commandNotice(messages.text(42, parsed.name!)));
                  return;
                }
                let moved = 0;
                for (const target of targets) {
                  // A dead or already travelling player is skipped, the same guard as /move.
                  if (target.hero.Life <= 0 || target.travel) continue;
                  world.warp(target, parsed.map, parsed.x, parsed.y);
                  moved++;
                }
                send(commandNotice(`Moved ${moved} player${moved === 1 ? "" : "s"}.`));
                return;
              }
              const buyVip = bareCommand(text, commandSyntax.buyVip);
              if (buyVip !== "unsupported") {
                if (buyVip === "usage") {
                  send(commandNotice(`Usage: ${commandSyntax.buyVip}.`));
                  return;
                }
                const current = actor;
                characters.world.sync(current);
                const request = {
                  ...lease,
                  name: current.hero.Name,
                  epoch: current.epoch,
                  request: randomUUID(),
                  revision: inventoryRevision,
                  inventoryHash: createHash("sha256").update(Buffer.from(current.hero.Inventory, "hex")).digest("hex"),
                };
                let result;
                for (let attempt = 0; attempt < 2; attempt++) {
                  try {
                    result = await data("buy-vip", request);
                    break;
                  } catch (error) {
                    if (attempt === 1 || closed || closing) throw error;
                  }
                }
                if (closed || closing || actor !== current) return;
                if (
                  typeof result?.ok !== "boolean" ||
                  result.Inventory !== current.hero.Inventory ||
                  result.revision !== inventoryRevision + (result.ok ? 1 : 0) ||
                  !Number.isInteger(result.Money) ||
                  result.Money < 0 ||
                  !Number.isInteger(result.vipUntil) ||
                  result.vipUntil < 0 ||
                  (result.ok && result.Money > current.hero.Money)
                )
                  throw Error("Invalid buy-vip reply");
                inventoryRevision = result.revision;
                if (result.Money !== current.hero.Money) send(moneyResult(result.Money));
                current.hero.Money = result.Money;
                if (result.ok) current.vipUntil = result.vipUntil;
                for (const line of buyVipMessages(
                  result,
                  messages,
                  characters.world.gameplay.vipBonusExperience,
                  vipSettings.durationDays,
                ))
                  send(commandNotice(line));
                return;
              }
              const online = bareCommand(text, commandSyntax.online);
              if (online !== "unsupported") {
                if (online === "usage") {
                  send(commandNotice(`Usage: ${commandSyntax.online}.`));
                  return;
                }
                const current = actor,
                  mine = isGm(current);
                if (!onlineSettings.enabled) {
                  send(commandNotice(messages.text(99)));
                  return;
                }
                if (onlineSettings.onlyForGm && !mine) {
                  send(commandNotice(messages.text(102)));
                  return;
                }
                if (!(await fixedCharge(current, "online", onlineSettings, { level: 100, money: 101 }))) return;
                if (characters.world.actors.get(current.id) !== current) return;
                let players = 0,
                  masters = 0;
                for (const other of characters.world.actors.values())
                  if (isGm(other)) masters++;
                  else players++;
                send(commandNotice(messages.text(103, players, masters)));
                return;
              }
              const clear = bareCommand(text, commandSyntax.clearInventory);
              if (clear !== "unsupported") {
                if (clear === "usage") {
                  send(commandNotice(`Usage: ${commandSyntax.clearInventory}.`));
                  return;
                }
                const current = actor;
                if (!clearSettings.enabled) {
                  send(commandNotice(messages.text(104)));
                  return;
                }
                if (clearSettings.onlyForGm && !isGm(current)) {
                  send(commandNotice(messages.text(107)));
                  return;
                }
                if (conversation !== null || vault !== null || current.travel || current.hero.Life <= 0) {
                  send(commandNotice(vault !== null ? messages.text(122) : "Close your NPC window first."));
                  return;
                }
                const result = await fixedCharge(
                  current,
                  "clear-inventory",
                  clearSettings,
                  { level: 105, money: 106, resets: 108, credits: 109 },
                  "clear-inventory",
                );
                if (!result || characters.world.actors.get(current.id) !== current) return;
                current.hero.Inventory = result.Inventory;
                send(inventory(current.hero));
                send(commandNotice(messages.text(110)));
                return;
              }
              const evo = bareCommand(text, commandSyntax.evo);
              if (evo !== "unsupported") {
                if (evo === "usage") {
                  send(commandNotice(`Usage: ${commandSyntax.evo}.`));
                  return;
                }
                const current = actor;
                if (!evoSettings.enabled) {
                  send(commandNotice(messages.text(184)));
                  return;
                }
                if (evoSettings.onlyForGm && !isGm(current)) {
                  send(commandNotice(messages.text(187)));
                  return;
                }
                if (evoSettings.onlyForVips && !vipActive(current.vipUntil)) {
                  send(commandNotice(messages.text(234)));
                  return;
                }
                if (conversation !== null || vault !== null || current.travel || current.hero.Life <= 0) {
                  send(commandNotice(vault !== null ? messages.text(122) : "Close your NPC window first."));
                  return;
                }
                // The second class: Magic Gladiators (48) have none (MSG190); 1, 17 and 33 are already evolved (MSG191).
                if (current.hero.Class === 48) {
                  send(commandNotice(messages.text(190)));
                  return;
                }
                if (![0, 16, 32].includes(current.hero.Class)) {
                  send(commandNotice(messages.text(191)));
                  return;
                }
                const result = await fixedCharge(
                  current,
                  "evolve",
                  evoSettings,
                  { level: 185, money: 186, resets: 188, credits: 189 },
                  "evolve",
                );
                if (!result || characters.world.actors.get(current.id) !== current) return;
                if ((result as { Class?: unknown }).Class !== current.hero.Class + 1) throw Error("Invalid evo reply");
                // The class is stored: leave the world and return to character selection, like a reset, so the
                // client reloads the character with its new class.
                clearInterval(saveTimer);
                characters.world.remove(current);
                await flush();
                const left = await data("leave", { ...lease, name: current.hero.Name, epoch: current.epoch });
                if (left.ok !== true) throw Error("Evolved character release rejected");
                actor = null;
                listed.clear();
                conversation = null;
                vault = null;
                send(commandNotice(messages.text(192)));
                send(Buffer.from([0xc1, 5, 0xf1, 2, 1]));
                return;
              }
              const resetSkills = bareCommand(text, commandSyntax.resetSkills);
              if (resetSkills !== "unsupported") {
                if (resetSkills === "usage") {
                  send(commandNotice(`Usage: ${commandSyntax.resetSkills}.`));
                  return;
                }
                const current = actor;
                if (!resetSkillsSettings.enabled) {
                  send(commandNotice(messages.text(320)));
                  return;
                }
                if (resetSkillsSettings.onlyForGm && !isGm(current)) {
                  send(commandNotice(messages.text(323)));
                  return;
                }
                if (conversation !== null || vault !== null || current.travel || current.hero.Life <= 0) {
                  send(commandNotice(vault !== null ? messages.text(122) : "Close your NPC window first."));
                  return;
                }
                const magic = Buffer.from(current.hero.MagicList, "hex"),
                  learned = Array.from({ length: 20 }, (_, slot) => magic[slot * 3]!).some(
                    (skill, slot) => skill !== 255 && !(slot === 0 && skill === 17 && current.hero.Class >> 4 === 0),
                  );
                if (!learned) {
                  send(commandNotice(messages.text(324)));
                  return;
                }
                const result = await fixedCharge(
                  current,
                  "reset-skills",
                  resetSkillsSettings,
                  { level: 321, money: 322 },
                  "reset-skills",
                );
                if (!result || characters.world.actors.get(current.id) !== current) return;
                const next = (result as { MagicList?: unknown }).MagicList;
                if (typeof next !== "string" || !/^[0-9a-f]{120}$/.test(next))
                  throw Error("Invalid reset skills reply");
                current.hero.MagicList = next;
                send(skills(current.hero, characters.world.heroMagic(current.hero)));
                send(commandNotice(messages.text(325)));
                return;
              }
              const move = moveCommand(text, commandSyntax.move, moveTable);
              if (move.kind === "usage") {
                send(commandNotice(messages.text(193).replace("/move", commandSyntax.move)));
                return;
              }
              if (move.kind === "move") {
                const current = actor,
                  world = characters.world,
                  destination = move.destination;
                world.sync(current);
                const cell = moveCell(destination, (map, x, y) => world.valid(map, x, y), world.gateRandom),
                  refusal = moveRefusal(current.hero.Inventory, destination.map);
                if (conversation !== null || vault !== null || current.travel || current.hero.Life <= 0 || !cell) {
                  send(commandNotice(messages.text(194)));
                  return;
                }
                if (current.hero.PkLevel >= 6 && !allowKillers.move) {
                  send(commandNotice(messages.text(201)));
                  return;
                }
                if (refusal) {
                  send(commandNotice(messages.text(refusal)));
                  return;
                }
                const request = {
                  ...lease,
                  name: current.hero.Name,
                  epoch: current.epoch,
                  request: randomUUID(),
                  revision: inventoryRevision,
                  inventoryHash: createHash("sha256").update(Buffer.from(current.hero.Inventory, "hex")).digest("hex"),
                  destination: destination.name,
                  price: destination.price,
                  minLevel: destination.minLevel,
                  minResets: destination.minResets,
                  minGrandResets: destination.minGrandResets,
                  vipOnly: destination.vipOnly,
                };
                let result;
                for (let attempt = 0; attempt < 2; attempt++) {
                  try {
                    result = await data("move-charge", request);
                    break;
                  } catch (error) {
                    if (attempt === 1 || closed || closing) throw error;
                  }
                }
                if (closed || closing || actor !== current) return;
                if (
                  typeof result?.ok !== "boolean" ||
                  result.Inventory !== current.hero.Inventory ||
                  result.revision !== inventoryRevision + (result.ok ? 1 : 0) ||
                  !Number.isInteger(result.Money) ||
                  result.Money < 0 ||
                  result.Money !== current.hero.Money - (result.ok ? destination.price : 0)
                )
                  throw Error("Invalid move charge reply");
                inventoryRevision = result.revision;
                if (!result.ok) {
                  send(commandNotice(moveChargeMessage(result.reason, messages, result.limit ?? null)));
                  return;
                }
                if (result.Money !== current.hero.Money) send(moneyResult(result.Money));
                current.hero.Money = result.Money;
                // The charge awaited the DataServer: re-check what could have changed meanwhile.
                if (world.actors.get(current.id) !== current || current.hero.Life <= 0 || current.travel) return;
                world.warp(current, destination.map, cell.x, cell.y);
                return;
              }
              if (reset === "usage") {
                send(commandNotice(`Usage: ${resetSyntax}.`));
                return;
              }
              if (reset === "reset") {
                if (conversation !== null) {
                  send(commandNotice(vault !== null ? messages.text(122) : "Close your NPC window first."));
                  return;
                }
                const current = actor,
                  request = {
                    ...lease,
                    name: current.hero.Name,
                    epoch: current.epoch,
                    request: randomUUID(),
                    revision: inventoryRevision,
                  };
                let result;
                for (let attempt = 0; attempt < 2; attempt++) {
                  try {
                    result = await data(grand ? "grand-reset" : "reset", request);
                    break;
                  } catch (error) {
                    if (attempt === 1 || closed || closing) throw error;
                  }
                }
                if (closed || closing || actor !== current) return;
                validateResetReply(current.hero, result, inventoryRevision, grand);
                if (result.ok) {
                  clearInterval(saveTimer);
                  characters.world.remove(current);
                  await flush();
                  const left = await data("leave", { ...lease, name: current.hero.Name, epoch: current.epoch });
                  if (left.ok !== true) throw Error("Reset character release rejected");
                  actor = null;
                  listed.clear();
                  conversation = null;
                  vault = null;
                }
                if (result.Money !== current.hero.Money) send(moneyResult(result.Money));
                inventoryRevision = result.revision;
                send(commandNotice(resetCommandMessage(result.reason, messages, grand, result.limit ?? null)));
                if (result.reason === "item") send(commandNotice(messages.text(310, result.limit, result.itemName)));
                // MSG318: the credits the reset rule added to the account (older cached replies carry none).
                if (result.ok && Number.isSafeInteger(result.creditsAdded) && result.creditsAdded > 0)
                  send(commandNotice(messages.text(318, result.creditsAdded)));
                if (result.ok) send(Buffer.from([0xc1, 5, 0xf1, 2, 1]));
                log(
                  result.ok ? "info" : "debug",
                  result.ok ? (grand ? "character_grand_reset" : "character_reset") : "reset_refused",
                  {
                    connection,
                    character: current.hero.Name,
                    revision: inventoryRevision,
                    reason: result.reason,
                  },
                );
                return;
              }
              const pk = resetCommand(text, commandSyntax.pkClear);
              if (pk !== "unsupported") {
                if (pk === "usage") {
                  send(commandNotice(`Usage: ${commandSyntax.pkClear}.`));
                  return;
                }
                if (conversation !== null) {
                  send(commandNotice(vault !== null ? messages.text(122) : "Close your NPC window first."));
                  return;
                }
                const current = actor,
                  request = {
                    ...lease,
                    name: current.hero.Name,
                    epoch: current.epoch,
                    request: randomUUID(),
                    revision: inventoryRevision,
                  };
                let result;
                for (let attempt = 0; attempt < 2; attempt++) {
                  try {
                    result = await data("pk-clear", request);
                    break;
                  } catch (error) {
                    if (attempt === 1 || closed || closing) throw error;
                  }
                }
                if (closed || closing || actor !== current) return;
                validatePkClearReply(current.hero, result, inventoryRevision);
                if (result.Money !== current.hero.Money) send(moneyResult(result.Money));
                current.hero.Money = result.Money;
                inventoryRevision = result.revision;
                if (result.ok) characters.world.pkLevel(current, result.PkLevel);
                send(commandNotice(pkClearMessage(result.reason, messages, result.limit ?? null)));
                log(result.ok ? "info" : "debug", result.ok ? "pk_cleared" : "pk_clear_refused", {
                  connection,
                  character: current.hero.Name,
                  revision: inventoryRevision,
                  reason: result.reason,
                });
                return;
              }
              const stat = statCommand(text, commandSyntax.add);
              if (stat.kind === "usage") {
                send(commandNotice(`Usage: ${stat.command} <points>.`));
                return;
              }
              if (stat.kind === "add") {
                if (conversation !== null) {
                  send(commandNotice(vault !== null ? messages.text(122) : "Close your NPC window first."));
                  return;
                }
                const current = actor,
                  request = {
                    ...lease,
                    name: current.hero.Name,
                    epoch: current.epoch,
                    request: randomUUID(),
                    revision: inventoryRevision,
                    stat: stat.stat,
                    amount: stat.amount,
                  };
                let result;
                for (let attempt = 0; attempt < 2; attempt++) {
                  try {
                    result = await data("add-stats", request);
                    break;
                  } catch (error) {
                    if (attempt === 1 || closed || closing) throw error;
                  }
                }
                if (closed || closing || actor !== current) return;
                const next = validateStatReply(current.hero, stat, result, inventoryRevision);
                if (next.Money !== current.hero.Money) send(moneyResult(next.Money));
                for (const key of statReplyFields) current.hero[key] = next[key];
                inventoryRevision = result.revision;
                send(
                  commandNotice(
                    statCommandMessage(
                      result.reason,
                      messages,
                      stat.stat,
                      result.limit ?? null,
                      result[statNames[stat.stat]!],
                    ),
                  ),
                );
                log(result.ok ? "info" : "debug", result.ok ? "stats_added" : "stat_add_refused", {
                  connection,
                  character: current.hero.Name,
                  revision: inventoryRevision,
                  reason: result.reason,
                });
                return;
              }
              const command = vaultCommand(plain, commandSyntax.vault);
              if (command.kind === "unsupported" && relayChat(characters.world, actor, plain)) return;
              if (characters.world.trades.isOpen(actor)) {
                send(commandNotice("Close your trade window first."));
                return;
              }
              if (command.kind !== "select") {
                send(
                  commandNotice(
                    command.kind === "usage"
                      ? messages.text(121).replace("/vault", commandSyntax.vault)
                      : "Unsupported chat command.",
                  ),
                );
                return;
              }
              if (conversation !== null) {
                send(commandNotice(vault !== null ? messages.text(122) : "Close your NPC window first."));
                return;
              }
              const current = actor,
                request = {
                  ...lease,
                  name: current.hero.Name,
                  epoch: current.epoch,
                  request: randomUUID(),
                  revision: inventoryRevision,
                  bank: command.bank,
                };
              let result;
              for (let attempt = 0; attempt < 2; attempt++) {
                try {
                  result = await data("vault-select", request);
                  break;
                } catch (error) {
                  if (attempt === 1 || closed || closing) throw error;
                }
              }
              if (closed || closing || actor !== current) return;
              const changed = result?.reason === "selected",
                ok = ["selected", "already_selected"].includes(result?.reason),
                message = vaultCommandMessage(
                  result?.reason,
                  result?.bank,
                  messages,
                  result?.limit ?? null,
                  commandSyntax.vault,
                );
              if (
                typeof result?.ok !== "boolean" ||
                result.ok !== ok ||
                result.Inventory !== current.hero.Inventory ||
                !Number.isInteger(result.bank) ||
                result.bank < 0 ||
                result.bank > 10 ||
                (ok && result.bank !== command.bank) ||
                !Number.isInteger(result.Money) ||
                result.Money < 0 ||
                result.Money > current.hero.Money ||
                (!changed && result.Money !== current.hero.Money) ||
                result.revision !== inventoryRevision + (changed ? 1 : 0) ||
                !/^[a-f0-9]{64}$/.test(result.vaultHash)
              )
                throw Error("Invalid vault selection reply");
              if (current.hero.Money !== result.Money) send(moneyResult(result.Money));
              current.hero.Money = result.Money;
              inventoryRevision = result.revision;
              vault = null;
              send(commandNotice(message));
              log(ok ? "info" : "debug", ok ? "vault_selected" : "vault_selection_refused", {
                connection,
                character: current.hero.Name,
                revision: inventoryRevision,
                reason: result.reason,
              });
              return;
            }
            if (plain[2] === 0x30 && plain.length === 5) {
              if (wire[0] !== 0xc3) throw Error("NPC talk requires encryption");
              if (conversation) return;
              const merchant = characters.world.merchant(actor, plain.readUInt16BE(3));
              if (!merchant) return;
              const current = actor;
              if (merchant.buffer) {
                await talkToBuffer(current, merchant.buffer);
                return;
              }
              if (merchant.shop === 11) {
                let result;
                for (let attempt = 0; attempt < 2; attempt++) {
                  try {
                    result = await data("vault", { ...lease, name: current.hero.Name, epoch: current.epoch });
                    break;
                  } catch {
                    if (attempt === 1) {
                      log("warn", "vault_open_refused", { connection, character: current.hero.Name });
                      return;
                    }
                  }
                }
                if (closed || closing || actor !== current) return;
                if (!result || result.revision !== inventoryRevision) throw Error("Invalid vault revision");
                const next = validateHero({ ...current.hero, Money: result.Money }),
                  snapshot = validateVault(result),
                  packets = vaultOpenPackets(snapshot, next.Money);
                current.hero.Money = next.Money;
                vault = snapshot;
                warehouseMoney = snapshot.WarehouseMoney;
                conversation = { merchant: merchant.id, expires: performance.now() + 60000 };
                for (const packet of packets) send(packet);
                log("info", "vault_opened", { connection, character: current.hero.Name });
                return;
              }
              const stock = await data("stock", {
                ...lease,
                name: current.hero.Name,
                epoch: current.epoch,
                shop: merchant.shop,
              });
              if (closed || closing || actor !== current) return;
              const packet = shopItems(stock.items);
              if (!stock.items.length) return;
              conversation = { merchant: merchant.id, expires: performance.now() + 60000 };
              send(shopTalk());
              send(packet);
              log("debug", "shop_opened", { connection, character: current.hero.Name });
              return;
            }
            if (plain[2] === 0x23 || plain[2] === 0x22) {
              const packet = plain,
                kind = plain[2] === 0x23 ? "drop" : "pickup";
              if (wire[0] !== 0xc3 || plain.length !== (kind === "drop" ? 6 : 5))
                throw Error("Ground transfer requires source C3");
              await ready;
              const current = actor,
                ground = characters.world.ground,
                slot = kind === "drop" ? plain[5]! : plain.readUInt16BE(3);
              const refused = () => send(kind === "drop" ? dropResult(slot) : pickupRefused());
              const merchant =
                conversation && conversation.expires > performance.now()
                  ? characters.world.merchant(current, conversation.merchant)
                  : null;
              if (kind === "drop" && slot >= 76) throw Error("Invalid ground origin slot");
              if (
                slot >= (kind === "drop" ? 76 : 300) ||
                characters.world.trades.isOpen(current) ||
                (conversation !== null && (!merchant || merchant.shop === 11))
              ) {
                refused();
                return;
              }
              await ground.run(async () => {
                try {
                  if (closed || closing || actor !== current) return;
                  characters.world.sync(current);
                  const target = kind === "pickup" ? ground.get(current.hero.MapNumber, slot) : undefined,
                    x = kind === "drop" ? packet[3]! : current.hero.MapPosX,
                    y = kind === "drop" ? packet[4]! : current.hero.MapPosY;
                  if (
                    (kind === "drop" && !characters.world.valid(current.hero.MapNumber, x, y)) ||
                    (kind === "pickup" && (!target || Math.abs(target.x - x) > 2 || Math.abs(target.y - y) > 2))
                  ) {
                    refused();
                    return;
                  }
                  const previous = Buffer.from(current.hero.Inventory, "hex"),
                    request = {
                      ...lease,
                      name: current.hero.Name,
                      epoch: current.epoch,
                      request: randomUUID(),
                      revision: inventoryRevision,
                      kind,
                      slot,
                      map: current.hero.MapNumber,
                      x,
                      y,
                      inventoryHash: createHash("sha256").update(previous).digest("hex"),
                      ...(target ? { key: target.key } : {}),
                      ...(kind === "pickup" ? { partyNames: characters.world.parties.mates(current) } : {}),
                    };
                  let result;
                  for (let attempt = 0; attempt < 2; attempt++) {
                    try {
                      result = await data("ground-transfer", request);
                      break;
                    } catch (error) {
                      if (attempt === 1 || closed || closing) throw error;
                    }
                  }
                  if (
                    !result ||
                    typeof result.ok !== "boolean" ||
                    result.revision !== inventoryRevision + (result.ok ? 1 : 0) ||
                    result.worldRevision !== ground.revision + (result.ok ? 1 : 0)
                  )
                    throw Error("Invalid ground transfer reply");
                  const next = validateHero({ ...current.hero, Inventory: result.Inventory, Money: result.Money });
                  if (!result.ok) {
                    if (
                      next.Inventory !== current.hero.Inventory ||
                      next.Money !== current.hero.Money ||
                      result.ground !== null
                    )
                      throw Error("Uncommitted ground mutation");
                    refused();
                    return;
                  }
                  const item = validateGround(result.ground),
                    expected = Buffer.from(previous);
                  if (item.map !== current.hero.MapNumber) throw Error("Ground map changed");
                  if (kind === "drop") {
                    if (
                      next.Money !== current.hero.Money ||
                      item.money !== undefined ||
                      result.slot !== slot ||
                      item.x !== x ||
                      item.y !== y ||
                      item.item !== previous.subarray(slot * 10, slot * 10 + 10).toString("hex")
                    )
                      throw Error("Invalid dropped item");
                    expected.fill(255, slot * 10, slot * 10 + 10);
                  } else if (item.money !== undefined) {
                    if (
                      !target ||
                      target.key !== item.key ||
                      target.money !== item.money ||
                      target.slot !== item.slot ||
                      result.slot !== 254 ||
                      next.Money !== Math.min(2000000000, current.hero.Money + item.money)
                    )
                      throw Error("Invalid Zen pickup");
                  } else {
                    if (
                      next.Money !== current.hero.Money ||
                      !target ||
                      item.key !== target.key ||
                      item.item !== target.item ||
                      item.slot !== target.slot ||
                      !Number.isInteger(result.slot) ||
                      result.slot < 12 ||
                      result.slot >= 76 ||
                      !previous.subarray(result.slot * 10, result.slot * 10 + 10).every((n) => n === 255)
                    )
                      throw Error("Invalid picked item");
                    Buffer.from(item.item, "hex").copy(expected, result.slot * 10);
                  }
                  if (expected.toString("hex") !== next.Inventory) throw Error("Invalid ground inventory delta");
                  current.hero = next;
                  inventoryRevision = result.revision;
                  if (kind === "drop") {
                    ground.add(item, result.worldRevision);
                    send(dropResult(slot, true));
                    if (slot < 7) {
                      const packet = equipmentChange(next, id, slot);
                      send(packet);
                      if (characters.world.actors.get(current.id) === current)
                        characters.world.equipmentChanged(current, packet);
                    }
                    ground.refresh(characters.world.actors, item.key);
                  } else {
                    ground.remove(item, result.worldRevision);
                    send(item.money !== undefined ? moneyResult(next.Money) : pickupResult(result.slot, item.item));
                    ground.refresh(characters.world.actors);
                  }
                } catch (error) {
                  await ground.reconcile();
                  throw error;
                }
              });
              return;
            }
            if (plain[2] === 0x26) {
              if (wire[0] !== 0xc3 || plain.length !== 5) throw Error("Potion use requires encrypted26");
              const current = actor,
                slot = plain[3]!,
                merchant =
                  conversation && conversation.expires > performance.now()
                    ? characters.world.merchant(current, conversation.merchant)
                    : null;
              if (
                slot < 12 ||
                slot >= 76 ||
                plain[4] !== 0 ||
                characters.world.trades.isOpen(current) ||
                (conversation !== null && (!merchant || merchant.shop === 11)) ||
                !characters.world.combatProfile(current)
              ) {
                send(potionRefused(current.hero.Life));
                return;
              }
              const bytes = Buffer.from(current.hero.Inventory, "hex"),
                definition = bytes[slot * 10]! | ((bytes[slot * 10 + 7]! & 128) << 1),
                request = {
                  ...lease,
                  name: current.hero.Name,
                  epoch: current.epoch,
                  request: randomUUID(),
                  revision: inventoryRevision,
                  slot,
                  life: current.hero.Life,
                  mana: current.hero.Mana,
                  inventoryHash: createHash("sha256").update(bytes).digest("hex"),
                };
              if (learnedSkillId(definition) !== null) {
                const item = characters.world.itemDefinition(definition),
                  skill = characters.world.skillDefinition(learnedSkillId(definition)!);
                if (!item || !skill) {
                  send(potionRefused(current.hero.Life));
                  return;
                }
                const learningRequest = {
                  ...lease,
                  name: current.hero.Name,
                  epoch: current.epoch,
                  request: request.request,
                  revision: inventoryRevision,
                  slot,
                  definition,
                  learningHash: scrollFingerprint(item, skill),
                  inventoryHash: request.inventoryHash,
                  magicHash: createHash("sha256").update(Buffer.from(current.hero.MagicList, "hex")).digest("hex"),
                };
                let result;
                for (let attempt = 0; attempt < 2; attempt++) {
                  try {
                    result = await data("learn-scroll", learningRequest);
                    break;
                  } catch (error) {
                    if (attempt === 1 || closed || closing) throw error;
                  }
                }
                if (closed || closing || actor !== current) return;
                const reply = scrollReply(current.hero, result, inventoryRevision, slot, item, skill);
                current.hero = reply.next;
                inventoryRevision = result.revision;
                for (const packet of reply.packets) send(packet);
                return;
              }
              const kind = definition < 452 ? 0 : 1,
                remaining = Math.ceil(potionReadyAt[kind]! - performance.now());
              if (remaining > 0) {
                send(potionRefused(current.hero.Life));
                send(commandNotice(messages.text(kind === 0 ? 277 : 278, remaining)));
                return;
              }
              const before = current.hero.Inventory;
              let result;
              for (let attempt = 0; attempt < 2; attempt++) {
                try {
                  result = await data("use-potion", request);
                  break;
                } catch (error) {
                  if (attempt === 1 || closed || closing) throw error;
                }
              }
              if (closed || closing || actor !== current) return;
              const reply = potionReply(
                current.hero,
                result,
                inventoryRevision,
                slot,
                current.ability!,
                characters.world.itemDefinition(definition),
                potionSettings,
              );
              current.hero = reply.next;
              if (reply.next.Inventory !== before)
                potionReadyAt[definition < 452 ? 0 : 1] =
                  performance.now() + (definition < 452 ? potionSettings.healDelayMs : potionSettings.manaDelayMs);
              if (reply.fillLife) current.potionFill = reply.fillLife;
              inventoryRevision = result.revision;
              for (const packet of reply.packets) send(packet);
              return;
            }
            if (plain[2] === 0x34 && plain.length === 5) {
              const current = actor,
                slot = plain[3]!,
                mode = plain[4]!,
                merchant =
                  conversation && conversation.expires > performance.now()
                    ? characters.world.merchant(current, conversation.merchant)
                    : null;
              if (
                (mode !== 0 && mode !== 1) ||
                (slot !== 255 && slot >= 76) ||
                (mode === 0 && merchant?.shop !== 0) ||
                (mode === 1 && (conversation !== null || current.hero.cLevel < 50))
              ) {
                send(repairResult());
                return;
              }
              const previous = Buffer.from(current.hero.Inventory, "hex"),
                request = {
                  ...lease,
                  name: current.hero.Name,
                  epoch: current.epoch,
                  request: randomUUID(),
                  revision: inventoryRevision,
                  slot,
                  mode,
                };
              let result;
              for (let attempt = 0; attempt < 2; attempt++) {
                try {
                  result = await data("repair", request);
                  break;
                } catch (error) {
                  if (attempt === 1 || closed || closing) throw error;
                }
              }
              if (closed || closing || actor !== current) return;
              if (
                !result ||
                typeof result.ok !== "boolean" ||
                !Array.isArray(result.repairs) ||
                result.repairs.length > 76 ||
                result.ok !== result.repairs.length > 0 ||
                result.revision !== inventoryRevision + (result.ok ? 1 : 0)
              )
                throw Error("Invalid repair reply");
              const next = validateHero({ ...current.hero, Inventory: result.Inventory, Money: result.Money }),
                expected = Buffer.from(previous),
                updates = new Map<number, { durability: number; money: number }>();
              let balance = current.hero.Money,
                last = -1;
              for (const update of result.repairs) {
                repairedDurability(update.slot, update.durability);
                if (
                  update.slot <= last ||
                  (slot !== 255 && update.slot !== slot) ||
                  !Number.isInteger(update.money) ||
                  update.money < 1 ||
                  update.money >= balance
                )
                  throw Error("Invalid repair update");
                expected[update.slot * 10 + 2] = update.durability;
                updates.set(update.slot, update);
                balance = update.money;
                last = update.slot;
              }
              if (next.Money !== balance || next.Inventory !== expected.toString("hex"))
                throw Error("Invalid repair mutation");
              current.hero.Inventory = next.Inventory;
              current.hero.Money = next.Money;
              inventoryRevision = result.revision;
              const targets =
                slot === 255
                  ? Array.from({ length: 76 }, (_, i) => i).filter(
                      (i) => (previous[i * 10]! | ((previous[i * 10 + 7]! & 128) << 1)) !== 511,
                    )
                  : [slot];
              for (const at of targets) {
                const update = updates.get(at);
                if (update) send(repairedDurability(at, update.durability));
                send(repairResult(update?.money ?? 0));
              }
              return;
            }
            if ((plain[2] === 0x32 || plain[2] === 0x33) && plain.length === 4) {
              if (wire[0] !== 0xc3) throw Error("Commerce requires encryption");
              const kind = plain[2] === 0x32 ? "buy" : "sell",
                current = actor,
                merchant =
                  conversation && conversation.expires > performance.now()
                    ? characters.world.merchant(current, conversation.merchant)
                    : null;
              if (merchant?.shop === 11) {
                send(kind === "buy" ? purchaseResult(current.hero, 255, false) : saleResult(0, false));
                return;
              }
              if (!merchant) {
                conversation = null;
                vault = null;
                send(kind === "buy" ? purchaseResult(current.hero, 255, false) : saleResult(0, false));
                return;
              }
              const previousInventory = current.hero.Inventory,
                previousMoney = current.hero.Money;
              const request = {
                ...lease,
                name: current.hero.Name,
                epoch: current.epoch,
                request: randomUUID(),
                revision: inventoryRevision,
                shop: merchant.shop,
                kind,
                slot: plain[3]!,
              };
              let result;
              for (let attempt = 0; attempt < 2; attempt++) {
                try {
                  result = await data("commerce", request);
                  break;
                } catch (error) {
                  if (attempt === 1 || closed || closing) throw error;
                }
              }
              if (closed || closing || actor !== current) return;
              if (
                !result ||
                typeof result.ok !== "boolean" ||
                result.revision !== inventoryRevision + (result.ok ? 1 : 0) ||
                !Number.isInteger(result.Money) ||
                result.Money < 0 ||
                result.Money > 2000000000 ||
                (result.ok &&
                  result.quantityUpdate == null &&
                  (!Number.isInteger(result.slot) || result.slot < 12 || result.slot >= 76))
              )
                throw Error("Invalid commerce reply");
              const next = validateHero({ ...current.hero, Inventory: result.Inventory, Money: result.Money });
              if (result.quantityUpdate != null) {
                const update = result.quantityUpdate;
                if (
                  !result.ok ||
                  kind !== "buy" ||
                  result.slot !== 255 ||
                  !Number.isInteger(update.slot) ||
                  update.slot < 12 ||
                  update.slot >= 76 ||
                  !Number.isInteger(update.quantity) ||
                  update.quantity < 2 ||
                  update.quantity > 3 ||
                  Buffer.from(next.Inventory, "hex")[update.slot * 10 + 2] !== update.quantity
                )
                  throw Error("Invalid merged purchase");
                send(quantityResult(update.slot, update.quantity));
              }
              current.hero.Inventory = next.Inventory;
              current.hero.Money = next.Money;
              inventoryRevision = result.revision;
              if ((kind === "buy" && result.ok) || (!result.ok && previousMoney !== next.Money))
                send(moneyResult(next.Money));
              send(kind === "buy" ? purchaseResult(next, result.slot, result.ok) : saleResult(next.Money, result.ok));
              if (!result.ok && previousInventory !== next.Inventory) send(inventory(next));
              log(result.ok ? "info" : "debug", result.ok ? "shop_transaction_committed" : "shop_transaction_refused", {
                connection,
                character: next.Name,
                operation: kind,
                revision: inventoryRevision,
                reason: result.reason,
              });
              return;
            }
            if (plain[2] === 0x24 && plain.length === 11) {
              if (wire[0] !== 0xc3) throw Error("Inventory move requires encryption");
              if (plain[3] === 1 || plain[9] === 1 || characters.world.trades.isOpen(actor)) {
                await tradeMove(actor, plain);
                return;
              }
              if (plain[3] === 2 || plain[9] === 2) {
                const current = actor,
                  merchant =
                    conversation && conversation.expires > performance.now()
                      ? characters.world.merchant(current, conversation.merchant)
                      : null;
                if (!vault || merchant?.shop !== 11) {
                  conversation = null;
                  vault = null;
                  send(inventoryMoveResult(current.hero, 0, false));
                  return;
                }
                const request = {
                  ...lease,
                  name: current.hero.Name,
                  epoch: current.epoch,
                  request: randomUUID(),
                  revision: inventoryRevision,
                  vaultHash: vault.vaultHash,
                  sourceLocation: plain[3]!,
                  destinationLocation: plain[9]!,
                  source: plain[4]!,
                  destination: plain[10]!,
                  item: plain.subarray(5, 9).toString("hex"),
                };
                // Unsupported container/equipment locations refuse without entering persistence.
                if (
                  ![
                    [0, 2],
                    [2, 0],
                    [2, 2],
                  ].some(([a, b]) => a === request.sourceLocation && b === request.destinationLocation) ||
                  request.source < (request.sourceLocation === 0 ? 12 : 0) ||
                  request.source >= (request.sourceLocation === 0 ? 76 : 120) ||
                  request.destination < (request.destinationLocation === 0 ? 12 : 0) ||
                  request.destination >= (request.destinationLocation === 0 ? 76 : 120) ||
                  (request.sourceLocation === request.destinationLocation && request.source === request.destination)
                ) {
                  send(inventoryMoveResult(current.hero, 0, false));
                  return;
                }
                let result;
                for (let attempt = 0; attempt < 2; attempt++) {
                  try {
                    result = await data("vault-move", request);
                    break;
                  } catch (error) {
                    if (attempt === 1 || closed || closing) throw error;
                  }
                }
                if (closed || closing || actor !== current) return;
                if (
                  !result ||
                  typeof result.ok !== "boolean" ||
                  result.revision !== inventoryRevision + (result.ok ? 1 : 0)
                )
                  throw Error("Invalid vault move revision");
                const next = validateHero({ ...current.hero, Inventory: result.Inventory, Money: result.Money }),
                  snapshot = validateVault(result),
                  packets = vaultMovePackets(current.hero, vault, request, result);
                current.hero.Inventory = next.Inventory;
                current.hero.Money = next.Money;
                inventoryRevision = result.revision;
                vault = snapshot;
                warehouseMoney = snapshot.WarehouseMoney;
                for (const packet of packets) send(packet);
                log(result.ok ? "info" : "debug", result.ok ? "vault_item_moved" : "vault_move_refused", {
                  connection,
                  character: current.hero.Name,
                  revision: inventoryRevision,
                  reason: result.reason,
                });
                return;
              }
              if (plain[3] !== 0 || plain[9] !== 0) {
                send(inventoryMoveResult(actor.hero, 0, false));
                return;
              }
              const current = actor,
                source = plain[4]!,
                destination = plain[10]!,
                previous = current.hero.Inventory;
              const request = {
                ...lease,
                name: current.hero.Name,
                epoch: current.epoch,
                request: randomUUID(),
                revision: inventoryRevision,
                source,
                destination,
                item: plain.subarray(5, 9).toString("hex"),
              };
              let result;
              for (let attempt = 0; attempt < 2; attempt++) {
                try {
                  result = await data("move", request);
                  break;
                } catch (error) {
                  if (attempt === 1 || closed || closing) throw error;
                }
              }
              if (closed || closing || actor !== current) return;
              if (
                !result ||
                typeof result.ok !== "boolean" ||
                result.revision !== inventoryRevision + (result.ok ? 1 : 0)
              )
                throw Error("Invalid inventory move result");
              const next = validateHero({ ...current.hero, Inventory: result.Inventory });
              const stackPackets =
                result.merge != null
                  ? inventoryStackPackets(
                      Buffer.from(previous, "hex"),
                      Buffer.from(next.Inventory, "hex"),
                      source,
                      destination,
                      Buffer.from(request.item, "hex"),
                      result.merge,
                    )
                  : null;
              if (stackPackets && !result.ok) throw Error("Stack mutation without committed result");
              const wingBefore = wingBonus(current.hero.Inventory);
              current.hero.Inventory = next.Inventory;
              inventoryRevision = result.revision;
              if (stackPackets) for (const packet of stackPackets) send(packet);
              else send(inventoryMoveResult(current.hero, destination, result.ok));
              if (result.ok) {
                log("info", result.merge ? "inventory_stacked" : "inventory_moved", {
                  connection,
                  account: lease.account,
                  character: current.hero.Name,
                  revision: inventoryRevision,
                });
                for (const slot of [source, destination])
                  if (slot <= 8) characters.world.equipmentChanged(current, equipmentChange(current.hero, id, slot));
                const wingAfter = wingBonus(current.hero.Inventory);
                if (wingBefore.life !== wingAfter.life || wingBefore.mana !== wingAfter.mana) {
                  // AddLife/AddMana changed: the client gets the new maxima and, when the cap fell below the
                  // current value, the Life/Mana the DataServer clamped durably.
                  if (Number.isFinite(result.Life) && Number.isFinite(result.Mana)) {
                    current.hero.Life = result.Life;
                    current.hero.Mana = result.Mana;
                  }
                  for (const packet of maximumPackets(current.hero, maximumAbility(current.hero))) send(packet);
                  const life = Buffer.from([0xc1, 7, 0x26, 0xff, 0, 0, 0]);
                  life.writeUInt16BE(Math.trunc(current.hero.Life) & 65535, 4);
                  send(life);
                  send(manaRegenerationPacket(current.hero.Mana, current.ability ?? 0));
                }
                if (source < 12 || destination < 12)
                  send(skills(current.hero, characters.world.heroMagic(current.hero)));
              } else {
                log("debug", "inventory_move_refused", {
                  connection,
                  character: current.hero.Name,
                  reason: result.reason,
                });
                if (previous !== next.Inventory) send(inventory(next));
              }
              return;
            }

            if (plain[2] === 0x02) {
              relayWhisper(characters.world, actor, plain);
              return;
            }
            if (characters.world.trades.isOpen(actor) && [0x30, 0x32, 0x33, 0x34, 0x81, 0x82, 0x83].includes(plain[2]!))
              return;
            if (plain[2] === 0x36) {
              characters.world.trades.request(actor, parseTradeRequest(plain, wire[0]!));
              return;
            }
            if (plain[2] === 0x37) {
              characters.world.trades.answer(actor, parseTradeAnswer(plain, wire[0]!));
              return;
            }
            if (plain[2] === 0x3a) {
              characters.world.trades.money(actor, parseTradeMoney(plain, wire[0]!));
              return;
            }
            if (plain[2] === 0x3c) {
              await characters.world.trades.ready(actor, parseTradeReady(plain, wire[0]!));
              return;
            }
            if (plain[2] === 0x3d && isTradeCancel(plain, wire[0]!)) {
              characters.world.trades.cancel(actor);
              return;
            }
            if (plain[2] === 0x40) {
              const target = parsePartyRequest(plain, wire[0]!);
              characters.world.parties.request(actor, target);
              return;
            }
            if (plain[2] === 0x41) {
              const answer = parsePartyAnswer(plain, wire[0]!);
              characters.world.parties.answer(actor, answer.accept, answer.inviter);
              return;
            }
            if (plain[2] === 0x42 && isPartyRosterRequest(plain, wire[0]!)) {
              characters.world.parties.roster(actor);
              return;
            }
            if (plain[2] === 0x43) {
              characters.world.parties.remove(actor, parsePartyRemove(plain, wire[0]!));
              return;
            }
            if (plain[2] === 0x15) {
              const attack = normalAttack(plain, wire[0]!);
              if (conversation !== null) return;
              await characters.world.combat.attack(actor, attack.target, attack.direction);
              return;
            }
            if (plain[2] === 0x19) {
              const spell = spellAttack(plain, wire[0]!);
              if (conversation !== null) return;
              if (spell.skill === 16) await characters.world.combat.manaShield(actor, spell.target);
              else if (spell.skill === 18) await characters.world.combat.block(actor);
              else if (spell.skill === 26) await characters.world.combat.heal(actor, spell.target);
              else if (spell.skill === 27 || spell.skill === 28)
                await characters.world.combat.elfBuff(actor, spell.skill, spell.target);
              else await characters.world.combat.spell(actor, spell.skill, spell.target);
              return;
            }
            if (plain[2] === 0x1c && plain.length === 6 && plain[3] !== 0) {
              if (plain[4] !== 0 || plain[5] !== 0) throw Error("Invalid gate request");
              characters.world.moveGate(actor, plain[3]!, conversation !== null || vault !== null);
              return;
            }
            if (plain[2] === 0x1e && plain.length === 8 && plain[7] === 0) {
              if (conversation !== null) return;
              await characters.world.combat.cast(actor, plain[3]!, plain[4]!, plain[5]!, plain[6]!);
              return;
            }
            if (plain[2] === 0x1d && plain.length >= 10 && plain.length === 8 + plain[7]! * 2 && plain[7]! <= 5) {
              if (conversation !== null) return;
              const body = plain,
                targets = Array.from({ length: body[7]! }, (_, i) => body.readUInt16BE(8 + i * 2));
              await characters.world.combat.beattack(actor, body[3]!, targets);
              return;
            }
            if (plain[2] === 0x1c && plain.length === 6 && plain[3] === 0) {
              if (conversation !== null) return;
              await characters.world.teleportSkill(actor, plain[4]!, plain[5]!);
              return;
            }
            if (plain[2] === 0xf3 && plain[3] === 0x12 && plain.length === 4) {
              characters.world.travelReady(actor);
              return;
            }
            if (plain[2] === 0x10) {
              characters.world.move(actor, plain);
              log("debug", "movement_processed", {
                connection,
                character: actor.hero.Name,
                map: actor.hero.MapNumber,
                x: actor.hero.MapPosX,
                y: actor.hero.MapPosY,
                revision: actor.revision,
              });
              return;
            }
            if (plain[2] === 0x11 && plain.length === 5) {
              characters.world.setPosition(actor, plain);
              return;
            }
            if (plain[2] === 0x18) {
              if (wire[0] !== 0xc1) throw Error("Actor action requires C1");
              characters.world.turn(actor, plain);
              return;
            }
            if (plain[2] === 0x81 && plain.length === 8) {
              if (wire[0] !== 0xc1) throw Error("Vault money request requires C1");
              const current = actor,
                merchant =
                  conversation && conversation.expires > performance.now()
                    ? characters.world.merchant(current, conversation.merchant)
                    : null;
              if (!vault || merchant?.shop !== 11) {
                conversation = null;
                vault = null;
                send(vaultMoneyRefused());
                return;
              }
              const request = {
                ...lease,
                name: current.hero.Name,
                epoch: current.epoch,
                request: randomUUID(),
                revision: inventoryRevision,
                vaultHash: vault.vaultHash,
                mode: plain[3]!,
                amount: plain.readInt32LE(4),
              };
              let result;
              for (let attempt = 0; attempt < 2; attempt++) {
                try {
                  result = await data("vault-money", request);
                  break;
                } catch (error) {
                  if (attempt === 1 || closed || closing) throw error;
                }
              }
              if (closed || closing || actor !== current) return;
              if (
                !result ||
                typeof result.ok !== "boolean" ||
                result.revision !== inventoryRevision + (result.ok ? 1 : 0)
              )
                throw Error("Invalid vault money revision");
              const next = validateHero({ ...current.hero, Money: result.Money }),
                snapshot = validateVault(result),
                packets = vaultMoneyPackets(current.hero, vault, request.mode, request.amount, result, vaultMaxZen);
              current.hero.Money = next.Money;
              vault = snapshot;
              warehouseMoney = snapshot.WarehouseMoney;
              inventoryRevision = result.revision;
              for (const packet of packets) send(packet);
              log(result.ok ? "info" : "debug", result.ok ? "vault_money_transferred" : "vault_money_refused", {
                connection,
                character: current.hero.Name,
                revision: inventoryRevision,
                reason: result.reason,
              });
              return;
            }
            if (plain[2] === 0x83 && plain.length === 16) {
              if (wire[0] !== 0xc3) throw Error("Vault PIN requires C3");
              const current = actor,
                merchant =
                  conversation && conversation.expires > performance.now()
                    ? characters.world.merchant(current, conversation.merchant)
                    : null;
              const mode = plain[3]!,
                pin = plain.readInt16LE(4);
              if (!vault || merchant?.shop !== 11 || ![0, 1, 2].includes(mode) || pin < 0 || pin > 9999) {
                send(vaultLock(mode === 0 ? 10 : 13));
                return;
              }
              const request = {
                ...lease,
                name: current.hero.Name,
                epoch: current.epoch,
                request: randomUUID(),
                revision: inventoryRevision,
                vaultHash: vault.vaultHash,
                mode,
                pin,
                personal: plain.subarray(6, 16).toString("hex"),
              };
              let result;
              for (let attempt = 0; attempt < 2; attempt++) {
                try {
                  result = await data("vault-password", request);
                  break;
                } catch (error) {
                  if (attempt === 1 || closed || closing) throw error;
                }
              }
              if (closed || closing || actor !== current) return;
              if (
                !result ||
                typeof result.changed !== "boolean" ||
                typeof result.disconnect !== "boolean" ||
                result.revision !== inventoryRevision + (result.changed ? 1 : 0)
              )
                throw Error("Invalid vault PIN revision");
              const snapshot = validateVault(result),
                packet = vaultLock(result.result);
              if (
                snapshot.Items !== vault.Items ||
                snapshot.WarehouseMoney !== vault.WarehouseMoney ||
                ((result.result === 0 || result.result === 12) && snapshot.Authorized !== true)
              )
                throw Error("Invalid vault PIN result");
              vault = snapshot;
              warehouseMoney = snapshot.WarehouseMoney;
              inventoryRevision = result.revision;
              send(packet);
              log("debug", "vault_password_result", {
                connection,
                character: current.hero.Name,
                result: result.result,
              });
              if (result.disconnect) {
                accepting = false;
                socket.end();
              }
              return;
            }
            if (plain[2] === 0x82 && plain.length === 3) {
              if (wire[0] !== 0xc1) throw Error("Vault close requires C1");
              if (vault) {
                const request = { ...lease, name: actor.hero.Name, epoch: actor.epoch };
                for (let attempt = 0; attempt < 2; attempt++) {
                  try {
                    await data("vault-close", request);
                    break;
                  } catch (error) {
                    if (attempt === 1 || closed || closing) throw error;
                  }
                }
                conversation = null;
                vault = null;
              }
              send(vaultClosed());
              log("debug", "vault_closed", { connection, character: actor.hero.Name });
              return;
            }
            if (plain[2] === 0x31 && plain.length === 3) {
              conversation = null;
              vault = null;
              return;
            }
            if (plain[2] === 0xf3 && plain[3] === 0x30 && plain.length === 28) {
              await data("options", {
                ...lease,
                name: actor.hero.Name,
                epoch: actor.epoch,
                shortcuts: plain.subarray(4, 14).toString("hex"),
                values: [...plain.subarray(14, 19)],
              });
              return;
            }
          }
          throw Error("Unsupported character/world request");
        }
        if (wire[0] !== 0xc3 || ++attempts > 3) throw Error("Login state/encryption mismatch");
        const fields = loginFields(plain);
        if (!fields.version.equals(profile.version) || !fields.serial.equals(profile.serial)) {
          log("warn", "login_rejected", { connection, reason: "version_or_serial_mismatch" });
          accepting = false;
          socket.end(loginResult(6));
          return;
        }
        if (maxOnline > 0 && authenticated.size >= maxOnline) {
          log("warn", "login_rejected", { connection, reason: "server_full" });
          // Like the other refusals the connection stays open so the client can retry (bounded by `attempts`).
          if (!closed) socket.write(loginResult(4));
          return;
        }
        let result: AuthReply;
        try {
          result = await api("/login", {
            account: fields.account,
            password: fields.password,
            owner,
            connection,
            ip: (socket.remoteAddress ?? "").replace(/^::ffff:/, ""),
            server: serverName,
          });
        } catch {
          log("error", "authentication_unavailable", { connection });
          accepting = false;
          if (!closed) socket.end(loginResult(14));
          return;
        }
        if (![0, 1, 2, 3, 5, 14].includes(result.result)) throw Error("Invalid AuthServer result");
        log(result.result === 1 ? "info" : "warn", "login_result", {
          connection,
          result: result.result,
          account: result.account,
        });
        if (result.result === 1) {
          if (
            typeof result.account !== "string" ||
            typeof result.token !== "string" ||
            !Number.isInteger(result.ttlMs) ||
            result.ttlMs! < 500 ||
            result.ttlMs! > 300000
          )
            throw Error("Invalid AuthServer response");
          lease = { account: result.account, owner, connection, token: result.token };
          authenticated.add(connection);
          if (closed || closing) {
            await release();
            return;
          }
          clearTimeout(deadline);
          heartbeat = setInterval(
            () => {
              if (!lease || renewing) return;
              renewing = true;
              void api("/renew", lease)
                .then((r) => {
                  if (r.ok !== true) {
                    log("warn", "session_renewal_rejected", { connection, account: lease?.account });
                    socket.destroy();
                  }
                })
                .catch(() => {
                  log("error", "session_renewal_failed", { connection });
                  socket.destroy();
                })
                .finally(() => {
                  renewing = false;
                });
            },
            Math.max(100, Math.floor(result.ttlMs! / 3)),
          );
          heartbeat.unref();
        }
        if (!closed) socket.write(loginResult(result.result));
      } finally {
        plain?.fill(0);
        wire.fill(0);
        pending--;
      }
    };
    socket.on("data", (chunk) => {
      try {
        for (const wire of framer.push(chunk)) {
          if (++pending > 16) throw Error("Game request queue limit");
          state.tail = state.tail
            .then(() => receive(wire))
            .catch(() => {
              log("warn", "request_rejected", {
                connection,
                account: lease?.account,
                reason: "protocol_or_service_failure",
              });
              accepting = false;
              socket.destroy();
            });
        }
      } catch {
        log("warn", "input_rejected", { connection, reason: "framing_or_queue_limit" });
        accepting = false;
        socket.destroy();
      }
    });
  });
  return {
    server,
    ready,
    async close() {
      closing = true;
      clearInterval(worldTimer);
      clearInterval(newsTimer);
      clearInterval(eventTimer);
      await ready.catch(() => {});
      await characters?.world.close();
      const entries = [...clients.entries()];
      for (const [socket] of entries) socket.destroy();
      await Promise.all(
        entries.map(async ([, state]) => {
          await state.tail;
          await state.release();
        }),
      );
      if (server.listening) await new Promise<void>((yes, no) => server.close((e) => (e ? no(e) : yes())));
    },
  };
}
