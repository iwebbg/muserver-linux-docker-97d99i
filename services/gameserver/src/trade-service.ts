import {
  tradeInvitationPacket,
  tradeMoneyLimit,
  tradeMoneyResultPacket,
  tradeOkPacket,
  tradeOtherAddPacket,
  tradeOtherDelPacket,
  tradeOtherMoneyPacket,
  tradeResponsePacket,
  tradeResultPacket,
} from "./trade-packets.ts";
import { moneyResult } from "./shop-packets.ts";
import { inventory } from "./character-packets.ts";
import type { Actor } from "./world.ts";
/** gObjInterfaceTimeCheck: an unanswered trade request is cancelled after 5 s. */
export const tradeRequestTimeoutMs = 5000;
/** One offered item: the inventory slot it still occupies durably and its 10 stored bytes. */
export interface TradeOffer {
  readonly slot: number;
  readonly bytes: Buffer;
  readonly width: number;
  readonly height: number;
}
export interface TradeSettlement {
  readonly a: { actor: Actor; money: number; offers: readonly TradeOffer[] };
  readonly b: { actor: Actor; money: number; offers: readonly TradeOffer[] };
}
export interface TradeHost {
  readonly actors: ReadonlyMap<number, Actor>;
  /** Same-map viewport distance, used to admit a request. */
  near(a: Actor, b: Actor): boolean;
  sync(actor: Actor): void;
  /** Some other interface (party request, NPC window, vault) is open for this actor. */
  busy(actor: Actor): boolean;
  /** The bag item in an inventory slot (12..75) with its grid size, or null. */
  item(actor: Actor, slot: number): { bytes: Buffer; width: number; height: number } | null;
  /** Durably settles an agreed trade; resolves with 1 done, 2 no room or failed. Absent: trading unavailable. */
  settle?: (settlement: TradeSettlement) => Promise<1 | 2>;
  /** Operator policy (DTData/TradeSystem.ini): may players trade on this map? Absent: every map. */
  tradeAllowed?: (map: number) => boolean;
  /** The requester is told why a disabled map refuses (DTData/Messages.ini MSG264..273). */
  tradeDenied?: (actor: Actor, map: number) => void;
}
interface Session {
  peer: Actor;
  open: boolean;
  requester: boolean;
  at: number;
  ready: boolean;
  money: number;
  cells: (TradeOffer | undefined)[];
  map: number[];
  settling: boolean;
}
const empty = 0xff;
/** ProtocolTrade.cpp / UserTrade.cpp over one authoritative table of sessions. Corrections (SOURCE_BUG_FIXES.md):
 * the target must be nearby, every offer change resets both ready flags, only bag items can be offered and
 * the offered items stay in their durable slots until one atomic settlement. */
