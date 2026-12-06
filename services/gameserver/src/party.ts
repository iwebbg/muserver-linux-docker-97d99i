/** Source PartyClass (PartyClass.cpp, MAX_PARTYUSER 5): slot 0 is the leader. The book is generic over
 * the member identity so the world can key it by Actor and fence stale sessions itself.
 * Differences from the source, recorded in docs/SOURCE_BUG_FIXES.md: member levels are read live
 * (the source keeps stale min/max levels from join time and never lowers them when someone leaves)
 * and no party number is shared between two live parties. */
export const maxPartyMembers = 5;
/** CGPartyRequestRecv (0.96.40): the highest/lowest member may differ from the invitee by at most 130. */
export const maxPartyLevelGap = 130;
export interface Party<M> {
  /** Slot order as in the source: index 0 is the leader; a null slot is free. */
  readonly slots: (M | null)[];
}
export type PartyAdd = { ok: true; slot: number } | { ok: false; reason: "full" | "duplicate" | "in_party" };
export class PartyBook<M extends object> {
  private readonly byMember = new Map<M, Party<M>>();
  private readonly all = new Set<Party<M>>();
  get size() {
    return this.all.size;
  }
  partyOf(member: M): Party<M> | undefined {
    return this.byMember.get(member);
  }
  members(party: Party<M>): M[] {
    return party.slots.filter((m): m is M => m !== null);
  }
  slotOf(member: M): number {
    const party = this.byMember.get(member);
    return party ? party.slots.indexOf(member) : -1;
  }
  leader(party: Party<M>): M | null {
    return party.slots[0] ?? null;
  }
  isLeader(member: M) {
    const party = this.byMember.get(member);
    return !!party && party.slots[0] === member;
  }
  /** PartyClass::Create: the inviter becomes the leader in slot 0. */
  create(leader: M): Party<M> | null {
    if (this.byMember.has(leader)) return null;
    const party: Party<M> = { slots: [leader, null, null, null, null] };
    this.all.add(party);
    this.byMember.set(leader, party);
    return party;
  }
  /** PartyClass::Add: first free slot; refuses duplicates and full parties. */
  add(party: Party<M>, member: M): PartyAdd {
    if (!this.all.has(party)) return { ok: false, reason: "in_party" };
    if (this.byMember.has(member))
      return { ok: false, reason: this.byMember.get(member) === party ? "duplicate" : "in_party" };
    const slot = party.slots.indexOf(null);
    if (slot < 0) return { ok: false, reason: "full" };
    party.slots[slot] = member;
    this.byMember.set(member, party);
    return { ok: true, slot };
  }
  /** CGPartyDelUser: removing the leader's slot or leaving a two-member party ends the party; otherwise
   * only that slot is freed. Returns everyone who stopped being a member. */
  remove(party: Party<M>, slot: number): { removed: M[]; disbanded: boolean } {
    if (!this.all.has(party) || !Number.isInteger(slot) || slot < 0 || slot >= maxPartyMembers || !party.slots[slot])
      return { removed: [], disbanded: false };
    if (slot === 0 || this.members(party).length <= 2) {
      const removed = this.members(party);
      for (const member of removed) this.byMember.delete(member);
      party.slots.fill(null);
      this.all.delete(party);
      return { removed, disbanded: true };
    }
    const member = party.slots[slot]!;
    party.slots[slot] = null;
    this.byMember.delete(member);
    return { removed: [member], disbanded: false };
  }
  /** Departure of a character (disconnect, world exit): removes it by identity. */
  leave(member: M): { removed: M[]; disbanded: boolean; party: Party<M> | null } {
    const party = this.byMember.get(member) ?? null;
    if (!party) return { removed: [], disbanded: false, party: null };
    return { ...this.remove(party, party.slots.indexOf(member)), party };
  }
}
/** Level gate of CGPartyRequestRecv with live member levels. */
export function partyLevelGapOk(levels: readonly number[], invitee: number) {
  if (!levels.length || ![...levels, invitee].every((n) => Number.isInteger(n) && n >= 1 && n <= 400)) return false;
  return (
    Math.max(...levels, invitee) - invitee <= maxPartyLevelGap &&
    invitee - Math.min(...levels, invitee) <= maxPartyLevelGap
  );
}
