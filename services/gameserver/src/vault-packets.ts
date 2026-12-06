import { shopItems, moneyResult } from "./shop-packets.ts";
import type { Hero } from "./character-packets.ts";
export interface VaultSnapshot {
  Items: string;
  WarehouseMoney: number;
  vaultHash: string;
  Protected?: boolean;
  Authorized?: boolean;
}
export interface VaultRequest {
  sourceLocation: number;
  destinationLocation: number;
  source: number;
  destination: number;
  item: string;
}
interface VaultReply extends VaultSnapshot {
  Inventory: string;
  Money: number;
  ok: boolean;
  fee: number;
}
const validMoney = (n: number) => Number.isInteger(n) && n >= 0 && n <= 2000000000;
function feeForLevel(level: number, protectedVault = false) {
  if (!Number.isInteger(level) || level < 1 || level > 400) throw Error("Invalid fee level");
  let fee = Math.max(1, Math.trunc(level * level * 0.1 * 0.4) + (protectedVault ? level * 2 : 0));
  if (fee >= 1000) fee = Math.trunc(fee / 100) * 100;
  else if (fee >= 100) fee = Math.trunc(fee / 10) * 10;
  return fee;
}
export function validateVault(state: VaultSnapshot): VaultSnapshot {
  if (
    !state ||
    !/^[a-f0-9]{2400}$/.test(state.Items) ||
    !/^[a-f0-9]{64}$/.test(state.vaultHash) ||
    !validMoney(state.WarehouseMoney)
  )
    throw Error("Invalid vault state");
  if (
    (state.Protected !== undefined && typeof state.Protected !== "boolean") ||
    (state.Authorized !== undefined && typeof state.Authorized !== "boolean") ||
    (state.Protected && state.Authorized === undefined)
  )
    throw Error("Invalid vault authorization");
  return {
    Items: state.Items,
    WarehouseMoney: state.WarehouseMoney,
    vaultHash: state.vaultHash,
    Protected: state.Protected ?? false,
    Authorized: state.Authorized ?? !state.Protected,
  };
}
/** ProtocolWarehouse.cpp PMSG_MONEY: warehouse LE32 first, carried LE32 second. */
export function vaultBalance(carried: number, stored: number) {
  if (!validMoney(carried) || !validMoney(stored)) throw Error("Invalid vault balance");
  const out = Buffer.from([0xc1, 12, 0x81, 1, 0, 0, 0, 0, 0, 0, 0, 0]);
  out.writeUInt32LE(stored, 4);
  out.writeUInt32LE(carried, 8);
  return out;
}
/** DSProtocol.cpp DGGetWarehouseList -> ProtocolNpc.cpp GCUserWarehouseSend. */
export function vaultOpenPackets(state: VaultSnapshot, money: number) {
  validateVault(state);
  const bytes = Buffer.from(state.Items, "hex"),
    rows: { slot: number; item: string }[] = [];
  for (let slot = 0; slot < 120; slot++) {
    const at = slot * 10;
    if (bytes[at] === 255 && bytes[at + 7]! & 128) continue;
    rows.push({
      slot,
      item: Buffer.from([bytes[at]!, bytes[at + 1]!, bytes[at + 2]!, bytes[at + 7]!]).toString("hex"),
    });
  }
  return [
    Buffer.from([0xc1, 8, 0x30, 2, 0, 0, 0, 0]),
    shopItems(rows),
    vaultBalance(money, state.WarehouseMoney),
    vaultLock(state.Protected ? (state.Authorized ? 12 : 1) : 0),
  ];
}
export function vaultLock(result: number) {
  if (![0, 1, 10, 11, 12, 13].includes(result)) throw Error("Invalid vault lock result");
  return Buffer.from([0xc1, 4, 0x83, result]);
}
export const vaultClosed = () => Buffer.from([0xc1, 3, 0x82]);
/** Validate exact private-peer blob and balance deltas before ACK, including fees.
 * ProtocolItem.cpp CGInventoryItemMove ACK precedes its final money receipt. */
