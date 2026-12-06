import { withWingBonus } from "./wing-bonus.ts";
import { PartyBook, partyLevelGapOk } from "./party.ts";
import {
  partyLifePacket,
  partyRemovedPacket,
  partyRequestPacket,
  partyResultPacket,
  partyRosterPacket,
  type PartyRow,
} from "./party-packets.ts";
import type { Actor } from "./world.ts";
/** Source gObjInterfaceTimeCheck: an unanswered party request is cancelled after 5 s. */
export const partyRequestTimeoutMs = 5000;
export interface PartyHost {
  readonly actors: ReadonlyMap<number, Actor>;
  /** Same-map viewport distance (the client only lists nearby players; the source accepted any index). */
  near(a: Actor, b: Actor): boolean;
  sync(actor: Actor): void;
  /** Another interface (an open trade) keeps the actor from taking a party request. */
  busy?(actor: Actor): boolean;
}
/** ProtocolParty.cpp request/answer/list/remove over one authoritative party book. Corrections of the
 * source are listed in docs/SOURCE_BUG_FIXES.md: the invitee must be nearby, an answer must match a real
 * pending request, and only live member levels count. */
export class PartyService {
  readonly book = new PartyBook<Actor>();
  private readonly pending = new Map<Actor, { peer: Actor; requester: boolean; at: number }>();
  private readonly host: PartyHost;
  private readonly clock: () => number;
  constructor(host: PartyHost, clock: () => number) {
    this.host = host;
    this.clock = clock;
  }
  private live(actor: Actor) {
    return this.host.actors.get(actor.id) === actor && actor.hero.Life > 0 && !actor.travel;
  }
  private busy(actor: Actor) {
    return actor.busy?.() === true || this.host.busy?.(actor) === true;
  }
  /** An unanswered party request involves the actor (the shared interface slot of the source). */
  hasPending(actor: Actor) {
    return this.pending.has(actor);
  }
  private result(actor: Actor, code: number) {
    actor.send(partyResultPacket(code));
  }
  /** CGPartyRequestRecv. */
  request(actor: Actor, targetId: number) {
    if (!this.live(actor)) return;
    const target = this.host.actors.get(targetId);
    if (!target || target === actor || !this.host.near(actor, target)) return this.result(actor, 3);
    if (!this.live(target) || this.busy(actor) || this.busy(target)) return this.result(actor, 0);
    const own = this.book.partyOf(actor);
    if (own && !this.book.isLeader(actor)) return this.result(actor, 0);
    if (this.pending.has(actor)) return;
    if (this.book.partyOf(target)) return this.result(actor, 4);
    if (this.pending.has(target)) return this.result(actor, 0);
    const levels = own ? this.book.members(own).map((m) => m.hero.cLevel) : [actor.hero.cLevel];
    if (!partyLevelGapOk(levels, target.hero.cLevel)) return this.result(actor, 5);
    const at = this.clock();
    this.pending.set(actor, { peer: target, requester: true, at });
    this.pending.set(target, { peer: actor, requester: false, at });
    target.send(partyRequestPacket(actor.id));
  }
  /** Interface closed for both sides; true when the pair really existed. */
  private release(a: Actor, b: Actor) {
    const had = this.pending.get(a)?.peer === b && this.pending.get(b)?.peer === a;
    if (this.pending.get(a)?.peer === b) this.pending.delete(a);
    if (this.pending.get(b)?.peer === a) this.pending.delete(b);
    return had;
  }
  /** CGPartyRequestResultRecv: only the invitee of a real pending request may answer it. */
  answer(actor: Actor, accept: boolean, inviterId: number) {
    const inviter = this.host.actors.get(inviterId),
      state = this.pending.get(actor);
    if (!inviter || !state || state.requester || state.peer !== inviter || this.pending.get(inviter)?.peer !== actor) {
      return;
    }
    this.release(inviter, actor);
    if (!this.live(inviter) || !this.live(actor)) {
      if (this.live(actor)) this.result(actor, 4);
      return;
    }
    if (!accept) return this.result(inviter, 1);
    const party = this.book.partyOf(inviter) ?? this.book.create(inviter);
    if (!party) return this.result(inviter, 0);
    const added = this.book.add(party, actor);
    if (!added.ok) {
      if (added.reason === "full") {
        this.result(inviter, 2);
        this.result(actor, 2);
      }
      // A freshly created party that nobody joined is discarded again.
      if (this.book.members(party).length === 1) this.book.remove(party, 0);
      return;
    }
    this.sendRoster(party);
  }
  private rows(party: ReturnType<PartyBook<Actor>["partyOf"]> & object): PartyRow[] {
    const out: PartyRow[] = [];
    party.slots.forEach((member, slot) => {
      if (!member || this.host.actors.get(member.id) !== member) return;
      this.host.sync(member);
      const h = member.hero;
      out.push({
        name: h.Name,
        slot,
        map: h.MapNumber,
        x: h.MapPosX,
        y: h.MapPosY,
        life: h.Life,
        maxLife: withWingBonus(h).MaxLife,
      });
    });
    return out;
  }
  /** CGPartyListAll: every member receives the same roster. */
  sendRoster(party: NonNullable<ReturnType<PartyBook<Actor>["partyOf"]>>) {
    const packet = partyRosterPacket(this.rows(party));
    for (const member of this.book.members(party)) if (this.host.actors.get(member.id) === member) member.send(packet);
  }
  /** CGPartyList: a member gets the roster, anyone else an empty answer. */
  roster(actor: Actor) {
    const party = this.book.partyOf(actor);
    actor.send(party ? partyRosterPacket(this.rows(party)) : partyRosterPacket([]));
  }
  /** CGPartyDelUser: the leader may remove anyone, others only themselves. */
  remove(actor: Actor, slot: number) {
    const party = this.book.partyOf(actor);
    if (!party || !party.slots[slot]) return;
    const target = party.slots[slot]!;
    if (!this.book.isLeader(actor) && target !== actor) return;
    this.depart(this.book.remove(party, slot), party);
  }
  private depart(change: { removed: Actor[]; disbanded: boolean }, party: Parameters<PartyService["sendRoster"]>[0]) {
    for (const member of change.removed)
      if (this.host.actors.get(member.id) === member) member.send(partyRemovedPacket());
    if (!change.disbanded && change.removed.length) this.sendRoster(party);
  }
  /** Disconnect / leaving the world: cancel an open request and leave the party like CGPartyDelUser. */
  forget(actor: Actor) {
    const state = this.pending.get(actor);
    if (state) {
      this.release(actor, state.peer);
      if (this.host.actors.get(state.peer.id) === state.peer) this.result(state.peer, 0);
    }
    const left = this.book.leave(actor);
    if (left.party) this.depart(left, left.party);
  }
  /** gObjInterfaceTimeCheck for I_PARTY. */
  tick() {
    const now = this.clock();
    for (const [actor, state] of [...this.pending])
      if (state.requester && now - state.at >= partyRequestTimeoutMs) {
        this.release(actor, state.peer);
        if (this.host.actors.get(actor.id) === actor) this.result(actor, 0);
      }
  }
  /** PartyMemberLifeSend: the one-byte life summary every member receives. */
  sendLife(party: NonNullable<ReturnType<PartyBook<Actor>["partyOf"]>>) {
    const rows = this.rows(party).map((row) => ({ slot: row.slot, life: row.life, maxLife: row.maxLife })),
      packet = partyLifePacket(rows);
    for (const member of this.book.members(party)) if (this.host.actors.get(member.id) === member) member.send(packet);
  }
  /** One-second cadence of gObjSecondProc. */
  lifeTick() {
    const seen = new Set<unknown>();
    for (const actor of this.host.actors.values()) {
      const party = this.book.partyOf(actor);
      if (party && !seen.has(party)) {
        seen.add(party);
        this.sendLife(party);
      }
    }
  }
  /** Names of the other members of the actor's party (ground loot sharing). */
  mates(actor: Actor) {
    const party = this.book.partyOf(actor);
    return party
      ? this.book
          .members(party)
          .filter((m) => m !== actor)
          .map((m) => m.hero.Name)
      : [];
  }
  isMember(actor: Actor) {
    return this.book.partyOf(actor) !== undefined;
  }
  sameParty(a: Actor, b: Actor) {
    const party = this.book.partyOf(a);
    return !!party && party === this.book.partyOf(b);
  }
}
