import type { Knex } from "knex";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
export interface LoginInput {
  account: string;
  password: string;
  owner: string;
  connection: string;
  ip: string;
  server: string;
}
export interface LeaseInput {
  account: string;
  owner: string;
  connection: string;
  token: string;
}
export type LoginReply = { result: 0 | 2 | 3 | 5 | 14 } | { result: 1; account: string; token: string; ttlMs: number };
const field = (value: unknown): value is string => typeof value === "string" && /^[\x21-\x7e]{1,10}$/.test(value);
const uuid = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
const digest = (value: string) => createHash("sha256").update(value).digest();
export class Sessions {
  private readonly database: Knex;
  private readonly secret: string;
  readonly ttlMs: number;
  constructor(database: Knex, secret: string, ttlMs = 30000) {
    if (secret.length < 32 || !Number.isInteger(ttlMs) || ttlMs < 500 || ttlMs > 300000)
      throw Error("Invalid session configuration");
    this.database = database;
    this.secret = secret;
    this.ttlMs = ttlMs;
  }
  private token(account: string, owner: string, connection: string) {
    return createHmac("sha256", this.secret).update(`mu-lease-v1:${owner}:${connection}:${account}`).digest("hex");
  }
  private async account(trx: Knex.Transaction, account: string) {
    return trx("MEMB_INFO").whereRaw('lower("memb___id" COLLATE "C") = ?', [account.toLowerCase()]).forUpdate().first();
  }
  async login(input: LoginInput): Promise<LoginReply> {
    if (
      !input ||
      !field(input.account) ||
      !field(input.password) ||
      !uuid(input.owner) ||
      !uuid(input.connection) ||
      isIP(input.ip) !== 4 ||
      typeof input.server !== "string" ||
      !/^[\x20-\x7e]{1,20}$/.test(input.server)
    )
      return { result: 14 };
    return this.database.transaction(async (trx) => {
      const account = await this.account(trx, input.account);
      if (!account) return { result: 2 };
      if (!field(account.memb__pwd) || !timingSafeEqual(digest(account.memb__pwd), digest(input.password)))
        return { result: 0 };
      if (account.bloc_code !== "0") return { result: 5 };
      const id = account.memb___id as string;
      if (!field(id)) return { result: 14 };
      const status = await trx("MEMB_STAT").where("memb___id", id).forUpdate().first();
      const lease = await trx
        .withSchema("mu_runtime")
        .table("session_leases")
        .where("account_id", id)
        .forUpdate()
        .first();
      const now = (await trx.raw("SELECT clock_timestamp() AS now")).rows[0].now as Date;
      const alive = lease && lease.expires_at.getTime() > now.getTime();
      const same = lease && lease.owner_id === input.owner && lease.connection_id === input.connection;
      if (alive && !same) return { result: 3 };
      // Respect online state held by an external/old server with no lease.
      if (!lease && status && status.ConnectStat !== 0) return { result: 3 };
      const token = this.token(id, input.owner, input.connection),
        expires = new Date(now.getTime() + this.ttlMs);
      await trx
        .withSchema("mu_runtime")
        .table("session_leases")
        .insert({
          account_id: id,
          owner_id: input.owner,
          connection_id: input.connection,
          token_hash: digest(token),
          expires_at: expires,
          ...(!(same && alive)
            ? {
                character_name: null,
                character_epoch: null,
                position_revision: 0,
                inventory_revision: 0,
                item_operation_id: null,
                item_operation_hash: null,
                item_operation_result: null,
              }
            : {}),
        })
        .onConflict("account_id")
        .merge();
      await trx("MEMB_STAT")
        .insert({
          memb___id: id,
          ConnectStat: 1,
          ServerName: input.server,
          IP: input.ip,
          ConnectTM: now,
          DisConnectTM: null,
        })
        .onConflict("memb___id")
        .merge(
          same && alive
            ? { ConnectStat: 1, ServerName: input.server, IP: input.ip }
            : { ConnectStat: 1, ServerName: input.server, IP: input.ip, ConnectTM: now, DisConnectTM: null },
        );
      return { result: 1, account: id, token, ttlMs: this.ttlMs };
    });
  }
  private validLease(input: LeaseInput) {
    return (
      input &&
      field(input.account) &&
      uuid(input.owner) &&
      uuid(input.connection) &&
      typeof input.token === "string" &&
      /^[a-f0-9]{64}$/.test(input.token)
    );
  }
  async renew(input: LeaseInput): Promise<boolean> {
    return this.change(input, false);
  }
  async release(input: LeaseInput): Promise<boolean> {
    return this.change(input, true);
  }
  private async change(input: LeaseInput, release: boolean): Promise<boolean> {
    if (!this.validLease(input)) return false;
    return this.database.transaction(async (trx) => {
      const account = await this.account(trx, input.account);
      if (!account) return false;
      const id = account.memb___id;
      await trx("MEMB_STAT").where("memb___id", id).forUpdate().first();
      const lease = await trx
        .withSchema("mu_runtime")
        .table("session_leases")
        .where("account_id", id)
        .forUpdate()
        .first();
      if (
        !lease ||
        lease.owner_id !== input.owner ||
        lease.connection_id !== input.connection ||
        !timingSafeEqual(lease.token_hash, digest(input.token))
      )
        return false;
      if (release) {
        await trx.withSchema("mu_runtime").table("session_leases").where("account_id", id).delete();
        await trx("MEMB_STAT").where("memb___id", id).update({ ConnectStat: 0, DisConnectTM: trx.fn.now() });
        return true;
      }
      const now = (await trx.raw("SELECT clock_timestamp() AS now")).rows[0].now as Date;
      if (lease.expires_at.getTime() <= now.getTime()) return false;
      await trx
        .withSchema("mu_runtime")
        .table("session_leases")
        .where("account_id", id)
        .update({ expires_at: new Date(now.getTime() + this.ttlMs) });
      return true;
    });
  }
  async expire(): Promise<number> {
    const candidates = await this.database
      .withSchema("mu_runtime")
      .table("session_leases")
      .where("expires_at", "<=", this.database.fn.now())
      .select("account_id")
      .limit(64);
    let removed = 0;
    for (const row of candidates)
      await this.database.transaction(async (trx) => {
        const account = await this.account(trx, row.account_id);
        if (!account) return;
        await trx("MEMB_STAT").where("memb___id", row.account_id).forUpdate().first();
        const count = await trx
          .withSchema("mu_runtime")
          .table("session_leases")
          .where("account_id", row.account_id)
          .where("expires_at", "<=", trx.fn.now())
          .delete();
        if (count) {
          await trx("MEMB_STAT")
            .where("memb___id", row.account_id)
            .update({ ConnectStat: 0, DisConnectTM: trx.fn.now() });
          removed++;
        }
      });
    return removed;
  }
}