export function vaultMovePackets(hero: Hero, state: VaultSnapshot, input: VaultRequest, reply: VaultReply) {
  validateVault(state);
  validateVault(reply);
  if (!reply || typeof reply.ok !== "boolean" || !/^[a-f0-9]{1520}$/.test(reply.Inventory) || !validMoney(reply.Money))
    throw Error("Invalid vault result");
  const { sourceLocation: from, destinationLocation: to, source, destination } = input;
  if (
    ![
      [0, 2],
      [2, 0],
      [2, 2],
    ].some(([a, b]) => a === from && b === to) ||
    !Number.isInteger(source) ||
    source < (from === 0 ? 12 : 0) ||
    source >= (from === 0 ? 76 : 120) ||
    !Number.isInteger(destination) ||
    destination < (to === 0 ? 12 : 0) ||
    destination >= (to === 0 ? 76 : 120) ||
    (from === to && source === destination) ||
    !/^[a-f0-9]{8}$/.test(input.item)
  )
    throw Error("Invalid vault request");
  const bag = Buffer.from(hero.Inventory, "hex"),
    items = Buffer.from(state.Items, "hex");
  const item = Buffer.from((from === 0 ? bag : items).subarray(source * 10, source * 10 + 10));
  let carried = hero.Money,
    stored = state.WarehouseMoney,
    fee = 0;
  if (reply.ok) {
    if (
      (item[0] === 255 && item[7]! & 128) ||
      !Buffer.from([item[0]!, item[1]!, item[2]!, item[7]!]).equals(Buffer.from(input.item, "hex"))
    )
      throw Error("Invalid vault source");
    const target = (to === 0 ? bag : items).subarray(destination * 10, destination * 10 + 10);
    if (!(target[0] === 255 && target[7]! & 128)) throw Error("Invalid occupied vault target");
    (from === 0 ? bag : items).fill(255, source * 10, source * 10 + 10);
    item.copy(to === 0 ? bag : items, destination * 10);
    if (from === 2 && to === 0) {
      fee = feeForLevel(hero.cLevel, state.Protected);
      if (carried - fee > 0) carried -= fee;
      else if (stored - fee > 0) stored -= fee;
      else throw Error("Invalid fee funds");
    }
  }
  if (
    reply.Inventory !== bag.toString("hex") ||
    reply.Items !== items.toString("hex") ||
    reply.Money !== carried ||
    reply.WarehouseMoney !== stored ||
    reply.fee !== fee ||
    (!reply.ok && reply.vaultHash !== state.vaultHash)
  )
    throw Error("Invalid vault delta");
  if (!reply.ok) {
    return [Buffer.from([0xc1, 9, 0x24, 255, 0, 0, 0, 0, 0])];
  }
  const packets = [Buffer.from([0xc1, 9, 0x24, to, destination, ...Buffer.from(input.item, "hex")])];
  if (fee > 0) packets.push(carried < hero.Money ? moneyResult(carried) : vaultBalance(carried, stored));
  return packets;
}

export const vaultMoneyRefused = () => Buffer.from([0xc1, 12, 0x81, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
/** CGWarehouseMoneyInOut sends fee22FE then final81 when carried Zen pays.
 * Vault-funded fees send the same81 inside the fee branch and again at the end. */
export function vaultMoneyPackets(
  hero: Hero,
  state: VaultSnapshot,
  mode: number,
  amount: number,
  reply: VaultReply,
  limit = 100000000,
) {
  validateVault(state);
  validateVault(reply);
  if (!reply || typeof reply.ok !== "boolean" || reply.Inventory !== hero.Inventory || reply.Items !== state.Items)
    throw Error("Invalid vault money blobs");
  let carried = hero.Money,
    stored = state.WarehouseMoney,
    fee = 0,
    fromCarried = false;
  if (reply.ok) {
    if ((mode !== 0 && mode !== 1) || !Number.isInteger(amount) || amount <= 0 || amount > limit)
      throw Error("Invalid vault money request");
    if (mode === 0) {
      if (amount > carried || stored + amount > limit) throw Error("Invalid vault deposit");
      carried -= amount;
      stored += amount;
    } else {
      if (amount > stored || carried + amount > 2000000000) throw Error("Invalid vault withdrawal");
      carried += amount;
      stored -= amount;
      fee = feeForLevel(hero.cLevel, state.Protected);
      if (carried - fee > 0) {
        carried -= fee;
        fromCarried = true;
      } else if (stored - fee > 0) stored -= fee;
      else throw Error("Invalid vault money fee");
    }
  }
  if (
    !validMoney(reply.Money) ||
    reply.Money !== carried ||
    reply.WarehouseMoney !== stored ||
    reply.fee !== fee ||
    (!reply.ok && reply.vaultHash !== state.vaultHash)
  )
    throw Error("Invalid vault money delta");
  if (!reply.ok) return [vaultMoneyRefused()];
  const final = vaultBalance(carried, stored);
  return mode === 0 ? [final] : fromCarried ? [moneyResult(carried), final] : [final, Buffer.from(final)];
}
