import { moveVault, transferVaultMoney, vaultState, type VaultMove } from "./items/vault.ts";
import { characterTemplate, starterItems } from "./character-template.ts";
import { commerce as mutateCommerce, shopStock } from "./items/commerce.ts";
import { moveInventory, storedWarehouse } from "./items/inventory.ts";
import type { ItemCatalog } from "./items/catalog.ts";
import type { Knex } from "knex";
import { createHash, randomUUID } from "node:crypto";
export interface Lease {
  account: string;
  owner: string;
  connection: string;
  token: string;
}
interface VaultOperation extends Lease {
  name: string;
  epoch: string;
  request: string;
  revision: number;
  vaultHash: string;
}
export class DataFailure extends Error {
  readonly status: number;
  constructor(status: number) {
    super("Character operation rejected");
    this.status = status;
  }
}
const columns = [
  "Name",
  "Class",
  "cLevel",
  "LevelUpPoint",
  "Experience",
  "Strength",
  "Dexterity",
  "Vitality",
  "Energy",
  "Inventory",
  "MagicList",
  "Money",
  "Life",
  "MaxLife",
  "Mana",
  "MaxMana",
  "MapNumber",
  "MapPosX",
  "MapPosY",
  "MapDir",
  "PkLevel",
  "CtlCode",
  "DbVersion",
  "Quest",
];
const wireName = (name: unknown): name is string => typeof name === "string" && /^[\x21-\x7e]{4,10}$/.test(name);
function serialize(row: Record<string, unknown>) {
  return {
    ...row,
    Inventory: ((row.Inventory ?? Buffer.alloc(760, 255)) as Buffer).toString("hex"),
    MagicList: (
      (row.MagicList ?? Buffer.from(Array.from({ length: 20 }, () => [255, 0, 0]).flat())) as Buffer
    ).toString("hex"),
    Quest: ((row.Quest ?? Buffer.alloc(50, 255)) as Buffer).toString("hex"),
  };
}
export class Characters {
  private readonly db: Knex;
  private readonly catalog: ItemCatalog | undefined;
  constructor(database: Knex, catalog?: ItemCatalog) {
    this.catalog = catalog;
    this.db = database;
  }
  private async lease(trx: Knex.Transaction, input: Lease) {
    if (
      !input ||
      typeof input.account !== "string" ||
      input.account.length > 10 ||
      typeof input.token !== "string" ||
      !/^[a-f0-9]{64}$/.test(input.token) ||
      typeof input.owner !== "string" ||
      typeof input.connection !== "string"
    )
      throw new DataFailure(403);
    const account = await trx("MEMB_INFO").where("memb___id", input.account).forUpdate().first();
    if (!account || account.bloc_code !== "0") throw new DataFailure(403);
    const status = await trx("MEMB_STAT").where("memb___id", input.account).forUpdate().first();
    if (status?.ConnectStat !== 1) throw new DataFailure(403);
    const row = await trx
      .withSchema("mu_runtime")
      .table("session_leases")
      .where({
        account_id: input.account,
        owner_id: input.owner,
        connection_id: input.connection,
        token_hash: createHash("sha256").update(input.token).digest(),
      })
      .where("expires_at", ">", trx.fn.now())
      .forUpdate()
      .first();
    if (!row) throw new DataFailure(403);
    return row;
  }
  private async slots(trx: Knex.Transaction, account: string) {
    await trx("AccountCharacter").insert({ Id: account }).onConflict("Id").ignore();
    return trx("AccountCharacter").where("Id", account).forUpdate().first();
  }
  async list(input: Lease) {
    return this.db.transaction(async (trx) => {
      await this.lease(trx, input);
      const slots = await this.slots(trx, input.account),
        characters = [];
      for (let i = 1; i <= 5; i++) {
        const name = slots["GameID" + i];
        if (!name) continue;
        const row = await trx("Character").where({ AccountID: input.account, Name: name }).first(columns);
        if (!row || !wireName(row.Name)) throw new DataFailure(409);
        characters.push({ slot: i - 1, ...serialize(row) });
      }
      return { characters };
    });
  }
  async create(input: Lease & { name: string; classCode: number }) {
    const template = characterTemplate(input?.classCode);
    if (!wireName(input?.name) || !template) return { result: 0 };
    try {
      return await this.db.transaction(async (trx) => {
        const lease = await this.lease(trx, input);
        if (lease.character_name) throw new DataFailure(409);
        const slots = await this.slots(trx, input.account);
        let slot = 0;
        while (slot < 5 && slots["GameID" + (slot + 1)]) slot++;
        if (slot === 5) return { result: 0 };
        if (input.classCode === 48) {
          // DSProtocol.cpp roster Magumsa: any owned listed character >=220.
          // Recheck stored rows inside the creation transaction, never trust UI eligibility.
          const names = [1, 2, 3, 4, 5].map((i) => slots["GameID" + i]).filter(Boolean);
          const eligible = await trx("Character")
            .where("AccountID", input.account)
            .whereIn("Name", names)
            .where("cLevel", ">=", 220)
            .orderBy("Name")
            .forUpdate()
            .first("Name");
          if (!eligible) return { result: 0 };
        }
        for (const item of starterItems(input.classCode)) {
          if (!item.serial) continue;
          const reserved = await trx.raw("SELECT mu_runtime.reserve_item_serial() AS serial");
          template.Inventory.writeUInt32BE(Number(reserved.rows[0].serial), item.slot * 10 + 3);
        }
        await trx("Character").insert({
          AccountID: input.account,
          Name: input.name,
          ...template,
          cLevel: 1,
          LevelUpPoint: 0,
          Experience: 0,
          Money: 0,
          MapDir: 0,
          PkCount: 0,
          PkLevel: 3,
          PkTime: 0,
          MDate: trx.fn.now(),
          LDate: trx.fn.now(),
          CtlCode: 0,
          DbVersion: 1,
          Quest: Buffer.alloc(50, 255),
        });
        await trx("AccountCharacter")
          .where("Id", input.account)
          .update({ ["GameID" + (slot + 1)]: input.name });
        return { result: 1, slot, name: input.name };
      });
    } catch (error) {
      if ((error as { code?: string }).code === "23505") return { result: 0 };
      throw error;
    }
  }
  async select(input: Lease & { name: string }) {
    return this.db.transaction(async (trx) => {
      const lease = await this.lease(trx, input);
      if (!wireName(input.name) || lease.character_name) throw new DataFailure(409);
      const slots = await this.slots(trx, input.account);
      if (![1, 2, 3, 4, 5].some((i) => slots["GameID" + i] === input.name)) throw new DataFailure(403);
      const hero = await trx("Character")
        .where({ AccountID: input.account, Name: input.name })
        .forUpdate()
        .first(columns);
      if (!hero || hero.CtlCode & 1 || ![0, 1, 16, 17, 32, 33, 48].includes(hero.Class) || hero.DbVersion !== 1)
        throw new DataFailure(409);
      const epoch = randomUUID();
      await trx.withSchema("mu_runtime").table("session_leases").where("account_id", input.account).update({
        character_name: input.name,
        character_epoch: epoch,
        position_revision: 0,
        inventory_revision: 0,
        item_operation_id: null,
        item_operation_hash: null,
        item_operation_result: null,
      });
      await trx("AccountCharacter").where("Id", input.account).update({ GameIDC: input.name });
      const options = await trx("OptionData").where("Name", input.name).first();
      return {
        hero: serialize(hero),
        epoch,
        inventoryRevision: 0,
        options: options
          ? {
              shortcuts: ((options.SkillKey ?? Buffer.alloc(10, 255)) as Buffer).toString("hex"),
              values: [
                options.GameOption ?? 0,
                options.Qkey ?? 0,
                options.Wkey ?? 0,
                options.Ekey ?? 0,
                options.ChatWindow ?? 0,
              ],
            }
          : { shortcuts: Buffer.alloc(10, 255).toString("hex"), values: [0, 0, 0, 0, 0] },
      };
    });
  }
  async save(
    input: Lease & {
      name: string;
      epoch: string;
      revision: number;
      x: number;
      y: number;
      map: number;
      direction: number;
    },
  ) {
    return this.db.transaction(async (trx) => {
      const lease = await this.lease(trx, input);
      if (
        lease.character_name !== input.name ||
        lease.character_epoch !== input.epoch ||
        !Number.isSafeInteger(input.revision) ||
        input.revision <= lease.position_revision
      )
        return { ok: false };
      if (
        ![input.x, input.y, input.map].every((n) => Number.isInteger(n) && n >= 0 && n <= 255) ||
        !Number.isInteger(input.direction) ||
        input.direction < 0 ||
        input.direction > 7
      )
        throw new DataFailure(400);
      const row = await trx("Character").where({ AccountID: input.account, Name: input.name }).update({
        MapNumber: input.map,
        MapPosX: input.x,
        MapPosY: input.y,
        MapDir: input.direction,
        LDate: trx.fn.now(),
      });
      if (row !== 1) throw new DataFailure(409);
      await trx
        .withSchema("mu_runtime")
        .table("session_leases")
        .where("account_id", input.account)
        .update({ position_revision: input.revision });
      return { ok: true };
    });
  }
  async leave(input: Lease & { name: string; epoch: string }) {
    return this.db.transaction(async (trx) => {
      const lease = await this.lease(trx, input);
      if (lease.character_name !== input.name || lease.character_epoch !== input.epoch) return { ok: false };
      await trx
        .withSchema("mu_runtime")
        .table("session_leases")
        .where("account_id", input.account)
        .update({ character_name: null, character_epoch: null, position_revision: 0 });
      return { ok: true };
    });
  }
  async move(
    input: Lease & {
      name: string;
      epoch: string;
      request: string;
      revision: number;
      source: number;
      destination: number;
      item: string;
    },
  ) {
    const uuid = (v: unknown) =>
      typeof v === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
    if (
      !this.catalog ||
      !uuid(input?.request) ||
      !Number.isSafeInteger(input.revision) ||
      input.revision < 0 ||
      !/^[a-f0-9]{8}$/.test(input.item)
    )
      throw new DataFailure(400);
    const digest = createHash("sha256")
      .update(
        JSON.stringify(["move", input.name, input.epoch, input.revision, input.source, input.destination, input.item]),
      )
      .digest();
    return this.db.transaction(async (trx) => {
      const lease = await this.lease(trx, input);
      if (lease.character_name !== input.name || lease.character_epoch !== input.epoch) throw new DataFailure(403);
      const hero = await trx("Character").where({ AccountID: input.account, Name: input.name }).forUpdate().first();
      if (!hero || hero.DbVersion !== 1) throw new DataFailure(409);
      const bytes = hero.Inventory ?? Buffer.alloc(760, 255);
      if (lease.item_operation_id === input.request) {
        if (
          !Buffer.isBuffer(lease.item_operation_hash) ||
          !lease.item_operation_hash.equals(digest) ||
          lease.item_operation_result?.Inventory !== bytes.toString("hex")
        )
          throw new DataFailure(409);
        return lease.item_operation_result;
      }
      if (lease.inventory_revision !== input.revision || lease.inventory_revision >= 2147483647)
        throw new DataFailure(409);
      const result = moveInventory(
        bytes,
        this.catalog!,
        hero,
        input.source,
        input.destination,
        Buffer.from(input.item, "hex"),
      );
      const revision = lease.inventory_revision + (result.ok ? 1 : 0),
        reply = { ...result, revision };
      if (result.ok)
        await trx("Character")
          .where({ AccountID: input.account, Name: input.name })
          .update({ Inventory: Buffer.from(result.Inventory, "hex") });
      await trx
        .withSchema("mu_runtime")
        .table("session_leases")
        .where("account_id", input.account)
        .update({
          inventory_revision: revision,
          item_operation_id: input.request,
          item_operation_hash: digest,
          item_operation_result: JSON.stringify(reply),
        });
      return reply;
    });
  }
  private async warehouse(trx: Knex.Transaction, account: string) {
    const query = () =>
      trx("warehouse").whereRaw('lower("AccountID" COLLATE "C") = ?', [account.toLowerCase()]).forUpdate();
    let row = await query().first();
    if (!row) {
      await trx("warehouse").insert({
        AccountID: account,
        Items: Buffer.alloc(1200, 255),
        Money: 0,
        DbVersion: 1,
        pw: 0,
        MultiVault: 1,
      });
      row = await query().first();
    }
    try {
      return { row, state: vaultState(row) };
    } catch {
      throw new DataFailure(409);
    }
  }
  /** Internal persistence only; GameServer must enforce live Vault Keeper admission. */
  async vault(input: Lease & { name: string; epoch: string }) {
    if (!this.catalog) throw new DataFailure(400);
    return this.db.transaction(async (trx) => {
      const lease = await this.lease(trx, input);
      if (lease.character_name !== input.name || lease.character_epoch !== input.epoch) throw new DataFailure(403);
      const hero = await trx("Character")
        .where({ AccountID: input.account, Name: input.name })
        .forUpdate()
        .first("DbVersion", "Money");
      if (!hero || hero.DbVersion !== 1) throw new DataFailure(409);
      const { state } = await this.warehouse(trx, input.account);
      try {
        if (storedWarehouse(Buffer.from(state.Items, "hex"), this.catalog!).some((item) => item.definition === 389))
          throw Error("unresolved_client_footprint");
      } catch {
        throw new DataFailure(409);
      }
      return { ...state, Money: hero.Money, revision: lease.inventory_revision };
    });
  }
  private validateVaultRequest(input: VaultOperation) {
    if (
      !this.catalog ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(input?.request) ||
      !Number.isSafeInteger(input.revision) ||
      input.revision < 0 ||
      !/^[a-f0-9]{64}$/.test(input.vaultHash)
    )
      throw new DataFailure(400);
  }
  private vaultDigest(input: VaultOperation, kind: string, values: unknown[]) {
    return createHash("sha256")
      .update(JSON.stringify([kind, input.name, input.epoch, input.revision, input.vaultHash, ...values]))
      .digest();
  }
  async vaultMove(input: VaultOperation & VaultMove) {
    this.validateVaultRequest(input);
    if (!/^[a-f0-9]{8}$/.test(input.item)) throw new DataFailure(400);
    const digest = this.vaultDigest(input, "vault-move", [
      input.sourceLocation,
      input.destinationLocation,
      input.source,
      input.destination,
      input.item,
    ]);
    return this.vaultTransaction(
      input,
      digest,
      (hero, state) =>
        moveVault(
          hero.Inventory,
          Buffer.from(state.Items, "hex"),
          hero.Money,
          state.WarehouseMoney,
          hero.cLevel,
          this.catalog!,
          input,
        ),
      false,
    );
  }
  async vaultMoney(input: VaultOperation & { mode: number; amount: number }) {
    this.validateVaultRequest(input);
    if (
      !Number.isInteger(input.mode) ||
      input.mode < 0 ||
      input.mode > 255 ||
      !Number.isInteger(input.amount) ||
      input.amount < -2147483648 ||
      input.amount > 2147483647
    )
      throw new DataFailure(400);
    const digest = this.vaultDigest(input, "vault-money", [input.mode, input.amount]);
    return this.vaultTransaction(
      input,
      digest,
      (hero, state) => ({
        ...transferVaultMoney(hero.Money, state.WarehouseMoney, hero.cLevel, input.mode, input.amount),
        Inventory: hero.Inventory.toString("hex"),
        Items: state.Items,
      }),
      true,
    );
  }
  private async vaultTransaction(
    input: VaultOperation,
    digest: Buffer,
    mutate: (
      hero: { Inventory: Buffer; Money: number; cLevel: number },
      state: ReturnType<typeof vaultState>,
    ) => ReturnType<typeof moveVault>,
    moneyOnly: boolean,
  ) {
    return this.db.transaction(async (trx) => {
      const lease = await this.lease(trx, input);
      if (lease.character_name !== input.name || lease.character_epoch !== input.epoch) throw new DataFailure(403);
      const hero = await trx("Character").where({ AccountID: input.account, Name: input.name }).forUpdate().first();
      if (!hero || hero.DbVersion !== 1) throw new DataFailure(409);
      const bytes = hero.Inventory ?? Buffer.alloc(760, 255),
        { row, state } = await this.warehouse(trx, input.account);
      if (lease.item_operation_id === input.request) {
        const cached = lease.item_operation_result;
        if (
          !Buffer.isBuffer(lease.item_operation_hash) ||
          !lease.item_operation_hash.equals(digest) ||
          cached?.Inventory !== bytes.toString("hex") ||
          cached.Money !== hero.Money ||
          cached.vaultHash !== state.vaultHash
        )
          throw new DataFailure(409);
        return cached;
      }
      if (
        lease.inventory_revision !== input.revision ||
        lease.inventory_revision >= 2147483647 ||
        state.vaultHash !== input.vaultHash
      )
        throw new DataFailure(409);
      const result = mutate({ ...hero, Inventory: bytes }, state);
      const revision = lease.inventory_revision + (result.ok ? 1 : 0);
      const nextState = vaultState({ ...row, Items: Buffer.from(result.Items, "hex"), Money: result.WarehouseMoney });
      const reply = { ...result, vaultHash: nextState.vaultHash, revision };
      if (result.ok) {
        await trx("Character")
          .where({ AccountID: input.account, Name: input.name })
          .update(
            moneyOnly
              ? { Money: result.Money }
              : { Inventory: Buffer.from(result.Inventory, "hex"), Money: result.Money },
          );
        await trx("warehouse")
          .where("AccountID", row.AccountID)
          .update(
            moneyOnly
              ? { Money: result.WarehouseMoney }
              : { Items: Buffer.from(result.Items, "hex"), Money: result.WarehouseMoney },
          );
      }
      await trx
        .withSchema("mu_runtime")
        .table("session_leases")
        .where("account_id", input.account)
        .update({
          inventory_revision: revision,
          item_operation_id: input.request,
          item_operation_hash: digest,
          item_operation_result: JSON.stringify(reply),
        });
      return reply;
    });
  }
  async stock(input: Lease & { name: string; epoch: string; shop: number }) {
    if (!this.catalog || ![0, 5].includes(input.shop)) throw new DataFailure(400);
    return this.db.transaction(async (trx) => {
      const lease = await this.lease(trx, input);
      if (lease.character_name !== input.name || lease.character_epoch !== input.epoch) throw new DataFailure(403);
      return {
        items: shopStock(this.catalog!, input.shop).map((item) => ({
          slot: item.slot,
          item: [item.bytes[0], item.bytes[1], item.bytes[2], item.bytes[7]]
            .map((v) => v!.toString(16).padStart(2, "0"))
            .join(""),
        })),
      };
    });
  }
  /** Admission/proximity belongs to the authenticated GameServer world owner.
   * Never expose this lease-bound internal API directly to a client. */
  async commerce(
    input: Lease & {
      name: string;
      epoch: string;
      request: string;
      revision: number;
      shop: number;
      kind: "buy" | "sell";
      slot: number;
    },
  ) {
    if (
      !this.catalog ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(input.request) ||
      !Number.isSafeInteger(input.revision) ||
      input.revision < 0 ||
      !["buy", "sell"].includes(input.kind) ||
      !Number.isInteger(input.slot) ||
      input.slot < (input.kind === "buy" ? 0 : 12) ||
      input.slot >= (input.kind === "buy" ? 120 : 76) ||
      ![0, 5].includes(input.shop)
    )
      throw new DataFailure(400);
    const digest = createHash("sha256")
      .update(JSON.stringify(["commerce", input.name, input.epoch, input.revision, input.shop, input.kind, input.slot]))
      .digest();
    return this.db.transaction(async (trx) => {
      const lease = await this.lease(trx, input);
      if (lease.character_name !== input.name || lease.character_epoch !== input.epoch) throw new DataFailure(403);
      const hero = await trx("Character").where({ AccountID: input.account, Name: input.name }).forUpdate().first();
      if (!hero || hero.DbVersion !== 1) throw new DataFailure(409);
      const bytes = hero.Inventory ?? Buffer.alloc(760, 255);
      if (lease.item_operation_id === input.request) {
        if (
          !Buffer.isBuffer(lease.item_operation_hash) ||
          !lease.item_operation_hash.equals(digest) ||
          lease.item_operation_result?.Inventory !== bytes.toString("hex") ||
          lease.item_operation_result?.Money !== hero.Money
        )
          throw new DataFailure(409);
        return lease.item_operation_result;
      }
      if (lease.inventory_revision !== input.revision || lease.inventory_revision >= 2147483647)
        throw new DataFailure(409);
      const result = mutateCommerce(bytes, hero.Money, this.catalog!, input.shop, input.kind, input.slot),
        revision = lease.inventory_revision + (result.ok ? 1 : 0),
        reply = { ...result, revision };
      if (result.ok && input.kind === "buy" && result.slot !== 255) {
        const inventory = Buffer.from(result.Inventory, "hex"),
          at = result.slot * 10,
          definition = inventory[at]! | ((inventory[at + 7]! & 128) << 1);
        if (this.catalog!.definitions.get(definition)!.serial) {
          const reserved = await trx.raw("SELECT mu_runtime.reserve_item_serial(?::uuid) AS serial", [input.request]);
          inventory.writeUInt32BE(Number(reserved.rows[0].serial), at + 3);
          result.Inventory = inventory.toString("hex");
          reply.Inventory = result.Inventory;
        }
      }
      if (result.ok)
        await trx("Character")
          .where({ AccountID: input.account, Name: input.name })
          .update({ Inventory: Buffer.from(result.Inventory, "hex"), Money: result.Money });
      await trx
        .withSchema("mu_runtime")
        .table("session_leases")
        .where("account_id", input.account)
        .update({
          inventory_revision: revision,
          item_operation_id: input.request,
          item_operation_hash: digest,
          item_operation_result: JSON.stringify(reply),
        });
      return reply;
    });
  }
  async options(input: Lease & { name: string; epoch: string; shortcuts: string; values: number[] }) {
    return this.db.transaction(async (trx) => {
      const lease = await this.lease(trx, input);
      if (lease.character_name !== input.name || lease.character_epoch !== input.epoch) throw new DataFailure(403);
      if (
        !/^[a-f0-9]{20}$/.test(input.shortcuts) ||
        !Array.isArray(input.values) ||
        input.values.length !== 5 ||
        !input.values.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)
      )
        throw new DataFailure(400);
      const [GameOption, Qkey, Wkey, Ekey, ChatWindow] = input.values;
      const value = { SkillKey: Buffer.from(input.shortcuts, "hex"), GameOption, Qkey, Wkey, Ekey, ChatWindow };
      const count = await trx("OptionData").where("Name", input.name).update(value);
      if (!count) await trx("OptionData").insert({ Name: input.name, ...value });
      return { ok: true };
    });
  }
}