export class TradeService {
  private readonly sessions = new Map<Actor, Session>();
  private readonly host: TradeHost;
  private readonly clock: () => number;
  constructor(host: TradeHost, clock: () => number) {
    this.host = host;
    this.clock = clock;
  }
  private live(actor: Actor) {
    return this.host.actors.get(actor.id) === actor && actor.hero.Life > 0 && !actor.travel;
  }
  has(actor: Actor) {
    return this.sessions.has(actor);
  }
  /** True while the trade window itself is open (items may move), not while a request is pending. */
  isOpen(actor: Actor) {
    return this.sessions.get(actor)?.open === true;
  }
  /** CGTradeRequestSend. */
  request(actor: Actor, targetId: number) {
    if (!this.live(actor)) return;
    const target = this.host.actors.get(targetId);
    if (!target || target === actor || !this.live(target) || !this.host.near(actor, target)) return;
    if (target.hero.MapNumber === 9) return;
    if (this.host.tradeAllowed?.(target.hero.MapNumber) === false)
      return void this.host.tradeDenied?.(actor, target.hero.MapNumber);
    if (this.sessions.has(actor) || this.host.busy(actor))
      return void actor.send(tradeResponsePacket(3, target.hero.Name, 0, 0));
    if (this.sessions.has(target) || this.host.busy(target))
      return void actor.send(tradeResponsePacket(2, target.hero.Name, 0, 0));
    const at = this.clock(),
      fresh = (peer: Actor, requester: boolean): Session => ({
        peer,
        open: false,
        requester,
        at,
        ready: false,
        money: 0,
        cells: Array(32).fill(undefined),
        map: Array(32).fill(empty),
        settling: false,
      });
    this.sessions.set(actor, fresh(target, true));
    this.sessions.set(target, fresh(actor, false));
    target.send(tradeInvitationPacket(actor.hero.Name));
  }
  private drop(a: Actor, b: Actor) {
    if (this.sessions.get(a)?.peer === b) this.sessions.delete(a);
    if (this.sessions.get(b)?.peer === a) this.sessions.delete(b);
  }
  /** CGTradeResponseRecv: only the invitee of a real pending request may answer it. */
  answer(actor: Actor, accept: boolean) {
    const mine = this.sessions.get(actor),
      peer = mine?.peer,
      theirs = peer ? this.sessions.get(peer) : undefined;
    if (!mine || !peer || mine.open || mine.requester || !theirs || theirs.peer !== actor || theirs.open) return;
    this.host.sync(actor);
    this.host.sync(peer);
    const close =
      Math.abs(actor.hero.MapPosX - peer.hero.MapPosX) <= 2 && Math.abs(actor.hero.MapPosY - peer.hero.MapPosY) <= 2;
    if (!accept || !close || !this.live(actor) || !this.live(peer)) {
      this.drop(actor, peer);
      if (this.live(peer)) peer.send(tradeResponsePacket(0, actor.hero.Name, 0, 0));
      return;
    }
    mine.open = theirs.open = true;
    peer.send(tradeResponsePacket(1, actor.hero.Name, actor.hero.cLevel, 0));
    actor.send(tradeResponsePacket(1, peer.hero.Name, peer.hero.cLevel, 0));
  }
  /** CGTradeCancelButtonRecv: always answers the sender, and closes the pair when there is one. */
  cancel(actor: Actor) {
    const mine = this.sessions.get(actor);
    if (!mine || mine.settling) return void actor.send(tradeResultPacket(0));
    this.close(actor, mine.peer, 0);
  }
  /** Closes both sides with a 0x3D result and restores the zen display of an open window. */
  private close(a: Actor, b: Actor, result: 0 | 1 | 2 | 3) {
    const wasOpen = this.sessions.get(a)?.open === true;
    this.drop(a, b);
    for (const side of [a, b])
      if (this.host.actors.get(side.id) === side) {
        if (wasOpen) {
          // The client moved the offered items out of its bag view: show the durable truth again.
          side.send(moneyResult(side.hero.Money));
          side.send(inventory(side.hero));
        }
        side.send(tradeResultPacket(result));
      }
  }
  /** Disconnect: the partner's window closes, nothing was moved yet. */
  forget(actor: Actor) {
    const mine = this.sessions.get(actor);
    if (!mine || mine.settling) return;
    this.close(actor, mine.peer, 0);
  }
  /** gObjInterfaceTimeCheck for I_TRADE. */
  tick() {
    const now = this.clock();
    for (const [actor, session] of [...this.sessions])
      if (session.requester && !session.open && now - session.at >= tradeRequestTimeoutMs)
        this.close(actor, session.peer, 3);
  }
  private resetReady(actor: Actor, session: Session) {
    const theirs = this.sessions.get(session.peer);
    session.ready = false;
    if (theirs) theirs.ready = false;
    session.peer.send(tradeOkPacket(2));
    actor.send(tradeOkPacket(0));
  }
  /** CGTradeMoneyRecv. */
  money(actor: Actor, amount: number) {
    const mine = this.sessions.get(actor);
    if (!mine?.open || mine.settling || !Number.isInteger(amount) || amount < 0 || amount > tradeMoneyLimit) return;
    if (amount > actor.hero.Money) return;
    mine.money = amount;
    actor.send(moneyResult(actor.hero.Money - amount));
    actor.send(tradeMoneyResultPacket(1));
    this.resetReady(actor, mine);
    mine.peer.send(tradeOtherMoneyPacket(amount));
  }
  /** CGTradeOkButtonRecv. A change of readiness completes the trade when both sides are ready. */
  async ready(actor: Actor, flag: boolean) {
    const mine = this.sessions.get(actor),
      theirs = mine ? this.sessions.get(mine.peer) : undefined;
    if (!mine?.open || !theirs?.open || mine.settling || theirs.settling || !this.live(actor)) return;
    if (flag && !mine.ready) {
      mine.ready = true;
      mine.peer.send(tradeOkPacket(1));
    } else if (!flag && mine.ready) {
      mine.ready = false;
      mine.peer.send(tradeOkPacket(0));
    }
    if (!mine.ready || !theirs.ready) return;
    const peer = mine.peer;
    if (!this.host.settle) return this.close(actor, peer, 2);
    mine.settling = theirs.settling = true;
    let result: 1 | 2 = 2;
    try {
      result = await this.host.settle({
        a: { actor, money: mine.money, offers: mine.cells.filter((c): c is TradeOffer => c !== undefined) },
        b: { actor: peer, money: theirs.money, offers: theirs.cells.filter((c): c is TradeOffer => c !== undefined) },
      });
    } catch {
      result = 2;
    } finally {
      mine.settling = theirs.settling = false;
    }
    this.close(actor, peer, result);
  }
  private free(session: Session, cell: number, width: number, height: number, ignore?: TradeOffer) {
    if ((cell % 8) + width > 8 || Math.trunc(cell / 8) + height > 4) return false;
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const at = cell + y * 8 + x,
          holder = session.map[at]!;
        if (holder !== empty && session.cells[holder] !== ignore) return false;
      }
    return true;
  }
  private paint(session: Session, cell: number, offer: TradeOffer, value: number) {
    for (let y = 0; y < offer.height; y++) for (let x = 0; x < offer.width; x++) session.map[cell + y * 8 + x] = value;
  }
  /** gObjInventoryTradeMove: bag slot to offer cell. Returns the stored bytes on success. */
  offer(actor: Actor, slot: number, cell: number): Buffer | null {
    const mine = this.sessions.get(actor);
    if (!mine?.open || mine.settling || !Number.isInteger(cell) || cell < 0 || cell > 31) return null;
    if (mine.cells.some((o) => o?.slot === slot)) return null;
    const item = this.host.item(actor, slot);
    if (!item || !this.free(mine, cell, item.width, item.height)) return null;
    const offer: TradeOffer = { slot, bytes: Buffer.from(item.bytes), width: item.width, height: item.height };
    mine.cells[cell] = offer;
    this.paint(mine, cell, offer, cell);
    this.resetReady(actor, mine);
    mine.peer.send(tradeOtherAddPacket(cell, offer.bytes));
    return offer.bytes;
  }
  /** gObjTradeTradeMove: one of the player's own cells to another. */
  shift(actor: Actor, from: number, to: number): Buffer | null {
    const mine = this.sessions.get(actor),
      offer = mine?.cells[from];
    if (!mine?.open || mine.settling || !offer || from === to || !Number.isInteger(to) || to < 0 || to > 31)
      return null;
    if (!this.free(mine, to, offer.width, offer.height, offer)) return null;
    this.paint(mine, from, offer, empty);
    mine.cells[from] = undefined;
    mine.cells[to] = offer;
    this.paint(mine, to, offer, to);
    this.resetReady(actor, mine);
    mine.peer.send(tradeOtherDelPacket(from));
    mine.peer.send(tradeOtherAddPacket(to, offer.bytes));
    return offer.bytes;
  }
  /** The offer in a cell, for withdrawing it to a bag slot (the caller moves it durably first). */
  offered(actor: Actor, cell: number) {
    return this.sessions.get(actor)?.cells[cell];
  }
  /** gObjTradeInventoryMove after the durable move succeeded. */
  withdraw(actor: Actor, cell: number) {
    const mine = this.sessions.get(actor),
      offer = mine?.cells[cell];
    if (!mine?.open || mine.settling || !offer) return false;
    this.paint(mine, cell, offer, empty);
    mine.cells[cell] = undefined;
    this.resetReady(actor, mine);
    mine.peer.send(tradeOtherDelPacket(cell));
    return true;
  }
  /** Offers and money of the actor's open window (settlement and tests). */
  offers(actor: Actor) {
    return this.sessions.get(actor)?.cells.filter((c): c is TradeOffer => c !== undefined) ?? [];
  }
  agreedMoney(actor: Actor) {
    return this.sessions.get(actor)?.money ?? 0;
  }
}
