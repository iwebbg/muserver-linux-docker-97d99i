import { learnScroll, learnedSkillId, scrollFingerprint } from "./skills/learning.ts";
import { spellVitals } from "./spell-cost.ts";
import { skillFingerprint, type SkillDefinition } from "./skills/definitions.ts";
import { ordinaryDeathPenalty } from "./death-penalty.ts";
import { ordinaryDeathItem } from "./death-selection.ts";
import type { DeathContext } from "./items/received-damage.ts";
import { GroundStore, type ZenAward, type GroundAward } from "./ground.ts";
import { readGroundSettings, type GroundSettings } from "./config/ground.ts";
import { restVitals } from "./rest-recovery.ts";
import { usePotion, recoverPotion, type PotionFill } from "./items/potion.ts";
import { regenerateMana } from "./mana-regeneration.ts";
import { allocateStat } from "./stat-allocation.ts";
import { respawnFields, respawnMap, respawnState, type RespawnRequest } from "./respawn.ts";
import { receiveDamage, type ReceivedDamage } from "./items/received-damage.ts";
import { unsignedExperience, storedExperience, experienceThreshold } from "./experience.ts";
import { grantExperience, progressionFields } from "./progression.ts";
import { withWeaponSkills } from "./weapon-skills.ts";
import { consumeCombatCost, type CombatCost } from "./items/combat-cost.ts";
import { clearPk, pkClearFields } from "./pk-clear.ts";
import { readPkClearSettings, type PkClearSettings } from "./config/pk-clear.ts";
import { grandResetCharacter, resetCharacter, resetStateFields } from "./reset.ts";
import {
  readGrandResetCommandSettings,
  readResetCommandSettings,
  type ResetCommandSettings,
} from "./config/reset-command.ts";
import type { ResetRuleTables } from "./config/reset-rules.ts";
import { addStats, statFields, statStateFields } from "./add-stats.ts";
import { readPotionSettings, type PotionSettings } from "./config/potions.ts";
import { statCap } from "./config/stat-limits.ts";
import { readAddCommandSettings, type AddCommandSettings } from "./config/add-command.ts";
import { readVaultCommandSettings, type VaultCommandSettings } from "./config/vault-command.ts";
import { repairInventory } from "./items/repair.ts";
import { readCharacterSettings, type CharacterSettings } from "./config/characters.ts";
import { moveVault, transferVaultMoney, vaultState, type VaultMove } from "./items/vault.ts";
import { characterTemplate, starterItems } from "./character-template.ts";
import { commerce as mutateCommerce, shopStock } from "./items/commerce.ts";
import { plainHelper, plainWing } from "./items/helper.ts";
import { withWingBonus } from "./items/wing-bonus.ts";
import { readVipSettings, type VipSettings } from "./config/vip.ts";
import { tradeInventories } from "./items/trade.ts";
import { moveInventory, storedInventory, storedWarehouse } from "./items/inventory.ts";
import type { ItemCatalog } from "./items/catalog.ts";
import type { Knex } from "knex";
import { createHash, createHmac, timingSafeEqual, randomUUID } from "node:crypto";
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
export interface TradeParty extends Lease {
  name: string;
  epoch: string;
  revision: number;
  inventoryHash: string;
  money: number;
  offers: { slot: number; item: string }[];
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
    ...(Object.hasOwn(row, "Experience") ? { Experience: unsignedExperience(row.Experience) } : {}),
    Inventory: ((row.Inventory ?? Buffer.alloc(760, 255)) as Buffer).toString("hex"),
    MagicList: (
      (row.MagicList ?? Buffer.from(Array.from({ length: 20 }, () => [255, 0, 0]).flat())) as Buffer
    ).toString("hex"),
    Quest: ((row.Quest ?? Buffer.alloc(50, 255)) as Buffer).toString("hex"),
  };
}
interface ChargeInput extends Lease {
  name: string;
  epoch: string;
  request: string;
  revision: number;
  inventoryHash: string;
  price: number;
  minLevel: number;
  minResets: number;
  minGrandResets: number;
  /** Optional minimum MEMB_CREDITS balance (a threshold like the vault's RequiredCredits, never a debit). */
  minCredits?: number;
  /** Refuse (reason "banned", before the price) a character whose Character.BanPost flag is set (/post). */
  postBan?: 0 | 1;
  vipOnly: 0 | 1;
}
export class Characters {
  private readonly ground: GroundStore;
  private readonly db: Knex;
  private readonly catalog: ItemCatalog | undefined;
  private readonly settings: CharacterSettings;
  private readonly vaultCommand: VaultCommandSettings;
  private readonly addCommand: AddCommandSettings;
  private readonly resetRules: ResetRuleTables;
  private readonly resetCommand: ResetCommandSettings;
  private readonly grandResetCommand: ResetCommandSettings;
  private readonly skillDefinitions: ReadonlyMap<number, SkillDefinition>;
  private readonly pkClearCommand: PkClearSettings;
  private readonly vipSystem: VipSettings;
  private readonly potionSettings: PotionSettings;
  constructor(
    database: Knex,
    catalog?: ItemCatalog,
    settings: CharacterSettings = readCharacterSettings(),
    vaultCommand: VaultCommandSettings = readVaultCommandSettings(),
    addCommand: AddCommandSettings = readAddCommandSettings(),
    resetRules: ResetRuleTables = Object.freeze({ reset: [], grandReset: [] }),
    resetCommand: ResetCommandSettings = readResetCommandSettings(),
    grandResetCommand: ResetCommandSettings = readGrandResetCommandSettings(),
    pkClearCommand: PkClearSettings = readPkClearSettings(),
    groundSettings: GroundSettings = readGroundSettings(),
    skillDefinitions: ReadonlyMap<number, SkillDefinition> = new Map(),
    vipSystem: VipSettings = readVipSettings(),
    potionSettings: PotionSettings = readPotionSettings(),
  ) {
    this.potionSettings = potionSettings;
    this.vipSystem = vipSystem;
    this.skillDefinitions = skillDefinitions;
    this.ground = new GroundStore(database, catalog, groundSettings);
    this.pkClearCommand = pkClearCommand;
    this.grandResetCommand = grandResetCommand;
    this.resetRules = resetRules;
    this.resetCommand = resetCommand;
    this.vaultCommand = vaultCommand;
    this.addCommand = addCommand;
    this.settings = settings;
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
  groundAwardItems(input: GroundAward) {
    return this.ground.awardItems(input);
  }
  groundAwardZen(input: ZenAward) {
    return this.ground.awardZen(input);
  }
  groundClaim(input: { owner: string }) {
    return this.ground.claim(input);
  }
  groundSnapshot(input: { owner: string }) {
    return this.ground.snapshot(input);
  }
  groundExpire(input: { owner: string }) {
    return this.ground.expire(input);
  }
  groundTransfer(
    input: Lease & {
      name: string;
      epoch: string;
      request: string;
      revision: number;
      map: number;
      x: number;
      y: number;
      inventoryHash: string;
      kind: "drop" | "pickup";
      slot: number;
      key?: string;
      partyNames?: string[];
    },
  ) {
    return this.ground.transfer(input, (trx) => this.lease(trx, input));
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
          LevelUpPoint: this.settings.startingLevelUpPoints,
          Experience: 0,
          Money: this.settings.startingZen,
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
      const meta = await trx("Character")
        .where({ AccountID: input.account, Name: input.name })
        .first("IsVip", "VipExpirationTime", "IsMarried", "MarryName", "Resets", "GrandResets");
      // user.cpp character load floors Life/Mana to1. Persist the admitted
      // values so received-damage expected HP remains SQL-authoritative.
      if (!Number.isFinite(hero.Life) || !Number.isFinite(hero.Mana)) throw new DataFailure(409);
      if (hero.Life < 1 || hero.Mana < 1) {
        hero.Life = Math.max(1, hero.Life);
        hero.Mana = Math.max(1, hero.Mana);
        await trx("Character")
          .where({ AccountID: input.account, Name: input.name })
          .update({ Life: hero.Life, Mana: hero.Mana });
      }
      const epoch = randomUUID();
      await trx.withSchema("mu_runtime").table("session_leases").where("account_id", input.account).update({
        character_name: input.name,
        character_epoch: epoch,
        position_revision: 0,
        inventory_revision: 0,
        item_operation_id: null,
        item_operation_hash: null,
        item_operation_result: null,
        vault_authorization: null,
      });
      await trx("AccountCharacter").where("Id", input.account).update({ GameIDC: input.name });
      // An expired VIP is switched off once and reported once (MSG263) at the next entry.
      const entered = Number((await trx.raw("SELECT extract(epoch from clock_timestamp()) AS now")).rows[0].now);
      const vipExpired =
        meta.IsVip === 1 && Number.isInteger(meta.VipExpirationTime) && meta.VipExpirationTime <= entered;
      if (vipExpired) {
        await trx("Character").where({ AccountID: input.account, Name: input.name }).update({ IsVip: 0 });
        meta.IsVip = 0;
      }
      const options = await trx("OptionData").where("Name", input.name).first(),
        resetRow = meta;
      return {
        hero: serialize(hero),
        resets: Number.isInteger(resetRow?.Resets) && resetRow.Resets > 0 ? resetRow.Resets : 0,
        grandResets: Number.isInteger(meta.GrandResets) && meta.GrandResets > 0 ? meta.GrandResets : 0,
        // The character's VIP expiry (0 = never bought) so the GameServer can grant the bonus and notices; the
        // GameServer compares it with its own clock, the DataServer re-checks every gated operation itself.
        // The spouse's name ("" = not married); /marry compares it, the DataServer re-checks every marriage.
        marryName: meta.IsMarried === 1 && typeof meta.MarryName === "string" ? meta.MarryName : "",
        vipUntil: meta.IsVip === 1 && Number.isInteger(meta.VipExpirationTime) ? meta.VipExpirationTime : 0,
        vipExpired,
        levelRules: {
          startingLevelUpPoints: this.settings.startingLevelUpPoints,
          pointsPerLevel: this.settings.pointsPerLevel[hero.Class >> 4],
        },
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
      const revision = lease.inventory_revision + (result.ok ? 1 : 0);
      const reply: Record<string, unknown> = { ...result, revision };
      if (result.ok) {
        const inventory = Buffer.from(result.Inventory, "hex"),
          before = withWingBonus(hero),
          after = withWingBonus({ ...hero, Inventory: inventory }),
          update: Record<string, unknown> = { Inventory: inventory };
        // A worn wing's AddLife/AddMana changed: Life/Mana never stay above the new effective maximum.
        if (before.MaxLife !== after.MaxLife || before.MaxMana !== after.MaxMana) {
          update.Life = Math.min(hero.Life, Math.fround(after.MaxLife));
          update.Mana = Math.min(hero.Mana, Math.fround(after.MaxMana));
          reply.Life = update.Life;
          reply.Mana = update.Mana;
        }
        await trx("Character").where({ AccountID: input.account, Name: input.name }).update(update);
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
    const marker = await trx
      .withSchema("mu_runtime")
      .table("warehouse_bank_epochs")
      .where("account_id", account.toLowerCase())
      .first("epoch");
    if (!marker) throw new DataFailure(409);
    const current = { ...row, bankEpoch: marker.epoch };
    try {
      return { row: current, state: vaultState(current) };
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
      await trx
        .withSchema("mu_runtime")
        .table("session_leases")
        .where("account_id", input.account)
        .update({ vault_authorization: null });
      return { ...state, Authorized: !state.Protected, Money: hero.Money, revision: lease.inventory_revision };
    });
  }
  /** Authenticated reset persistence. GameServer must close the actor after success;
   * the existing position-only save path cannot overwrite these stats. */
  async reset(input: Lease & { name: string; epoch: string; request: string; revision: number }) {
    return this.resetOperation(input, false);
  }
  async grandReset(input: Lease & { name: string; epoch: string; request: string; revision: number }) {
    return this.resetOperation(input, true);
  }
  private async resetOperation(
    input: Lease & { name: string; epoch: string; request: string; revision: number },
    grand: boolean,
  ) {
    if (
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(input?.request) ||
      !Number.isSafeInteger(input.revision) ||
      input.revision < 0
    )
      throw new DataFailure(400);
    const digest = createHash("sha256")
      .update(JSON.stringify([grand ? "grand-reset" : "reset", input.name, input.epoch, input.revision]))
      .digest();
    return this.db.transaction(async (trx) => {
      const lease = await this.lease(trx, input);
      if (lease.character_name !== input.name || lease.character_epoch !== input.epoch) throw new DataFailure(403);
      const hero = await trx("Character").where({ AccountID: input.account, Name: input.name }).forUpdate().first();
      if (!hero || hero.DbVersion !== 1) throw new DataFailure(409);
      try {
        hero.Experience = unsignedExperience(hero.Experience);
      } catch {
        throw new DataFailure(409);
      }
      const bytes = hero.Inventory ?? Buffer.alloc(760, 255);
      if (!Buffer.isBuffer(bytes) || bytes.length !== 760) throw new DataFailure(409);
      // Account/lease locks precede the case-folded credit-row lock. Preserve the
      // legacy spelling when updating a unique existing credit row.
      const creditRows = await trx("MEMB_CREDITS")
        .whereRaw('lower("memb___id" COLLATE "C") = lower(? COLLATE "C")', [input.account])
        .forUpdate();
      if (creditRows.length > 1) throw new DataFailure(409);
      const creditRow = creditRows[0],
        credits = creditRow ? creditRow.credits : 0;
      if (!Number.isInteger(credits) || credits < 0 || credits > 2147483647) throw new DataFailure(409);
      if (lease.item_operation_id === input.request) {
        const cached = lease.item_operation_result;
        if (
          !Buffer.isBuffer(lease.item_operation_hash) ||
          !lease.item_operation_hash.equals(digest) ||
          cached?.Inventory !== bytes.toString("hex") ||
          cached.credits !== credits ||
          resetStateFields.some((key) => cached[key] !== hero[key])
        )
          throw new DataFailure(409);
        return cached;
      }
      if (lease.inventory_revision !== input.revision || lease.inventory_revision >= 2147483647)
        throw new DataFailure(409);
      const now = Number((await trx.raw("SELECT extract(epoch from clock_timestamp()) AS now")).rows[0].now);
      let result;
      try {
        result = grand
          ? grandResetCharacter(hero, bytes, this.resetRules.grandReset, this.grandResetCommand, credits, now)
          : resetCharacter(hero, bytes, this.resetRules.reset, this.resetCommand, credits, now);
      } catch {
        throw new DataFailure(409);
      }
      if (result.ok && (result.inventoryClear || result.itemSlots.length)) {
        if (!this.catalog) throw new DataFailure(409);
        try {
          if (storedInventory(bytes, this.catalog).some((item) => item.definition === 389))
            throw Error("unresolved_client_footprint");
        } catch {
          throw new DataFailure(409);
        }
      }
      const reply = {
        ...result,
        /** The credits this reset added to the account (the rule's bonusCredits), for the player's notice. */
        creditsAdded: result.ok ? result.credits - credits : 0,
        revision: lease.inventory_revision + (result.ok ? 1 : 0),
      };
      if (result.ok) {
        await trx("Character")
          .where({ AccountID: input.account, Name: input.name })
          .update({
            ...Object.fromEntries(resetStateFields.map((key) => [key, result[key]])),
            ...(result.inventoryClear || result.itemSlots.length
              ? { Inventory: Buffer.from(result.Inventory, "hex") }
              : {}),
          });
        if (result.credits !== credits) {
          if (creditRow)
            await trx("MEMB_CREDITS").where("memb___id", creditRow.memb___id).update({ credits: result.credits });
          else await trx("MEMB_CREDITS").insert({ memb___id: input.account, credits: result.credits });
        }
      }
      await trx
        .withSchema("mu_runtime")
        .table("session_leases")
        .where("account_id", input.account)
        .update({
          inventory_revision: reply.revision,
          item_operation_id: input.request,
          item_operation_hash: digest,
          item_operation_result: JSON.stringify(reply),
          ...(result.ok ? { vault_authorization: null } : {}),
        });
      return reply;
    });
  }
  async pkClear(input: Lease & { name: string; epoch: string; request: string; revision: number }) {
    if (
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(input?.request) ||
      !Number.isSafeInteger(input.revision) ||
      input.revision < 0
    )
      throw new DataFailure(400);
    const digest = createHash("sha256")
      .update(JSON.stringify(["pk-clear", input.name, input.epoch, input.revision]))
      .digest();
    return this.db.transaction(async (trx) => {
      const lease = await this.lease(trx, input);
      if (lease.character_name !== input.name || lease.character_epoch !== input.epoch) throw new DataFailure(403);
      const hero = await trx("Character").where({ AccountID: input.account, Name: input.name }).forUpdate().first();
      if (!hero || hero.DbVersion !== 1) throw new DataFailure(409);
      const bytes = hero.Inventory ?? Buffer.alloc(760, 255);
      if (lease.item_operation_id === input.request) {
        const cached = lease.item_operation_result;
        if (
          !Buffer.isBuffer(lease.item_operation_hash) ||
          !lease.item_operation_hash.equals(digest) ||
          cached?.Inventory !== bytes.toString("hex") ||
          cached.revision !== lease.inventory_revision ||
          pkClearFields.some((field) => cached[field] !== hero[field])
        )
          throw new DataFailure(409);
        return cached;
      }
      if (lease.inventory_revision !== input.revision || lease.inventory_revision >= 2147483647)
        throw new DataFailure(409);
      const now = Number((await trx.raw("SELECT extract(epoch from clock_timestamp()) AS now")).rows[0].now);
      let result;
      try {
        result = clearPk(hero, this.pkClearCommand, now);
      } catch {
        throw new DataFailure(409);
      }
      const reply = {
        ...result,
        Inventory: bytes.toString("hex"),
        revision: lease.inventory_revision + (result.ok ? 1 : 0),
      };
      if (result.ok)
        await trx("Character")
          .where({ AccountID: input.account, Name: input.name })
          .update(Object.fromEntries(pkClearFields.map((field) => [field, result[field]])));
      await trx
        .withSchema("mu_runtime")
        .table("session_leases")
        .where("account_id", input.account)
        .update({
          inventory_revision: reply.revision,
          item_operation_id: input.request,
          item_operation_hash: digest,
          item_operation_result: JSON.stringify(reply),
        });
      return reply;
    });
  }
  async learnScroll(
    input: Lease & {
      name: string;
      epoch: string;
      request: string;
      revision: number;
      slot: number;
      definition: number;
      learningHash: string;
      inventoryHash: string;
      magicHash: string;
    },
  ) {
    if (
      !input ||
      !this.catalog ||
      learnedSkillId(input.definition) === null ||
      !Number.isInteger(input.slot) ||
      input.slot < 12 ||
      input.slot >= 76 ||
      !Number.isSafeInteger(input.revision) ||
      input.revision < 0 ||
      typeof input.request !== "string" ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(input.request) ||
      ![input.learningHash, input.inventoryHash, input.magicHash].every(
        (v) => typeof v === "string" && /^[a-f0-9]{64}$/.test(v),
      )
    )
      throw new DataFailure(400);
    const item = this.catalog.definitions.get(input.definition),
      skill = this.skillDefinitions.get(learnedSkillId(input.definition)!);
    if (!item || !skill || scrollFingerprint(item, skill) !== input.learningHash) throw new DataFailure(409);
    const digest = createHash("sha256")
      .update(
        JSON.stringify([
          "learn-scroll",
          input.name,
          input.epoch,
          input.revision,
          input.slot,
          input.definition,
          input.learningHash,
          input.inventoryHash,
          input.magicHash,
        ]),
      )
      .digest();
    return this.db.transaction(async (trx) => {
      const lease = await this.lease(trx, input);
      if (lease.character_name !== input.name || lease.character_epoch !== input.epoch) throw new DataFailure(403);
      const hero = await trx("Character").where({ AccountID: input.account, Name: input.name }).forUpdate().first();
      if (
        !hero ||
        hero.DbVersion !== 1 ||
        !Buffer.isBuffer(hero.Inventory) ||
        hero.Inventory.length !== 760 ||
        !Buffer.isBuffer(hero.MagicList) ||
        hero.MagicList.length !== 60
      )
        throw new DataFailure(409);
      if (lease.item_operation_id === input.request) {
        const cached = lease.item_operation_result;
        if (
          !Buffer.isBuffer(lease.item_operation_hash) ||
          !lease.item_operation_hash.equals(digest) ||
          cached?.Inventory !== hero.Inventory.toString("hex") ||
          cached?.MagicList !== hero.MagicList.toString("hex")
        )
          throw new DataFailure(409);
        return cached;
      }
      if (
        lease.inventory_revision !== input.revision ||
        lease.inventory_revision >= 2147483647 ||
        createHash("sha256").update(hero.Inventory).digest("hex") !== input.inventoryHash ||
        createHash("sha256").update(hero.MagicList).digest("hex") !== input.magicHash
      )
        throw new DataFailure(409);
      try {
        if (storedInventory(hero.Inventory, this.catalog!).some((row) => row.definition === 389))
          throw Error("unresolved_client_footprint");
      } catch {
        throw new DataFailure(409);
      }
      const result = learnScroll(
          { ...hero, Inventory: hero.Inventory.toString("hex"), MagicList: hero.MagicList.toString("hex") },
          input.slot,
          item,
          skill,
        ),
        reply = { ...result, revision: lease.inventory_revision + (result.ok ? 1 : 0) };
      if (result.ok)
        await trx("Character")
          .where({ AccountID: input.account, Name: input.name })
          .update({ Inventory: Buffer.from(result.Inventory, "hex"), MagicList: Buffer.from(result.MagicList, "hex") });
      await trx
        .withSchema("mu_runtime")
        .table("session_leases")
        .where("account_id", input.account)
        .update({
          inventory_revision: reply.revision,
          item_operation_id: input.request,
          item_operation_hash: digest,
          item_operation_result: JSON.stringify(reply),
        });
      return reply;
    });
  }
  async usePotion(
    input: Lease & {
      name: string;
      epoch: string;
      request: string;
      revision: number;
      slot: number;
      life: number;
      mana: number;
      inventoryHash: string;
    },
  ) {
    if (
      !this.catalog ||
      typeof input.request !== "string" ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(input.request) ||
      !Number.isSafeInteger(input.revision) ||
      input.revision < 0 ||
      !Number.isInteger(input.slot) ||
      input.slot < 12 ||
      input.slot >= 76 ||
      ![input.life, input.mana].every((n) => Number.isFinite(n) && n >= 0 && n <= 2147483647) ||
      typeof input.inventoryHash !== "string" ||
      !/^[a-f0-9]{64}$/.test(input.inventoryHash)
    )
      throw new DataFailure(400);
    const digest = createHash("sha256")
      .update(
        JSON.stringify([
          "use-potion",
          input.name,
          input.epoch,
          input.revision,
          input.slot,
          input.life,
          input.mana,
          input.inventoryHash,
        ]),
      )
      .digest();
    return this.db.transaction(async (trx) => {
      const lease = await this.lease(trx, input);
      if (lease.character_name !== input.name || lease.character_epoch !== input.epoch) throw new DataFailure(403);
      const hero = await trx("Character").where({ AccountID: input.account, Name: input.name }).forUpdate().first();
      if (!hero || hero.DbVersion !== 1 || !Buffer.isBuffer(hero.Inventory) || hero.Inventory.length !== 760)
        throw new DataFailure(409);
      if (lease.item_operation_id === input.request) {
        const cached = lease.item_operation_result;
        if (
          !Buffer.isBuffer(lease.item_operation_hash) ||
          !lease.item_operation_hash.equals(digest) ||
          cached?.Inventory !== hero.Inventory.toString("hex") ||
          cached?.Life !== hero.Life ||
          cached?.Mana !== hero.Mana
        )
          throw new DataFailure(409);
        return cached;
      }
      if (
        lease.inventory_revision !== input.revision ||
        lease.inventory_revision >= 2147483647 ||
        hero.Life !== input.life ||
        hero.Mana !== input.mana ||
        createHash("sha256").update(hero.Inventory).digest("hex") !== input.inventoryHash
      )
        throw new DataFailure(409);
      const result = usePotion(hero.Inventory, hero, this.catalog!, input.slot, this.potionSettings),
        reply = { ...result, revision: lease.inventory_revision + (result.ok ? 1 : 0) };
      if (result.ok)
        await trx("Character")
          .where({ AccountID: input.account, Name: input.name })
          .update({
            ...(result.Mana !== hero.Mana ? { Mana: result.Mana } : {}),
            Inventory: Buffer.from(result.Inventory, "hex"),
          });
      await trx
        .withSchema("mu_runtime")
        .table("session_leases")
        .where("account_id", input.account)
        .update({
          inventory_revision: reply.revision,
          item_operation_id: input.request,
          item_operation_hash: digest,
          item_operation_result: JSON.stringify(reply),
        });
      return reply;
    });
  }
  async recoverPotion(
    input: Lease & {
      name: string;
      epoch: string;
      request: string;
      revision: number;
      life: number;
      fill: PotionFill;
      inventoryHash: string;
    },
  ) {
    if (
      typeof input.request !== "string" ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(input.request) ||
      !Number.isSafeInteger(input.revision) ||
      input.revision < 0 ||
      !input.fill ||
      typeof input.fill !== "object" ||
      ![input.life, input.fill.maximum, input.fill.remaining].every(
        (n) => Number.isFinite(n) && n >= 0 && n <= 2147483647 && n === Math.fround(n),
      ) ||
      input.life <= 0 ||
      input.fill.remaining <= 0 ||
      input.fill.remaining > input.fill.maximum ||
      typeof input.inventoryHash !== "string" ||
      !/^[a-f0-9]{64}$/.test(input.inventoryHash)
    )
      throw new DataFailure(400);
    const digest = createHash("sha256")
      .update(
        JSON.stringify([
          "potion-recovery",
          input.name,
          input.epoch,
          input.revision,
          input.life,
          input.fill.maximum,
          input.fill.remaining,
          input.inventoryHash,
        ]),
      )
      .digest();
    return this.db.transaction(async (trx) => {
      const lease = await this.lease(trx, input);
      if (lease.character_name !== input.name || lease.character_epoch !== input.epoch) throw new DataFailure(403);
      const hero = await trx("Character").where({ AccountID: input.account, Name: input.name }).forUpdate().first();
      if (!hero || hero.DbVersion !== 1 || !Buffer.isBuffer(hero.Inventory) || hero.Inventory.length !== 760)
        throw new DataFailure(409);
      const inventory = hero.Inventory.toString("hex");
      if (lease.item_operation_id === input.request) {
        const cached = lease.item_operation_result;
        if (
          !Buffer.isBuffer(lease.item_operation_hash) ||
          !lease.item_operation_hash.equals(digest) ||
          cached?.Life !== hero.Life ||
          cached?.Inventory !== inventory
        )
          throw new DataFailure(409);
        return cached;
      }
      if (
        lease.inventory_revision !== input.revision ||
        lease.inventory_revision >= 2147483647 ||
        hero.Life !== input.life ||
        createHash("sha256").update(hero.Inventory).digest("hex") !== input.inventoryHash
      )
        throw new DataFailure(409);
      let step;
      try {
        step = recoverPotion(hero.Life, withWingBonus(hero).MaxLife, input.fill);
      } catch {
        throw new DataFailure(409);
      }
      const reply = { ok: true, ...step, Inventory: inventory, revision: lease.inventory_revision + 1 };
      if (step.Life !== hero.Life)
        await trx("Character").where({ AccountID: input.account, Name: input.name }).update({ Life: step.Life });
      await trx
        .withSchema("mu_runtime")
        .table("session_leases")
        .where("account_id", input.account)
        .update({
          inventory_revision: reply.revision,
          item_operation_id: input.request,
          item_operation_hash: digest,
          item_operation_result: JSON.stringify(reply),
        });
      return reply;
    });
  }
  async restRecovery(
    input: Lease & {
      name: string;
      epoch: string;
      request: string;
      revision: number;
      life: number;
      mana: number;
      inventoryHash: string;
    },
  ) {
    if (
      typeof input.request !== "string" ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(input.request) ||
      !Number.isSafeInteger(input.revision) ||
      input.revision < 0 ||
      ![input.life, input.mana].every((n) => Number.isFinite(n) && n >= 0 && n <= 2147483647 && n === Math.fround(n)) ||
      input.life <= 0 ||
      typeof input.inventoryHash !== "string" ||
      !/^[a-f0-9]{64}$/.test(input.inventoryHash)
    )
      throw new DataFailure(400);
    const digest = createHash("sha256")
      .update(
        JSON.stringify([
          "rest-recovery",
          input.name,
          input.epoch,
          input.revision,
          input.life,
          input.mana,
          input.inventoryHash,
        ]),
      )
      .digest();
    return this.db.transaction(async (trx) => {
      const lease = await this.lease(trx, input);
      if (lease.character_name !== input.name || lease.character_epoch !== input.epoch) throw new DataFailure(403);
      const hero = await trx("Character").where({ AccountID: input.account, Name: input.name }).forUpdate().first();
      if (
        !hero ||
        hero.DbVersion !== 1 ||
        ![0, 1, 16, 17, 32, 33, 48].includes(hero.Class) ||
        !Buffer.isBuffer(hero.Inventory) ||
        hero.Inventory.length !== 760
      )
        throw new DataFailure(409);
      const inventory = hero.Inventory.toString("hex");
      if (lease.item_operation_id === input.request) {
        const cached = lease.item_operation_result;
        if (
          !Buffer.isBuffer(lease.item_operation_hash) ||
          !lease.item_operation_hash.equals(digest) ||
          cached?.Life !== hero.Life ||
          cached?.Mana !== hero.Mana ||
          cached?.Inventory !== inventory
        )
          throw new DataFailure(409);
        return cached;
      }
      if (
        lease.inventory_revision !== input.revision ||
        lease.inventory_revision >= 2147483647 ||
        hero.Life !== input.life ||
        hero.Mana !== input.mana ||
        createHash("sha256").update(hero.Inventory).digest("hex") !== input.inventoryHash
      )
        throw new DataFailure(409);
      let step;
      try {
        step = restVitals(withWingBonus(hero));
      } catch {
        throw new DataFailure(409);
      }
      const reply = { ok: true, ...step, Inventory: inventory, revision: lease.inventory_revision + 1 };
      if (step.Life !== hero.Life || step.Mana !== hero.Mana)
        await trx("Character")
          .where({ AccountID: input.account, Name: input.name })
          .update({ Life: step.Life, Mana: step.Mana });
      await trx
        .withSchema("mu_runtime")
        .table("session_leases")
        .where("account_id", input.account)
        .update({
          inventory_revision: reply.revision,
          item_operation_id: input.request,
          item_operation_hash: digest,
          item_operation_result: JSON.stringify(reply),
        });
      return reply;
    });
  }
  /** Atomic settlement of one agreed player trade over two selected characters (docs/COMBAT.md has no part in
   * it): both leases and inventories are fenced by revision and hash, the offered items are removed from both
   * bags first and then placed first-fit into the partner's bag, the zen offers are exchanged and both
   * receipts advance one revision. A refusal (no room, zen cap, changed offer) changes nothing. */
  async tradeSettle(input: { request: string; a: TradeParty; b: TradeParty }) {
    const sides = [input?.a, input?.b];
    if (
      !this.catalog ||
      typeof input?.request !== "string" ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(input.request) ||
      sides.some(
        (s) =>
          !s ||
          typeof s.name !== "string" ||
          !/^[\x21-\x7e]{4,10}$/.test(s.name) ||
          typeof s.epoch !== "string" ||
          !Number.isSafeInteger(s.revision) ||
          s.revision < 0 ||
          typeof s.inventoryHash !== "string" ||
          !/^[a-f0-9]{64}$/.test(s.inventoryHash) ||
          !Number.isInteger(s.money) ||
          !Array.isArray(s.offers) ||
          s.offers.length > 32 ||
          s.offers.some(
            (o) => !o || !Number.isInteger(o.slot) || typeof o.item !== "string" || !/^[a-f0-9]{20}$/.test(o.item),
          ),
      ) ||
      input.a.account === input.b.account ||
      input.a.name === input.b.name
    )
      throw new DataFailure(400);
    const parties = [input.a, input.b],
      ordered = [...parties].sort((x, y) => (x.account < y.account ? -1 : 1)),
      digest = createHash("sha256")
        .update(
          JSON.stringify([
            "trade",
            input.request,
            ...parties.map((s) => [s.name, s.epoch, s.revision, s.inventoryHash, s.money, s.offers]),
          ]),
        )
        .digest();
    return this.db.transaction(async (trx) => {
      const leases = new Map<TradeParty, any>(),
        heroes = new Map<TradeParty, any>();
      for (const side of ordered) {
        const lease = await this.lease(trx, side);
        if (lease.character_name !== side.name || lease.character_epoch !== side.epoch) throw new DataFailure(403);
        leases.set(side, lease);
      }
      for (const side of ordered) {
        const hero = await trx("Character").where({ AccountID: side.account, Name: side.name }).forUpdate().first();
        if (!hero || hero.DbVersion !== 1 || !Buffer.isBuffer(hero.Inventory) || hero.Inventory.length !== 760)
          throw new DataFailure(409);
        heroes.set(side, hero);
      }
      const receipts = parties.map((s) => leases.get(s).item_operation_id === input.request);
      if (receipts.some(Boolean)) {
        const cached = leases.get(input.a).item_operation_result;
        if (
          !receipts.every(Boolean) ||
          !parties.every((s) => leases.get(s).item_operation_hash?.equals?.(digest)) ||
          cached?.a?.Inventory !== heroes.get(input.a).Inventory.toString("hex") ||
          cached?.b?.Inventory !== heroes.get(input.b).Inventory.toString("hex")
        )
          throw new DataFailure(409);
        return cached;
      }
      for (const side of parties) {
        const lease = leases.get(side),
          hero = heroes.get(side);
        if (
          lease.inventory_revision !== side.revision ||
          lease.inventory_revision >= 2147483647 ||
          createHash("sha256").update(hero.Inventory).digest("hex") !== side.inventoryHash
        )
          throw new DataFailure(409);
      }
      const view = (side: TradeParty) => ({
          Inventory: heroes.get(side).Inventory as Buffer,
          Money: heroes.get(side).Money ?? 0,
          offers: side.offers.map((o) => ({ slot: o.slot, item: Buffer.from(o.item, "hex") })),
          offeredMoney: side.money,
        }),
        plan = tradeInventories(view(input.a), view(input.b), this.catalog!);
      const reply = (ok: boolean, reason: string | null, extra: { a?: object; b?: object } = {}) => ({
        ok,
        reason,
        a: {
          Inventory: heroes.get(input.a).Inventory.toString("hex"),
          Money: heroes.get(input.a).Money ?? 0,
          revision: leases.get(input.a).inventory_revision,
          ...extra.a,
        },
        b: {
          Inventory: heroes.get(input.b).Inventory.toString("hex"),
          Money: heroes.get(input.b).Money ?? 0,
          revision: leases.get(input.b).inventory_revision,
          ...extra.b,
        },
      });
      if (!plan.ok) return reply(false, plan.reason);
      const finals = new Map<TradeParty, { out: Buffer; final: Buffer; money: number }>([
        [input.a, { out: plan.aOut, final: plan.aFinal, money: plan.moneyA }],
        [input.b, { out: plan.bOut, final: plan.bFinal, money: plan.moneyB }],
      ]);
      // Two phases keep every serial in exactly one bag after each statement.
      for (const side of ordered)
        await trx("Character")
          .where({ AccountID: side.account, Name: side.name })
          .update({ Inventory: finals.get(side)!.out });
      for (const side of ordered)
        await trx("Character")
          .where({ AccountID: side.account, Name: side.name })
          .update({ Inventory: finals.get(side)!.final, Money: finals.get(side)!.money });
      const result = reply(true, null, {
        a: {
          Inventory: plan.aFinal.toString("hex"),
          Money: plan.moneyA,
          revision: leases.get(input.a).inventory_revision + 1,
        },
        b: {
          Inventory: plan.bFinal.toString("hex"),
          Money: plan.moneyB,
          revision: leases.get(input.b).inventory_revision + 1,
        },
      });
      for (const side of parties)
        await trx
          .withSchema("mu_runtime")
          .table("session_leases")
          .where("account_id", side.account)
          .update({
            inventory_revision: leases.get(side).inventory_revision + 1,
            item_operation_id: input.request,
            item_operation_hash: digest,
            item_operation_result: JSON.stringify(result),
          });
      return result;
    });
  }
  /** UserAttack gObjSatanSprite / gObjDenorantSprite: each hit of a worn Satan (cost 3) or Dinorant (cost 1)
   * with durability costs the owner that much Life. The source lets the cost kill silently (Life 0 without a
   * death); here the cost is refused unless the owner survives it (docs/SOURCE_BUG_FIXES.md). */
  async helperCost(
    input: Lease & {
      name: string;
      epoch: string;
      request: string;
      revision: number;
      life: number;
      cost: number;
      inventoryHash: string;
    },
  ) {
    if (
      !this.catalog ||
      typeof input.request !== "string" ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(input.request) ||
      !Number.isSafeInteger(input.revision) ||
      input.revision < 0 ||
      !Number.isFinite(input.life) ||
      input.life <= 0 ||
      input.life > 2147483647 ||
      input.life !== Math.fround(input.life) ||
      (input.cost !== 1 && input.cost !== 3) ||
      typeof input.inventoryHash !== "string" ||
      !/^[a-f0-9]{64}$/.test(input.inventoryHash)
    )
      throw new DataFailure(400);
    const digest = createHash("sha256")
      .update(
        JSON.stringify([
          "helper-cost",
          input.name,
          input.epoch,
          input.revision,
          input.life,
          input.cost,
          input.inventoryHash,
        ]),
      )
      .digest();
    return this.db.transaction(async (trx) => {
      const lease = await this.lease(trx, input);
      if (lease.character_name !== input.name || lease.character_epoch !== input.epoch) throw new DataFailure(403);
      const hero = await trx("Character").where({ AccountID: input.account, Name: input.name }).forUpdate().first();
      if (!hero || hero.DbVersion !== 1 || !Buffer.isBuffer(hero.Inventory) || hero.Inventory.length !== 760)
        throw new DataFailure(409);
      const inventory = hero.Inventory.toString("hex");
      if (lease.item_operation_id === input.request) {
        const cached = lease.item_operation_result;
        if (
          !Buffer.isBuffer(lease.item_operation_hash) ||
          !lease.item_operation_hash.equals(digest) ||
          cached?.Life !== hero.Life ||
          cached?.Inventory !== inventory
        )
          throw new DataFailure(409);
        return cached;
      }
      if (
        lease.inventory_revision !== input.revision ||
        lease.inventory_revision >= 2147483647 ||
        hero.Life !== input.life ||
        createHash("sha256").update(hero.Inventory).digest("hex") !== input.inventoryHash
      )
        throw new DataFailure(409);
      let helper;
      try {
        helper = storedInventory(hero.Inventory, this.catalog!).find((row) => row.slot === 8);
      } catch {
        throw new DataFailure(409);
      }
      const id = helper?.metadata.id,
        ok =
          !!helper &&
          plainHelper(helper, false) &&
          helper.bytes[2]! > 0 &&
          id === (input.cost === 3 ? 417 : 419) &&
          hero.Life > input.cost,
        Life = ok ? Math.fround(hero.Life - input.cost) : hero.Life,
        revision = lease.inventory_revision + (ok ? 1 : 0),
        reply = { ok, reason: ok ? null : "no_helper_effect", Life, Inventory: inventory, revision };
      if (ok) await trx("Character").where({ AccountID: input.account, Name: input.name }).update({ Life });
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
  /** /move: checks the destination's level, reset, grand reset and VIP gates against the durable character and
   * debits the price in one fenced transaction. The caller warps only after an ok reply. A refusal names the
   * value it needs as `limit` and changes nothing. */
  async moveCharge(input: ChargeInput & { destination: string }) {
    return this.fixedCharge("move-charge", "moved", input?.destination, input);
  }
  /** /banpost and /unbanpost: sets Character.BanPost of the named character (online or not). The caller is
   * authenticated by its lease; the operation is idempotent, so it needs no replay record. ok is false when no
   * such character exists. */
  async setPostBan(input: Lease & { name: string; epoch: string; target: string; banned: 0 | 1 }) {
    if (
      typeof input?.target !== "string" ||
      !/^[\x21-\x7e]{1,10}$/.test(input.target) ||
      (input.banned !== 0 && input.banned !== 1)
    )
      throw new DataFailure(400);
    return this.db.transaction(async (trx) => {
      const lease = await this.lease(trx, input);
      if (lease.character_name !== input.name || lease.character_epoch !== input.epoch) throw new DataFailure(403);
      const rows = await trx("Character").where({ Name: input.target }).forUpdate().select("Name", "BanPost");
      if (rows.length > 1) throw new DataFailure(409);
      if (rows.length === 1) await trx("Character").where({ Name: input.target }).update({ BanPost: input.banned });
      return { ok: rows.length === 1, target: rows[0]?.Name ?? input.target, banned: input.banned };
    });
  }
  /** /divorce: clears IsMarried/MarryName on the caller and on the recorded spouse (online or not), only while the
   * spouse row still names the caller. No money or inventory changes, so the lease and epoch are the only fence. */
  async divorce(input: Lease & { name: string; epoch: string }) {
    return this.db.transaction(async (trx) => {
      const lease = await this.lease(trx, input);
      if (lease.character_name !== input.name || lease.character_epoch !== input.epoch) throw new DataFailure(403);
      const rows = await trx("Character")
        .where({ AccountID: input.account, Name: input.name })
        .forUpdate()
        .select("IsMarried", "MarryName");
      if (rows.length !== 1) throw new DataFailure(409);
      const spouse = rows[0].IsMarried === 1 && typeof rows[0].MarryName === "string" ? rows[0].MarryName : "";
      if (spouse === "") return { ok: false, spouse: "" };
      const others = await trx("Character").where({ Name: spouse }).forUpdate().select("Name", "MarryName");
      if (others.length > 1) throw new DataFailure(409);
      await trx("Character")
        .where({ AccountID: input.account, Name: input.name })
        .update({ IsMarried: 0, MarryName: null });
      if (others.length === 1 && others[0].MarryName === input.name)
        await trx("Character").where({ Name: spouse }).update({ IsMarried: 0, MarryName: null });
      return { ok: true, spouse };
    });
  }
  /** /marry + /accept: both characters pay `price` and become each other's spouse (Character.IsMarried = 1,
   * MarryName = the other's name) in one transaction. The accepting character's lease carries the usual fence and the
   * replay cache; the proposer's live lease row (account, character, epoch, revision, inventory hash) is verified and
   * its revision advanced, since its Zen changes. A stale fence is 409; a refusal changes nothing. */
  async marry(
    input: Lease & {
      name: string;
      epoch: string;
      request: string;
      revision: number;
      inventoryHash: string;
      price: number;
      minLevel: number;
      spouse: { account: string; name: string; epoch: string; revision: number; inventoryHash: string };
    },
  ) {
    const bounded = (n: unknown, max: number) => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= max,
      sp = input?.spouse;
    if (
      typeof input?.request !== "string" ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(input.request) ||
      !Number.isSafeInteger(input.revision) ||
      input.revision < 0 ||
      typeof input.inventoryHash !== "string" ||
      !/^[a-f0-9]{64}$/.test(input.inventoryHash) ||
      !bounded(input.price, 2000000000) ||
      !bounded(input.minLevel, 400) ||
      typeof sp?.account !== "string" ||
      sp.account.length > 10 ||
      sp.account === input.account ||
      !wireName(sp.name) ||
      sp.name === input.name ||
      typeof sp.epoch !== "string" ||
      !Number.isSafeInteger(sp.revision) ||
      sp.revision < 0 ||
      typeof sp.inventoryHash !== "string" ||
      !/^[a-f0-9]{64}$/.test(sp.inventoryHash)
    )
      throw new DataFailure(400);
    const digest = createHash("sha256")
      .update(
        JSON.stringify([
          "marry",
          input.name,
          input.epoch,
          input.revision,
          input.inventoryHash,
          input.price,
          input.minLevel,
          sp,
        ]),
      )
      .digest();
    return this.db.transaction(async (trx) => {
      // Both lease rows are locked in account order so crossing accepts cannot deadlock.
      await trx
        .withSchema("mu_runtime")
        .table("session_leases")
        .whereIn("account_id", [input.account, sp.account])
        .orderBy("account_id")
        .forUpdate()
        .select("account_id");
      const lease = await this.lease(trx, input);
      if (lease.character_name !== input.name || lease.character_epoch !== input.epoch) throw new DataFailure(403);
      const other = await trx
        .withSchema("mu_runtime")
        .table("session_leases")
        .where("account_id", sp.account)
        .where("expires_at", ">", trx.fn.now())
        .first();
      if (!other || other.character_name !== sp.name || other.character_epoch !== sp.epoch) throw new DataFailure(409);
      const rows = await trx("Character")
        .where((q) =>
          q.where({ AccountID: input.account, Name: input.name }).orWhere({ AccountID: sp.account, Name: sp.name }),
        )
        .orderBy("Name")
        .forUpdate();
      const self = rows.find((r) => r.Name === input.name),
        mate = rows.find((r) => r.Name === sp.name);
      const valid = (r: any) =>
        r &&
        r.DbVersion === 1 &&
        Buffer.isBuffer(r.Inventory) &&
        r.Inventory.length === 760 &&
        Number.isInteger(r.Money) &&
        r.Money >= 0;
      if (rows.length !== 2 || !valid(self) || !valid(mate)) throw new DataFailure(409);
      if (lease.item_operation_id === input.request) {
        const cached = lease.item_operation_result;
        if (
          !Buffer.isBuffer(lease.item_operation_hash) ||
          !lease.item_operation_hash.equals(digest) ||
          cached?.Money !== self.Money
        )
          throw new DataFailure(409);
        return cached;
      }
      if (
        lease.inventory_revision !== input.revision ||
        other.inventory_revision !== sp.revision ||
        lease.inventory_revision >= 2147483647 ||
        other.inventory_revision >= 2147483647 ||
        createHash("sha256").update(self.Inventory).digest("hex") !== input.inventoryHash ||
        createHash("sha256").update(mate.Inventory).digest("hex") !== sp.inventoryHash
      )
        throw new DataFailure(409);
      const married = (r: any) => r.IsMarried !== 0 || (r.MarryName ?? "") !== "";
      const reason = married(self)
        ? "married"
        : married(mate)
          ? "spouse_married"
          : self.cLevel < input.minLevel
            ? "level"
            : mate.cLevel < input.minLevel
              ? "spouse_level"
              : self.Money < input.price
                ? "money"
                : mate.Money < input.price
                  ? "spouse_money"
                  : "married_now";
      const ok = reason === "married_now",
        revision = lease.inventory_revision + (ok ? 1 : 0),
        reply = {
          ok,
          reason,
          Money: self.Money - (ok ? input.price : 0),
          spouseMoney: mate.Money - (ok ? input.price : 0),
          revision,
          spouseRevision: other.inventory_revision + (ok ? 1 : 0),
        };
      if (ok) {
        await trx("Character")
          .where({ AccountID: input.account, Name: input.name })
          .update({ Money: reply.Money, IsMarried: 1, MarryName: sp.name });
        await trx("Character")
          .where({ AccountID: sp.account, Name: sp.name })
          .update({ Money: reply.spouseMoney, IsMarried: 1, MarryName: input.name });
        await trx
          .withSchema("mu_runtime")
          .table("session_leases")
          .where("account_id", sp.account)
          .update({ inventory_revision: reply.spouseRevision });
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
  /** /banchar and /unbanchar: sets or clears the blocked bit (CtlCode & 1) of the named character, which
   * the next selection refuses. Only that bit changes. */
  async setCharBan(input: Lease & { name: string; epoch: string; target: string; banned: 0 | 1 }) {
    if (
      typeof input?.target !== "string" ||
      !/^[\x21-\x7e]{1,10}$/.test(input.target) ||
      (input.banned !== 0 && input.banned !== 1)
    )
      throw new DataFailure(400);
    return this.db.transaction(async (trx) => {
      const lease = await this.lease(trx, input);
      if (lease.character_name !== input.name || lease.character_epoch !== input.epoch) throw new DataFailure(403);
      const rows = await trx("Character").where({ Name: input.target }).forUpdate().select("Name", "CtlCode");
      if (rows.length > 1 || (rows.length === 1 && !Number.isInteger(rows[0].CtlCode))) throw new DataFailure(409);
      if (rows.length === 1)
        await trx("Character")
          .where({ Name: input.target })
          .update({ CtlCode: input.banned ? rows[0].CtlCode | 1 : rows[0].CtlCode & ~1 });
      return { ok: rows.length === 1, target: rows[0]?.Name ?? input.target, banned: input.banned };
    });
  }
  /** GM /reload 2: the shop files are read again and validated; the stock sold afterwards is the new one. An
   * invalid file changes nothing ({ ok: false }). The caller is authenticated by its lease. */
  async reloadShops(input: Lease & { name: string; epoch: string }) {
    if (!this.catalog?.reloadShops) throw new DataFailure(400);
    await this.db.transaction(async (trx) => {
      const lease = await this.lease(trx, input);
      if (lease.character_name !== input.name || lease.character_epoch !== input.epoch) throw new DataFailure(403);
    });
    try {
      await this.catalog.reloadShops();
    } catch {
      return { ok: false };
    }
    return { ok: true };
  }
  /** GM /setlevel and /setzen: sets the level (with the experience at the start of that level; stats, points and
   * vitals stay as they are) or the Zen of the named character, online or not. The caller is authenticated by its
   * lease; the GameServer disconnects an online target so that it re-enters with the stored values. */
  async setCharacterValue(
    input: Lease & { name: string; epoch: string; target: string; field: "level" | "zen"; value: number },
  ) {
    if (
      typeof input?.target !== "string" ||
      !/^[\x21-\x7e]{1,10}$/.test(input.target) ||
      (input.field !== "level" && input.field !== "zen") ||
      !Number.isInteger(input.value) ||
      input.value < (input.field === "level" ? 1 : 0) ||
      input.value > (input.field === "level" ? this.settings.maxLevel : 2000000000)
    )
      throw new DataFailure(400);
    return this.db.transaction(async (trx) => {
      const lease = await this.lease(trx, input);
      if (lease.character_name !== input.name || lease.character_epoch !== input.epoch) throw new DataFailure(403);
      const rows = await trx("Character").where({ Name: input.target }).forUpdate().select("Name");
      if (rows.length > 1) throw new DataFailure(409);
      if (rows.length === 0) return { ok: false, reason: "no_character", target: input.target };
      const name = rows[0].Name as string;
      await trx("Character")
        .where({ Name: name })
        .update(
          input.field === "level"
            ? {
                cLevel: input.value,
                Experience: storedExperience(input.value > 1 ? experienceThreshold(input.value - 1) : 0),
              }
            : { Money: input.value },
        );
      return { ok: true, reason: "set", target: name, field: input.field, value: input.value };
    });
  }
  /** Fixed-price chat commands (/online, /post, /buy, /sell, /clearinventory): the same fenced gates and debit as
   * /move, keyed by the command name; the success reason is "charged". */
  async commandCharge(input: ChargeInput & { command: string }) {
    return this.fixedCharge("command-charge", "charged", input?.command, input);
  }
  /** /clearinventory: the fixed charge, and on success every bag slot (12..75) is emptied; worn items stay. */
  async clearInventory(input: ChargeInput) {
    return this.fixedCharge("clear-inventory", "cleared", "inventory", input, (inventory) => {
      const next = Buffer.from(inventory);
      next.fill(255, 120, 760);
      return next;
    });
  }
  /** /resetskills: the fixed charge, and on success the MagicList returns to the class template (the skills a
   * new character of the base class owns); learned skills are lost, the learning scrolls are not refunded. */
  async resetSkills(input: ChargeInput) {
    return this.fixedCharge("reset-skills", "reset", "skills", input, undefined, undefined, (hero) => {
      const template = characterTemplate((hero.Class >> 4) << 4);
      if (!template) throw new DataFailure(409);
      return Buffer.from(template.MagicList);
    });
  }
  /** /evo: the fixed charge, and on success the character changes to its second class (Dark Wizard 0 -> Soul
   * Master 1, Dark Knight 16 -> Blade Knight 17, Fairy Elf 32 -> Muse Elf 33). Any other class is refused 409:
   * the GameServer answers Magic Gladiators and already evolved characters before it asks. */
  async evolve(input: ChargeInput) {
    return this.fixedCharge("evolve", "evolved", "evolve", input, undefined, undefined, undefined, (hero) => {
      if (![0, 16, 32].includes(hero.Class)) throw new DataFailure(409);
      return hero.Class + 1;
    });
  }
  /** /buyvip: the fenced charge with the MU_VIP_* gates (level, resets, grand resets, credits threshold, zen);
   * an active VIP is refused with its expiry as the limit, a purchase sets IsVip and VipExpirationTime (now + days).
   * The request carries only the lease and the fences: every number comes from the DataServer's own settings. */
  async buyVip(
    input: Lease & { name: string; epoch: string; request: string; revision: number; inventoryHash: string },
  ) {
    const policy = this.vipSystem;
    return this.fixedCharge(
      "buy-vip",
      "bought",
      "vip",
      {
        ...input,
        price: policy.zen,
        minLevel: policy.minLevel,
        minResets: policy.minResets,
        minGrandResets: policy.minGrandResets,
        minCredits: policy.requiredCredits,
        vipOnly: 0,
      },
      undefined,
      policy,
    );
  }
  private async fixedCharge(
    kind: string,
    success: string,
    target: unknown,
    input: ChargeInput,
    effect?: (inventory: Buffer) => Buffer,
    purchase?: VipSettings,
    magic?: (hero: { Class: number }) => Buffer,
    evolve?: (hero: { Class: number }) => number,
  ) {
    const bounded = (n: unknown, max: number) => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= max;
    if (
      typeof input?.request !== "string" ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(input.request) ||
      !Number.isSafeInteger(input.revision) ||
      input.revision < 0 ||
      typeof input.inventoryHash !== "string" ||
      !/^[a-f0-9]{64}$/.test(input.inventoryHash) ||
      typeof target !== "string" ||
      !/^[a-z][a-z0-9]{0,23}$/.test(target) ||
      !bounded(input.price, 2000000000) ||
      !bounded(input.minLevel, 400) ||
      !bounded(input.minResets, 2147483647) ||
      !bounded(input.minGrandResets, 2147483647) ||
      !bounded(input.minCredits ?? 0, 2147483647) ||
      (input.postBan !== undefined && input.postBan !== 0 && input.postBan !== 1) ||
      (input.vipOnly !== 0 && input.vipOnly !== 1)
    )
      throw new DataFailure(400);
    const minCredits = input.minCredits ?? 0;
    const digest = createHash("sha256")
      .update(
        JSON.stringify([
          kind,
          input.name,
          input.epoch,
          input.revision,
          input.inventoryHash,
          target,
          input.price,
          input.minLevel,
          input.minResets,
          input.minGrandResets,
          minCredits,
          input.vipOnly,
          input.postBan ?? 0,
        ]),
      )
      .digest();
    return this.db.transaction(async (trx) => {
      const lease = await this.lease(trx, input);
      if (lease.character_name !== input.name || lease.character_epoch !== input.epoch) throw new DataFailure(403);
      const hero = await trx("Character").where({ AccountID: input.account, Name: input.name }).forUpdate().first();
      if (
        !hero ||
        hero.DbVersion !== 1 ||
        !Buffer.isBuffer(hero.Inventory) ||
        hero.Inventory.length !== 760 ||
        !Number.isInteger(hero.Money) ||
        hero.Money < 0 ||
        hero.Money > 2000000000 ||
        (magic && (!Buffer.isBuffer(hero.MagicList) || hero.MagicList.length !== 60))
      )
        throw new DataFailure(409);
      const inventory = hero.Inventory.toString("hex");
      if (lease.item_operation_id === input.request) {
        const cached = lease.item_operation_result;
        if (
          !Buffer.isBuffer(lease.item_operation_hash) ||
          !lease.item_operation_hash.equals(digest) ||
          cached?.Inventory !== inventory ||
          cached.Money !== hero.Money ||
          (magic && cached.MagicList !== hero.MagicList.toString("hex")) ||
          (evolve && cached.Class !== hero.Class)
        )
          throw new DataFailure(409);
        return cached;
      }
      if (
        lease.inventory_revision !== input.revision ||
        lease.inventory_revision >= 2147483647 ||
        createHash("sha256").update(hero.Inventory).digest("hex") !== input.inventoryHash
      )
        throw new DataFailure(409);
      const now = Number((await trx.raw("SELECT extract(epoch from clock_timestamp()) AS now")).rows[0].now),
        vip = hero.IsVip === 1 && Number.isInteger(hero.VipExpirationTime) && hero.VipExpirationTime > now;
      let credits = 0;
      if (minCredits > 0) {
        const rows = await trx("MEMB_CREDITS")
          .whereRaw('lower("memb___id" COLLATE "C") = ?', [input.account.toLowerCase()])
          .forUpdate()
          .select("credits");
        if (rows.length > 1 || rows.some((row) => !Number.isInteger(row.credits) || row.credits < 0))
          throw new DataFailure(409);
        credits = rows[0]?.credits ?? 0;
      }
      const gate = purchase
        ? !purchase.enabled
          ? ["disabled", null]
          : vip
            ? ["already", hero.VipExpirationTime]
            : null
        : null;
      const [reason, limit] =
        gate ??
        (hero.cLevel < input.minLevel
          ? ["level", input.minLevel]
          : (hero.Resets ?? 0) < input.minResets
            ? ["resets", input.minResets]
            : (hero.GrandResets ?? 0) < input.minGrandResets
              ? ["grand_resets", input.minGrandResets]
              : credits < minCredits
                ? ["credits", minCredits]
                : input.vipOnly === 1 && !vip
                  ? ["vip", null]
                  : input.postBan === 1 && hero.BanPost !== 0
                    ? ["banned", null]
                    : hero.Money < input.price
                      ? ["money", input.price]
                      : [success, null]);
      const ok = reason === success,
        vipUntil = ok && purchase ? Math.trunc(now) + purchase.durationDays * 86400 : null;
      if (vipUntil !== null && vipUntil > 2147483647) throw new DataFailure(409);
      const Money = hero.Money - (ok ? input.price : 0),
        revision = lease.inventory_revision + (ok ? 1 : 0),
        next = ok && effect ? effect(hero.Inventory) : hero.Inventory,
        nextMagic: Buffer | undefined = magic ? (ok ? magic(hero) : hero.MagicList) : undefined,
        nextClass: number | undefined = evolve ? (ok ? evolve(hero) : hero.Class) : undefined,
        reply = {
          ok,
          reason,
          limit,
          Money,
          Inventory: next.toString("hex"),
          revision,
          ...(nextMagic ? { MagicList: nextMagic.toString("hex") } : {}),
          ...(nextClass !== undefined ? { Class: nextClass } : {}),
          ...(purchase ? { vipUntil: vipUntil ?? (vip ? hero.VipExpirationTime : 0) } : {}),
        };
      if (
        ok &&
        (input.price > 0 ||
          next !== hero.Inventory ||
          vipUntil !== null ||
          nextMagic !== undefined ||
          nextClass !== undefined)
      )
        await trx("Character")
          .where({ AccountID: input.account, Name: input.name })
          .update({
            Money,
            ...(next !== hero.Inventory ? { Inventory: next } : {}),
            ...(nextMagic && !nextMagic.equals(hero.MagicList) ? { MagicList: nextMagic } : {}),
            ...(vipUntil !== null ? { IsVip: 1, VipExpirationTime: vipUntil } : {}),
            ...(nextClass !== undefined && nextClass !== hero.Class ? { Class: nextClass } : {}),
          });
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
  /** UserMagic gObjSecondDurDown: the worn wing loses one durability point. The caller counts the source's
   * 565 ten-second calls; the durable change is fenced like the other single-item operations and refused
   * (no change, no revision) when no plain first-generation wing with durability is worn. */
  async wingWear(
    input: Lease & {
      name: string;
      epoch: string;
      request: string;
      revision: number;
      inventoryHash: string;
    },
  ) {
    if (
      !this.catalog ||
      typeof input.request !== "string" ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(input.request) ||
      !Number.isSafeInteger(input.revision) ||
      input.revision < 0 ||
      typeof input.inventoryHash !== "string" ||
      !/^[a-f0-9]{64}$/.test(input.inventoryHash)
    )
      throw new DataFailure(400);
    const digest = createHash("sha256")
      .update(JSON.stringify(["wing-wear", input.name, input.epoch, input.revision, input.inventoryHash]))
      .digest();
    return this.db.transaction(async (trx) => {
      const lease = await this.lease(trx, input);
      if (lease.character_name !== input.name || lease.character_epoch !== input.epoch) throw new DataFailure(403);
      const hero = await trx("Character").where({ AccountID: input.account, Name: input.name }).forUpdate().first();
      if (!hero || hero.DbVersion !== 1 || !Buffer.isBuffer(hero.Inventory) || hero.Inventory.length !== 760)
        throw new DataFailure(409);
      if (lease.item_operation_id === input.request) {
        const cached = lease.item_operation_result;
        if (
          !Buffer.isBuffer(lease.item_operation_hash) ||
          !lease.item_operation_hash.equals(digest) ||
          cached?.Inventory !== hero.Inventory.toString("hex")
        )
          throw new DataFailure(409);
        return cached;
      }
      if (
        lease.inventory_revision !== input.revision ||
        lease.inventory_revision >= 2147483647 ||
        createHash("sha256").update(hero.Inventory).digest("hex") !== input.inventoryHash
      )
        throw new DataFailure(409);
      let wing;
      try {
        wing = storedInventory(hero.Inventory, this.catalog!).find((row) => row.slot === 7);
      } catch {
        throw new DataFailure(409);
      }
      const ok = !!wing && plainWing(wing) && wing.bytes[2]! > 0,
        next = Buffer.from(hero.Inventory);
      if (ok) next[72] = next[72]! - 1;
      const revision = lease.inventory_revision + (ok ? 1 : 0),
        reply = {
          ok,
          reason: ok ? null : "no_wing",
          Inventory: next.toString("hex"),
          durability: ok ? next[72]! : null,
          revision,
        };
      if (ok) await trx("Character").where({ AccountID: input.account, Name: input.name }).update({ Inventory: next });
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
  /** Life gained from a party member's Elf Heal or from a worn wing's regeneration option: adds Life (float32,
   * capped at MaxLife) to the receiver's own durable character. Fenced like helperCost; the caster pays its mana separately. */
  async lifeHeal(
    input: Lease & {
      name: string;
      epoch: string;
      request: string;
      revision: number;
      life: number;
      heal: number;
      inventoryHash: string;
    },
  ) {
    if (
      typeof input.request !== "string" ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(input.request) ||
      !Number.isSafeInteger(input.revision) ||
      input.revision < 0 ||
      !Number.isFinite(input.life) ||
      input.life <= 0 ||
      input.life > 2147483647 ||
      input.life !== Math.fround(input.life) ||
      !Number.isFinite(input.heal) ||
      input.heal !== Math.fround(input.heal) ||
      input.heal <= 0 ||
      input.heal > 65535 ||
      typeof input.inventoryHash !== "string" ||
      !/^[a-f0-9]{64}$/.test(input.inventoryHash)
    )
      throw new DataFailure(400);
    const digest = createHash("sha256")
      .update(
        JSON.stringify([
          "life-heal",
          input.name,
          input.epoch,
          input.revision,
          input.life,
          input.heal,
          input.inventoryHash,
        ]),
      )
      .digest();
    return this.db.transaction(async (trx) => {
      const lease = await this.lease(trx, input);
      if (lease.character_name !== input.name || lease.character_epoch !== input.epoch) throw new DataFailure(403);
      const hero = await trx("Character").where({ AccountID: input.account, Name: input.name }).forUpdate().first();
      if (!hero || hero.DbVersion !== 1 || !Buffer.isBuffer(hero.Inventory) || hero.Inventory.length !== 760)
        throw new DataFailure(409);
      const inventory = hero.Inventory.toString("hex");
      if (lease.item_operation_id === input.request) {
        const cached = lease.item_operation_result;
        if (
          !Buffer.isBuffer(lease.item_operation_hash) ||
          !lease.item_operation_hash.equals(digest) ||
          cached?.Life !== hero.Life ||
          cached?.Inventory !== inventory
        )
          throw new DataFailure(409);
        return cached;
      }
      if (
        lease.inventory_revision !== input.revision ||
        lease.inventory_revision >= 2147483647 ||
        hero.Life !== input.life ||
        createHash("sha256").update(hero.Inventory).digest("hex") !== input.inventoryHash
      )
        throw new DataFailure(409);
      const Life = Math.min(withWingBonus(hero).MaxLife, Math.fround(hero.Life + input.heal)),
        revision = lease.inventory_revision + 1,
        reply = { ok: true, Life, Inventory: inventory, revision };
      await trx("Character").where({ AccountID: input.account, Name: input.name }).update({ Life });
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
  async regenerateMana(
    input: Lease & {
      name: string;
      epoch: string;
      request: string;
      revision: number;
      mana: number;
      ability: number;
      safe: boolean;
      inventoryHash: string;
    },
  ) {
    if (
      !this.catalog ||
      typeof input.request !== "string" ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(input.request) ||
      !Number.isSafeInteger(input.revision) ||
      input.revision < 0 ||
      !Number.isFinite(input.mana) ||
      input.mana < 0 ||
      input.mana > 2147483647 ||
      !Number.isInteger(input.ability) ||
      input.ability < 0 ||
      input.ability > 65535 ||
      typeof input.safe !== "boolean" ||
      typeof input.inventoryHash !== "string" ||
      !/^[a-f0-9]{64}$/.test(input.inventoryHash)
    )
      throw new DataFailure(400);
    const digest = createHash("sha256")
      .update(
        JSON.stringify([
          "mana-regeneration",
          input.name,
          input.epoch,
          input.revision,
          input.mana,
          input.ability,
          input.safe,
          input.inventoryHash,
        ]),
      )
      .digest();
    return this.db.transaction(async (trx) => {
      const lease = await this.lease(trx, input);
      if (lease.character_name !== input.name || lease.character_epoch !== input.epoch) throw new DataFailure(403);
      const hero = await trx("Character").where({ AccountID: input.account, Name: input.name }).forUpdate().first();
      if (!hero || hero.DbVersion !== 1 || !Buffer.isBuffer(hero.Inventory) || hero.Inventory.length !== 760)
        throw new DataFailure(409);
      const inventory = hero.Inventory.toString("hex");
      if (lease.item_operation_id === input.request) {
        const cached = lease.item_operation_result;
        if (
          !Buffer.isBuffer(lease.item_operation_hash) ||
          !lease.item_operation_hash.equals(digest) ||
          cached?.Inventory !== inventory ||
          cached?.Mana !== hero.Mana
        )
          throw new DataFailure(409);
        return cached;
      }
      if (
        lease.inventory_revision !== input.revision ||
        lease.inventory_revision >= 2147483647 ||
        hero.Mana !== input.mana ||
        createHash("sha256").update(hero.Inventory).digest("hex") !== input.inventoryHash
      )
        throw new DataFailure(409);
      let step;
      try {
        step = regenerateMana(withWingBonus(hero), input.ability, input.safe);
      } catch {
        throw new DataFailure(409);
      }
      const reply = {
        ok: step.changed,
        Mana: step.Mana,
        Ability: step.Ability,
        MaxAbility: step.MaxAbility,
        Inventory: inventory,
        revision: lease.inventory_revision + (step.changed ? 1 : 0),
      };
      if (step.changed && step.Mana !== hero.Mana)
        await trx("Character").where({ AccountID: input.account, Name: input.name }).update({ Mana: step.Mana });
      await trx
        .withSchema("mu_runtime")
        .table("session_leases")
        .where("account_id", input.account)
        .update({
          inventory_revision: reply.revision,
          item_operation_id: input.request,
          item_operation_hash: digest,
          item_operation_result: JSON.stringify(reply),
        });
      return reply;
    });
  }
  async allocateStat(input: Lease & { name: string; epoch: string; request: string; revision: number; stat: number }) {
    if (
      typeof input.request !== "string" ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(input.request) ||
      !Number.isSafeInteger(input.revision) ||
      input.revision < 0 ||
      !Number.isInteger(input.stat) ||
      input.stat < 0 ||
      input.stat > 3
    )
      throw new DataFailure(400);
    const digest = createHash("sha256")
      .update(JSON.stringify(["allocate-stat", input.name, input.epoch, input.revision, input.stat]))
      .digest();
    return this.db.transaction(async (trx) => {
      const lease = await this.lease(trx, input);
      if (lease.character_name !== input.name || lease.character_epoch !== input.epoch) throw new DataFailure(403);
      const hero = await trx("Character").where({ AccountID: input.account, Name: input.name }).forUpdate().first();
      if (!hero || hero.DbVersion !== 1) throw new DataFailure(409);
      const bytes = hero.Inventory ?? Buffer.alloc(760, 255);
      if (!Buffer.isBuffer(bytes) || bytes.length !== 760) throw new DataFailure(409);
      if (lease.item_operation_id === input.request) {
        const cached = lease.item_operation_result;
        if (
          !Buffer.isBuffer(lease.item_operation_hash) ||
          !lease.item_operation_hash.equals(digest) ||
          cached?.Inventory !== bytes.toString("hex") ||
          statStateFields.some((f) => cached?.[f] !== hero[f])
        )
          throw new DataFailure(409);
        return cached;
      }
      if (lease.inventory_revision !== input.revision || lease.inventory_revision >= 2147483647)
        throw new DataFailure(409);
      let result;
      try {
        result = allocateStat(
          hero,
          input.stat,
          statCap(this.addCommand, hero.Class, statFields[input.stat] ?? "Strength"),
        );
      } catch {
        throw new DataFailure(409);
      }
      const reply = {
        ...result,
        Inventory: bytes.toString("hex"),
        revision: lease.inventory_revision + (result.ok ? 1 : 0),
        levelRules: {
          startingLevelUpPoints: this.settings.startingLevelUpPoints,
          pointsPerLevel: this.settings.pointsPerLevel[hero.Class >> 4],
        },
      };
      if (result.ok)
        await trx("Character")
          .where({ AccountID: input.account, Name: input.name })
          .update(
            Object.fromEntries(
              statStateFields.filter((f) => !["Money", "Life", "Mana"].includes(f)).map((f) => [f, result[f]]),
            ),
          );
      await trx
        .withSchema("mu_runtime")
        .table("session_leases")
        .where("account_id", input.account)
        .update({
          inventory_revision: reply.revision,
          item_operation_id: input.request,
          item_operation_hash: digest,
          item_operation_result: JSON.stringify(reply),
        });
      return reply;
    });
  }
  async addStats(
    input: Lease & { name: string; epoch: string; request: string; revision: number; stat: number; amount: number },
  ) {
    if (
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(input?.request) ||
      !Number.isSafeInteger(input.revision) ||
      input.revision < 0 ||
      !Number.isInteger(input.stat) ||
      input.stat < 0 ||
      input.stat > 3 ||
      !Number.isInteger(input.amount) ||
      input.amount < 1 ||
      input.amount > 2147483647
    )
      throw new DataFailure(400);
    const digest = createHash("sha256")
      .update(JSON.stringify(["add-stats", input.name, input.epoch, input.revision, input.stat, input.amount]))
      .digest();
    return this.db.transaction(async (trx) => {
      const lease = await this.lease(trx, input);
      if (lease.character_name !== input.name || lease.character_epoch !== input.epoch) throw new DataFailure(403);
      const hero = await trx("Character").where({ AccountID: input.account, Name: input.name }).forUpdate().first();
      if (!hero || hero.DbVersion !== 1) throw new DataFailure(409);
      const bytes = hero.Inventory ?? Buffer.alloc(760, 255);
      if (lease.item_operation_id === input.request) {
        const cached = lease.item_operation_result;
        if (
          !Buffer.isBuffer(lease.item_operation_hash) ||
          !lease.item_operation_hash.equals(digest) ||
          cached?.Inventory !== bytes.toString("hex") ||
          statStateFields.some((field) => cached[field] !== hero[field])
        )
          throw new DataFailure(409);
        return cached;
      }
      if (lease.inventory_revision !== input.revision || lease.inventory_revision >= 2147483647)
        throw new DataFailure(409);
      const now = Number((await trx.raw("SELECT extract(epoch from clock_timestamp()) AS now")).rows[0].now);
      let result;
      try {
        result = addStats(hero, input.stat, input.amount, this.addCommand, now);
      } catch {
        throw new DataFailure(409);
      }
      const reply = {
        ...result,
        Inventory: bytes.toString("hex"),
        revision: lease.inventory_revision + (result.ok ? 1 : 0),
      };
      if (result.ok)
        await trx("Character")
          .where({ AccountID: input.account, Name: input.name })
          .update(Object.fromEntries(statStateFields.map((field) => [field, result[field]])));
      await trx
        .withSchema("mu_runtime")
        .table("session_leases")
        .where("account_id", input.account)
        .update({
          inventory_revision: reply.revision,
          item_operation_id: input.request,
          item_operation_hash: digest,
          item_operation_result: JSON.stringify(reply),
        });
      return reply;
    });
  }
  /** GameServer must require a closed NPC interface. Policy and all balances,
   * grids, snapshots, epochs and replay fences are checked here independently. */
  async vaultSelect(input: Lease & { name: string; epoch: string; request: string; revision: number; bank: number }) {
    if (
      !this.catalog ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(input?.request) ||
      !Number.isSafeInteger(input.revision) ||
      input.revision < 0 ||
      !Number.isInteger(input.bank) ||
      input.bank < 1 ||
      input.bank > 10
    )
      throw new DataFailure(400);
    const digest = createHash("sha256")
      .update(JSON.stringify(["vault-select", input.name, input.epoch, input.revision, input.bank]))
      .digest();
    return this.db.transaction(async (trx) => {
      const lease = await this.lease(trx, input);
      if (lease.character_name !== input.name || lease.character_epoch !== input.epoch) throw new DataFailure(403);
      const hero = await trx("Character").where({ AccountID: input.account, Name: input.name }).forUpdate().first();
      if (!hero || hero.DbVersion !== 1 || !Number.isInteger(hero.Money) || hero.Money < 0 || hero.Money > 2000000000)
        throw new DataFailure(409);
      let credits = 0;
      if (this.vaultCommand.requiredCredits > 0) {
        const rows = await trx("MEMB_CREDITS")
          .whereRaw('lower("memb___id" COLLATE "C") = ?', [input.account.toLowerCase()])
          .forUpdate()
          .select("credits");
        if (rows.length > 1 || rows.some((row) => !Number.isInteger(row.credits) || row.credits < 0))
          throw new DataFailure(409);
        credits = rows[0]?.credits ?? 0;
      }
      const existing = await trx("warehouse")
          .whereRaw('lower("AccountID" COLLATE "C") = ?', [input.account.toLowerCase()])
          .forUpdate()
          .first(),
        empty = { AccountID: input.account, MultiVault: 1, Items: null, Money: 0, DbVersion: 1, pw: 0 },
        bytes = hero.Inventory ?? Buffer.alloc(760, 255),
        { row, state } = existing
          ? await this.warehouse(trx, input.account)
          : { row: empty as Record<string, any>, state: vaultState(empty) };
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
      if (lease.inventory_revision !== input.revision || lease.inventory_revision >= 2147483647)
        throw new DataFailure(409);
      const policy = this.vaultCommand;
      let reason = !policy.enabled
        ? "disabled"
        : input.bank > policy.maxBank
          ? "bank_limit"
          : !Number.isInteger(hero.cLevel) || hero.cLevel < policy.minLevel
            ? "level"
            : policy.onlyGm && (!Number.isInteger(hero.CtlCode) || (hero.CtlCode & 8) === 0)
              ? "gm"
              : policy.onlyVip &&
                  (hero.IsVip !== 1 ||
                    !Number.isInteger(hero.VipExpirationTime) ||
                    hero.VipExpirationTime <=
                      Number((await trx.raw("SELECT extract(epoch from clock_timestamp()) AS now")).rows[0].now))
                ? "vip"
                : !Number.isInteger(hero.Resets) || hero.Resets < policy.minResets
                  ? "resets"
                  : credits < policy.requiredCredits
                    ? "credits"
                    : row.MultiVault === input.bank
                      ? "already_selected"
                      : hero.Money < policy.price
                        ? "money"
                        : "selected";
      const ok = reason === "selected" || reason === "already_selected",
        changed = reason === "selected";
      let nextState = state;
      if (changed) {
        if (!existing) await this.warehouse(trx, input.account);
        const targetColumn = `Items${String(input.bank).padStart(2, "0")}`,
          target =
            row[targetColumn] == null || row[targetColumn].length === 0 ? Buffer.alloc(1200, 255) : row[targetColumn];
        try {
          for (const data of [Buffer.from(state.Items, "hex"), target])
            if (storedWarehouse(data, this.catalog!).some((item) => item.definition === 389))
              throw Error("unresolved_client_footprint");
        } catch {
          throw new DataFailure(409);
        }
        await trx("Character")
          .where({ AccountID: input.account, Name: input.name })
          .update({ Money: hero.Money - policy.price });
        await trx("warehouse")
          .where("AccountID", row.AccountID)
          .update({
            [`Items${String(row.MultiVault).padStart(2, "0")}`]: Buffer.from(state.Items, "hex"),
            Items: target,
            MultiVault: input.bank,
          });
        nextState = (await this.warehouse(trx, input.account)).state;
      }
      const reply = {
        ok,
        reason,
        /** The policy value a refusal names (level, zen, resets, credits), for the DarksTeam message text. */
        limit:
          reason === "level"
            ? policy.minLevel
            : reason === "money"
              ? policy.price
              : reason === "resets"
                ? policy.minResets
                : reason === "credits"
                  ? policy.requiredCredits
                  : null,
        Inventory: bytes.toString("hex"),
        Money: hero.Money - (changed ? policy.price : 0),
        bank: changed ? input.bank : row.MultiVault,
        vaultHash: nextState.vaultHash,
        revision: lease.inventory_revision + (changed ? 1 : 0),
      };
      await trx
        .withSchema("mu_runtime")
        .table("session_leases")
        .where("account_id", input.account)
        .update({
          inventory_revision: reply.revision,
          item_operation_id: input.request,
          item_operation_hash: digest,
          item_operation_result: JSON.stringify(reply),
          ...(ok ? { vault_authorization: null } : {}),
        });
      return reply;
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
          state.Protected,
        ),
      false,
      input.sourceLocation === 2 && input.destinationLocation === 0,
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
        ...transferVaultMoney(
          hero.Money,
          state.WarehouseMoney,
          hero.cLevel,
          input.mode,
          input.amount,
          state.Protected,
          this.vaultCommand.maxZen,
        ),
        Inventory: hero.Inventory.toString("hex"),
        Items: state.Items,
      }),
      true,
      input.mode === 1,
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
    withdrawal: boolean,
  ) {
    return this.db.transaction(async (trx) => {
      const lease = await this.lease(trx, input);
      if (lease.character_name !== input.name || lease.character_epoch !== input.epoch) throw new DataFailure(403);
      const hero = await trx("Character").where({ AccountID: input.account, Name: input.name }).forUpdate().first();
      if (!hero || hero.DbVersion !== 1) throw new DataFailure(409);
      const bytes = hero.Inventory ?? Buffer.alloc(760, 255),
        { row, state } = await this.warehouse(trx, input.account);
      const authorized = this.vaultAuthorized(input, row.pw, row.bankEpoch, lease.vault_authorization);
      if (lease.item_operation_id === input.request) {
        const cached = lease.item_operation_result;
        if (
          !Buffer.isBuffer(lease.item_operation_hash) ||
          !lease.item_operation_hash.equals(digest) ||
          cached?.Inventory !== bytes.toString("hex") ||
          cached.Money !== hero.Money ||
          cached.vaultHash !== state.vaultHash ||
          cached.Authorized !== authorized ||
          cached.Protected !== state.Protected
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
      const result =
        withdrawal && !authorized
          ? {
              ok: false,
              reason: "vault_locked",
              Inventory: bytes.toString("hex"),
              Items: state.Items,
              Money: hero.Money,
              WarehouseMoney: state.WarehouseMoney,
              fee: 0,
            }
          : mutate({ ...hero, Inventory: bytes }, state);
      const revision = lease.inventory_revision + (result.ok ? 1 : 0);
      const nextState = vaultState({ ...row, Items: Buffer.from(result.Items, "hex"), Money: result.WarehouseMoney });
      const reply = {
        ...result,
        Protected: state.Protected,
        Authorized: authorized,
        vaultHash: nextState.vaultHash,
        revision,
      };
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
  private vaultProof(input: Lease, pin: number, bankEpoch: string) {
    return createHmac("sha256", input.token)
      .update(JSON.stringify(["vault-pin-v2", input.account, pin, bankEpoch]))
      .digest();
  }
  private vaultAuthorized(input: Lease, pin: number | null, bankEpoch: string, proof: unknown) {
    return (
      !pin ||
      (Buffer.isBuffer(proof) && proof.length === 32 && timingSafeEqual(proof, this.vaultProof(input, pin, bankEpoch)))
    );
  }
  async vaultClose(input: Lease & { name: string; epoch: string }) {
    return this.db.transaction(async (trx) => {
      const lease = await this.lease(trx, input);
      if (lease.character_name !== input.name || lease.character_epoch !== input.epoch) throw new DataFailure(403);
      await trx
        .withSchema("mu_runtime")
        .table("session_leases")
        .where("account_id", input.account)
        .update({ vault_authorization: null });
      return { ok: true };
    });
  }
  async vaultPassword(input: VaultOperation & { mode: number; pin: number; personal: string }) {
    this.validateVaultRequest(input);
    if (
      ![0, 1, 2].includes(input.mode) ||
      !Number.isInteger(input.pin) ||
      input.pin < 0 ||
      input.pin > 9999 ||
      !/^[a-f0-9]{20}$/.test(input.personal)
    )
      throw new DataFailure(400);
    // PIN/personal code never enter a plain replay hash or a persisted response.
    const digest = createHmac("sha256", input.token)
      .update(
        JSON.stringify([
          input.name,
          input.epoch,
          input.revision,
          input.vaultHash,
          input.mode,
          input.pin,
          input.personal,
        ]),
      )
      .digest();
    return this.db.transaction(async (trx) => {
      const lease = await this.lease(trx, input);
      if (lease.character_name !== input.name || lease.character_epoch !== input.epoch) throw new DataFailure(403);
      const hero = await trx("Character")
        .where({ AccountID: input.account, Name: input.name })
        .forUpdate()
        .first("DbVersion");
      if (!hero || hero.DbVersion !== 1) throw new DataFailure(409);
      const { row, state } = await this.warehouse(trx, input.account);
      const authorized = this.vaultAuthorized(input, row.pw, row.bankEpoch, lease.vault_authorization);
      await trx
        .withSchema("mu_runtime")
        .table("vault_security")
        .insert({ account_id: input.account })
        .onConflict("account_id")
        .ignore();
      const security = await trx
        .withSchema("mu_runtime")
        .table("vault_security")
        .where("account_id", input.account)
        .forUpdate()
        .first();
      if (security.last_request === input.request) {
        const cached = security.last_result;
        if (
          !Buffer.isBuffer(security.last_hash) ||
          !security.last_hash.equals(digest) ||
          cached?.vaultHash !== state.vaultHash ||
          cached.Authorized !== authorized ||
          cached.revision !== lease.inventory_revision
        )
          throw new DataFailure(409);
        return { ...state, ...cached };
      }
      if (
        input.revision !== lease.inventory_revision ||
        lease.inventory_revision >= 2147483647 ||
        input.vaultHash !== state.vaultHash
      )
        throw new DataFailure(409);
      const now = (await trx.raw("SELECT clock_timestamp() AS now")).rows[0].now as Date;
      let failures = security.failures,
        blocked = security.blocked_until as Date | null;
      if (blocked && blocked.getTime() <= now.getTime()) {
        failures = 0;
        blocked = null;
      }
      let result = input.mode === 0 ? 10 : 13,
        disconnect = false,
        changed = false,
        nextPin = row.pw ?? 0,
        nextAuthorized = authorized,
        failed = false;
      if (!blocked) {
        if (input.mode === 0) {
          if (authorized) result = state.Protected ? 12 : 0;
          else if (input.pin === nextPin) {
            result = 12;
            nextAuthorized = true;
            changed = true;
            failures = 0;
          } else failed = true;
        } else if (input.mode === 1 && state.Protected && !authorized) result = 11;
        else {
          const account = await trx("MEMB_INFO").where("memb___id", input.account).first("sno__numb"),
            identity = account.sno__numb;
          const matches =
            typeof identity === "string" &&
            /^[\x21-\x7e]{13}$/.test(identity) &&
            timingSafeEqual(
              Buffer.from(identity.slice(1, 10), "ascii"),
              Buffer.from(input.personal, "hex").subarray(0, 9),
            );
          if (!matches) failed = true;
          else {
            nextPin = input.mode === 1 ? input.pin : 0;
            result = input.mode === 1 ? 12 : 0;
            nextAuthorized = true;
            changed = nextPin !== (row.pw ?? 0) || !authorized;
          }
        }
        if (failed) {
          changed = true; // Fence delayed retries after a newer counted attempt.
          failures++;
          if (failures >= 5) {
            failures = 0;
            blocked = new Date(now.getTime() + 300000);
            disconnect = true;
            nextAuthorized = !nextPin;
          }
        }
      }
      if (nextPin !== (row.pw ?? 0)) await trx("warehouse").where("AccountID", row.AccountID).update({ pw: nextPin });
      if (changed)
        await trx
          .withSchema("mu_runtime")
          .table("session_leases")
          .where("account_id", input.account)
          .update({
            ...(failed
              ? disconnect
                ? { vault_authorization: null }
                : {}
              : {
                  vault_authorization:
                    nextPin && nextAuthorized ? this.vaultProof(input, nextPin, row.bankEpoch) : null,
                }),
            inventory_revision: lease.inventory_revision + 1,
          });
      const nextState = vaultState({ ...row, pw: nextPin }),
        reply = {
          result,
          disconnect,
          changed,
          Authorized: nextAuthorized,
          Protected: nextState.Protected,
          vaultHash: nextState.vaultHash,
          revision: lease.inventory_revision + (changed ? 1 : 0),
        };
      await trx
        .withSchema("mu_runtime")
        .table("vault_security")
        .where("account_id", input.account)
        .update({
          failures,
          blocked_until: blocked,
          last_request: input.request,
          last_hash: digest,
          last_result: JSON.stringify(reply),
        });
      return { ...nextState, ...reply };
    });
  }
  async stock(input: Lease & { name: string; epoch: string; shop: number }) {
    if (!this.catalog || ![0, 2, 5, 9].includes(input.shop)) throw new DataFailure(400);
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
      ![0, 2, 5, 9].includes(input.shop)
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
  async repair(
    input: Lease & {
      name: string;
      epoch: string;
      request: string;
      revision: number;
      mode: number;
      slot: number;
    },
  ) {
    if (
      !this.catalog ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(input.request) ||
      !Number.isSafeInteger(input.revision) ||
      input.revision < 0 ||
      ![0, 1].includes(input.mode) ||
      !Number.isInteger(input.slot) ||
      (input.slot !== 255 && (input.slot < 0 || input.slot >= 76))
    )
      throw new DataFailure(400);
    const digest = createHash("sha256")
      .update(JSON.stringify(["repair", input.name, input.epoch, input.revision, input.mode, input.slot]))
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
      const result = repairInventory(bytes, hero.Money, this.catalog!, hero.cLevel, input.slot, input.mode),
        revision = lease.inventory_revision + (result.ok ? 1 : 0),
        reply = { ...result, revision };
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
  async spellCost(
    input: Lease & {
      name: string;
      epoch: string;
      request: string;
      revision: number;
      skill: number;
      skillHash: string;
      inventoryHash: string;
      ability: number;
      wear: 0 | 1 | null;
      /** Elf Heal: Life gained by the caster, committed with the MP/AG cost. */
      heal?: number;
      life?: number;
    },
  ) {
    if (
      !input ||
      !this.catalog ||
      ![
        1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 18, 19, 20, 21, 22, 23, 24, 26, 27, 28, 41, 42, 43, 47,
        49, 51, 52, 55,
      ].includes(input.skill) ||
      (input.wear !== null && input.wear !== 0 && input.wear !== 1) ||
      (input.wear === 1 && (input.skill < 19 || input.skill > 23) && input.skill !== 49) ||
      (input.heal !== undefined && input.skill !== 26) ||
      (input.heal !== undefined &&
        (!Number.isInteger(input.heal) ||
          input.heal < 1 ||
          input.heal > 65535 ||
          !Number.isFinite(input.life) ||
          input.life! <= 0 ||
          input.life! > 2147483647)) ||
      !Number.isSafeInteger(input.revision) ||
      input.revision < 0 ||
      !Number.isInteger(input.ability) ||
      input.ability < 0 ||
      input.ability > 65535 ||
      !/^[a-f0-9]{64}$/.test(input.inventoryHash) ||
      !/^[a-f0-9]{64}$/.test(input.skillHash) ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(input.request)
    )
      throw new DataFailure(400);
    const skill = this.skillDefinitions.get(input.skill);
    if (!skill || skillFingerprint(skill) !== input.skillHash) throw new DataFailure(409);
    const digest = createHash("sha256")
      .update(
        JSON.stringify([
          "spell-cost",
          input.name,
          input.epoch,
          input.revision,
          input.skill,
          input.skillHash,
          input.inventoryHash,
          input.ability,
          input.wear,
          input.heal ?? null,
          input.life ?? null,
        ]),
      )
      .digest();
    return this.db.transaction(async (trx) => {
      const lease = await this.lease(trx, input);
      if (lease.character_name !== input.name || lease.character_epoch !== input.epoch) throw new DataFailure(403);
      const hero = await trx("Character").where({ AccountID: input.account, Name: input.name }).forUpdate().first();
      if (!hero || hero.DbVersion !== 1 || !Buffer.isBuffer(hero.Inventory) || hero.Inventory.length !== 760)
        throw new DataFailure(409);
      if (lease.item_operation_id === input.request) {
        const cached = lease.item_operation_result;
        if (
          !Buffer.isBuffer(lease.item_operation_hash) ||
          !lease.item_operation_hash.equals(digest) ||
          cached?.Inventory !== hero.Inventory.toString("hex") ||
          cached.Mana !== hero.Mana ||
          (input.heal !== undefined && cached.Life !== hero.Life)
        )
          throw new DataFailure(409);
        return cached;
      }
      if (lease.inventory_revision !== input.revision || lease.inventory_revision >= 2147483647)
        throw new DataFailure(409);
      if (input.heal !== undefined && (hero.Life !== input.life || !(hero.Life > 0))) throw new DataFailure(409);
      let vitals;
      try {
        vitals = spellVitals(
          {
            ...hero,
            MagicList: withWeaponSkills(
              hero.Inventory,
              hero.MagicList,
              this.catalog!.definitions,
              this.skillDefinitions,
              hero.Class,
            ),
          },
          input.ability,
          skill,
        );
      } catch {
        throw new DataFailure(409);
      }
      const right = hero.Inventory[0] | ((hero.Inventory[7] & 128) << 1),
        delta = consumeCombatCost(hero.Inventory, hero.Class, this.catalog!, {
          ammo: false,
          wear: input.wear,
          inventoryHash: input.inventoryHash,
          cast: true,
        });
      // Magic casts wear only a staff; the source sword skills wear their ordinary weapon like a normal hit.
      if (input.wear === 0 && input.skill < 19 && (right < 160 || right >= 192)) throw new DataFailure(400);
      const ok = vitals.ok && delta.ok,
        reply = {
          ok,
          reason: !vitals.ok ? vitals.reason : delta.reason,
          Inventory: ok ? delta.Inventory : hero.Inventory.toString("hex"),
          Mana: ok ? vitals.Mana : hero.Mana,
          Ability: ok ? vitals.Ability : input.ability,
          ...(input.heal !== undefined
            ? { Life: ok ? Math.min(withWingBonus(hero).MaxLife, Math.fround(hero.Life + input.heal)) : hero.Life }
            : {}),
          changes: ok ? delta.changes : [],
          revision: lease.inventory_revision + (ok ? 1 : 0),
        };
      if (ok) {
        const update: Record<string, unknown> = { Mana: reply.Mana };
        if (input.heal !== undefined) update.Life = (reply as { Life: number }).Life;
        if (input.wear !== null) update.Inventory = Buffer.from(reply.Inventory, "hex");
        await trx("Character").where({ AccountID: input.account, Name: input.name }).update(update);
      }
      await trx
        .withSchema("mu_runtime")
        .table("session_leases")
        .where("account_id", input.account)
        .update({
          inventory_revision: reply.revision,
          item_operation_id: input.request,
          item_operation_hash: digest,
          item_operation_result: JSON.stringify(reply),
        });
      return reply;
    });
  }
  async combatCost(input: Lease & CombatCost & { name: string; epoch: string; request: string; revision: number }) {
    if (
      !this.catalog ||
      typeof input.ammo !== "boolean" ||
      (input.wear !== null && input.wear !== 0 && input.wear !== 1) ||
      (!input.ammo && input.wear === null) ||
      !Number.isSafeInteger(input.revision) ||
      input.revision < 0 ||
      typeof input.inventoryHash !== "string" ||
      !/^[a-f0-9]{64}$/.test(input.inventoryHash) ||
      typeof input.request !== "string" ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(input.request)
    )
      throw new DataFailure(400);
    const digest = createHash("sha256")
      .update(
        JSON.stringify([
          "combat-cost",
          input.name,
          input.epoch,
          input.revision,
          input.inventoryHash,
          input.ammo,
          input.wear,
        ]),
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
      const result = consumeCombatCost(bytes, hero.Class, this.catalog!, input),
        revision = lease.inventory_revision + (result.ok ? 1 : 0),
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
  async respawn(input: Lease & RespawnRequest & { name: string; epoch: string; request: string; revision: number }) {
    if (
      !this.catalog ||
      !Number.isSafeInteger(input.revision) ||
      input.revision < 0 ||
      !Number.isSafeInteger(input.positionRevision) ||
      input.positionRevision < 1 ||
      input.positionRevision > 2147483647 ||
      ![input.sourceMap, input.map, input.x, input.y].every((n) => Number.isInteger(n) && n >= 0 && n <= 255) ||
      !Number.isInteger(input.direction) ||
      input.direction < 0 ||
      input.direction > 7 ||
      typeof input.inventoryHash !== "string" ||
      !/^[a-f0-9]{64}$/.test(input.inventoryHash) ||
      typeof input.request !== "string" ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(input.request)
    )
      throw new DataFailure(400);
    const digest = createHash("sha256")
      .update(
        JSON.stringify([
          "respawn",
          input.name,
          input.epoch,
          input.revision,
          input.positionRevision,
          input.sourceMap,
          input.map,
          input.x,
          input.y,
          input.direction,
          input.inventoryHash,
        ]),
      )
      .digest();
    return this.db.transaction(async (trx) => {
      const lease = await this.lease(trx, input);
      if (lease.character_name !== input.name || lease.character_epoch !== input.epoch) throw new DataFailure(403);
      const hero = await trx("Character").where({ AccountID: input.account, Name: input.name }).forUpdate().first();
      if (!hero || hero.DbVersion !== 1 || !Buffer.isBuffer(hero.Inventory) || hero.Inventory.length !== 760)
        throw new DataFailure(409);
      const state = respawnState(hero),
        inventory = hero.Inventory.toString("hex");
      if (lease.item_operation_id === input.request) {
        const cached = lease.item_operation_result;
        if (
          !Buffer.isBuffer(lease.item_operation_hash) ||
          !lease.item_operation_hash.equals(digest) ||
          cached?.Inventory !== inventory ||
          respawnFields.some((f) => cached?.[f] !== state[f]) ||
          cached?.positionRevision !== lease.position_revision
        )
          throw new DataFailure(409);
        return cached;
      }
      if (
        lease.inventory_revision !== input.revision ||
        lease.inventory_revision >= 2147483647 ||
        lease.position_revision >= input.positionRevision
      )
        throw new DataFailure(409);
      const valid =
        hero.Life === 0 &&
        [0, 1, 16, 17, 32, 33, 48].includes(hero.Class) &&
        hero.MapNumber === input.sourceMap &&
        respawnMap(input.sourceMap) === input.map &&
        createHash("sha256").update(hero.Inventory).digest("hex") === input.inventoryHash &&
        Number.isFinite(hero.MaxLife) &&
        hero.MaxLife >= 1 &&
        hero.MaxLife <= 2147483647 &&
        Number.isFinite(hero.MaxMana) &&
        hero.MaxMana >= 0 &&
        hero.MaxMana <= 2147483647;
      const values = valid
        ? {
            Life: Math.fround(withWingBonus(hero).MaxLife),
            Mana: Math.fround(withWingBonus(hero).MaxMana),
            MapNumber: input.map,
            MapPosX: input.x,
            MapPosY: input.y,
            MapDir: input.direction,
          }
        : {};
      if (valid && (values.Life! > 2147483647 || values.Mana! > 2147483647)) throw new DataFailure(409);
      const reply = {
        ok: valid,
        reason: valid ? null : "respawn_state",
        ...state,
        ...values,
        Inventory: inventory,
        revision: lease.inventory_revision + (valid ? 1 : 0),
        positionRevision: valid ? input.positionRevision : lease.position_revision,
        levelRules: {
          startingLevelUpPoints: this.settings.startingLevelUpPoints,
          pointsPerLevel: this.settings.pointsPerLevel[hero.Class >> 4],
        },
      };
      if (valid) await trx("Character").where({ AccountID: input.account, Name: input.name }).update(values);
      await trx
        .withSchema("mu_runtime")
        .table("session_leases")
        .where("account_id", input.account)
        .update({
          inventory_revision: reply.revision,
          position_revision: reply.positionRevision,
          item_operation_id: input.request,
          item_operation_hash: digest,
          item_operation_result: JSON.stringify(reply),
          ...(valid ? { vault_authorization: null } : {}),
        });
      return reply;
    });
  }
  prepareDeath(
    input: Lease &
      ReceivedDamage & { name: string; epoch: string; request: string; revision: number; death: DeathContext },
  ) {
    return this.receivedDamage(input, true);
  }
  async receivedDamage(
    input: Lease &
      ReceivedDamage & {
        name: string;
        epoch: string;
        request: string;
        revision: number;
        death?: DeathContext;
        /** Mana left after a Mana Shield absorption, committed with the Life loss. */
        mana?: number;
      },
    preview = false,
  ) {
    if (
      !this.catalog ||
      !Number.isInteger(input.damage) ||
      input.damage < 1 ||
      input.damage > 2147483647 ||
      !Number.isFinite(input.life) ||
      input.life <= 0 ||
      input.life > 2147483647 ||
      (input.wear !== null && (!Number.isInteger(input.wear) || input.wear < 0 || input.wear > 6)) ||
      (input.mana !== undefined && (!Number.isFinite(input.mana) || input.mana < 0 || input.mana > 2147483647)) ||
      !Number.isSafeInteger(input.revision) ||
      input.revision < 0 ||
      typeof input.inventoryHash !== "string" ||
      !/^[a-f0-9]{64}$/.test(input.inventoryHash) ||
      typeof input.request !== "string" ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(input.request)
    )
      throw new DataFailure(400);
    const fatal = Math.max(0, Math.fround(Math.fround(input.life) - Math.fround(input.damage))) === 0,
      d = input.death;
    if (
      (fatal && !d) ||
      (!fatal && (d || preview)) ||
      (d &&
        (!Number.isInteger(d.map) ||
          respawnMap(d.map) === null ||
          ![d.x, d.y].every((n) => Number.isInteger(n) && n >= 0 && n <= 255) ||
          !Number.isInteger(d.worldRevision) ||
          d.worldRevision < 0 ||
          typeof d.allowed !== "boolean" ||
          (d.warehouseMoney !== null &&
            (!Number.isInteger(d.warehouseMoney) || d.warehouseMoney < 0 || d.warehouseMoney > 2000000000)) ||
          !Array.isArray(d.draws) ||
          d.draws.length > 89 ||
          d.draws.some((n) => !Number.isInteger(n) || n < 0 || n > 32767)))
    )
      throw new DataFailure(400);
    const digest = createHash("sha256")
      .update(
        JSON.stringify([
          "received-damage",
          input.name,
          input.epoch,
          input.revision,
          input.inventoryHash,
          input.life,
          input.damage,
          input.wear,
          d ?? null,
          input.mana ?? null,
        ]),
      )
      .digest();
    return this.db.transaction(async (trx) => {
      const lease = await this.lease(trx, input);
      if (lease.character_name !== input.name || lease.character_epoch !== input.epoch) throw new DataFailure(403);
      const hero = await trx("Character").where({ AccountID: input.account, Name: input.name }).forUpdate().first();
      if (!hero || hero.DbVersion !== 1 || !Number.isFinite(hero.Life) || hero.Life < 0 || hero.Life > 2147483647)
        throw new DataFailure(409);
      const bytes = hero.Inventory ?? Buffer.alloc(760, 255);
      if (!Buffer.isBuffer(bytes) || bytes.length !== 760) throw new DataFailure(409);
      const loaded =
        d?.warehouseMoney === null || !d
          ? null
          : await trx("warehouse")
              .whereRaw('lower("AccountID" COLLATE "C") = ?', [input.account.toLowerCase()])
              .forUpdate()
              .first();
      const loadedMoney = loaded ? (loaded.Money ?? 0) : null;
      if (
        d &&
        d.warehouseMoney !== null &&
        (!loaded || !Number.isInteger(loadedMoney) || loadedMoney! < 0 || loadedMoney! > 2000000000)
      )
        throw new DataFailure(409);
      const groundState = d ? await this.ground.deathState(trx, input.owner, d.map, bytes) : null;
      if (!preview && lease.item_operation_id === input.request) {
        const cached = lease.item_operation_result;
        if (
          !Buffer.isBuffer(lease.item_operation_hash) ||
          !lease.item_operation_hash.equals(digest) ||
          cached?.Inventory !== bytes.toString("hex") ||
          cached?.Life !== hero.Life ||
          (input.mana !== undefined && cached?.Mana !== input.mana) ||
          (d &&
            cached?.death &&
            (cached.death.Experience !== unsignedExperience(hero.Experience) ||
              cached.death.Money !== hero.Money ||
              cached.death.WarehouseMoney !== loadedMoney))
        )
          throw new DataFailure(409);
        return cached;
      }
      if (lease.inventory_revision !== input.revision || lease.inventory_revision >= 2147483647)
        throw new DataFailure(409);
      if (
        d &&
        (hero.MapNumber !== d.map ||
          groundState!.revision !== d.worldRevision ||
          (loaded && loadedMoney !== d.warehouseMoney))
      )
        throw new DataFailure(409);
      if (input.mana !== undefined && input.mana > withWingBonus(hero).MaxMana) throw new DataFailure(409);
      const result = receiveDamage(bytes, hero, this.catalog!, input),
        revision = lease.inventory_revision + (result.ok ? 1 : 0);
      if (preview) {
        if (!result.ok || result.Life !== 0 || !d) throw new DataFailure(409);
        return {
          ...result,
          ...(input.mana !== undefined ? { Mana: input.mana } : {}),
          ...(await this.ground.deathState(trx, input.owner, d.map, Buffer.from(result.Inventory, "hex"))),
          worldRevision: groundState!.revision,
          revision: lease.inventory_revision,
        };
      }
      let death: any = null;
      if (result.ok && fatal && d) {
        const state = await this.ground.deathState(trx, input.owner, d.map, Buffer.from(result.Inventory, "hex"));
        let draw = 0;
        const choice = ordinaryDeathItem(
          hero.PkLevel,
          true,
          (s) => state.occupied.includes(s),
          (s) => d.allowed && state.hasSpace && state.droppable.includes(s),
          () => {
            if (draw >= d.draws.length) throw new DataFailure(400);
            return d.draws[draw++]!;
          },
        );
        if (draw !== d.draws.length) throw new DataFailure(400);
        const penalty = ordinaryDeathPenalty(hero, loadedMoney ?? 0),
          dropped =
            choice.slot === null
              ? null
              : await this.ground.deathDrop(
                  trx,
                  { ...input, ...d },
                  Buffer.from(result.Inventory, "hex"),
                  choice.slot,
                  state.revision,
                );
        if (dropped) result.Inventory = dropped.Inventory;
        death = {
          Experience: penalty.Experience,
          Money: penalty.Money,
          WarehouseMoney: loaded ? penalty.WarehouseMoney : null,
          slot: choice.slot,
          attempts: choice.attempts,
          ground: dropped?.ground ?? null,
          worldRevision: state.revision + (dropped ? 1 : 0),
        };
        if (loaded && penalty.WarehouseMoney !== loadedMoney)
          await trx("warehouse").where("AccountID", loaded.AccountID).update({ Money: penalty.WarehouseMoney });
      }
      const reply = {
        ...result,
        revision,
        ...(input.mana !== undefined ? { Mana: input.mana } : {}),
        ...(d ? { death } : {}),
      };
      if (result.ok)
        await trx("Character")
          .where({ AccountID: input.account, Name: input.name })
          .update({
            Life: result.Life,
            ...(input.mana !== undefined ? { Mana: input.mana } : {}),
            ...(result.changes.length || death?.ground ? { Inventory: Buffer.from(result.Inventory, "hex") } : {}),
            ...(death ? { Experience: storedExperience(death.Experience), Money: death.Money } : {}),
          });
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
  async experience(
    input: Lease & {
      name: string;
      epoch: string;
      request: string;
      revision: number;
      experience: number;
      preserveMana?: boolean;
    },
  ) {
    if (
      !this.catalog ||
      typeof input.request !== "string" ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(input.request) ||
      !Number.isSafeInteger(input.revision) ||
      input.revision < 0 ||
      (input.preserveMana !== undefined && typeof input.preserveMana !== "boolean") ||
      !Number.isInteger(input.experience) ||
      input.experience < 0 ||
      input.experience > 2147483647
    )
      throw new DataFailure(400);
    const digest = createHash("sha256")
      .update(
        JSON.stringify([
          "experience",
          input.name,
          input.epoch,
          input.revision,
          input.experience,
          input.preserveMana === true,
        ]),
      )
      .digest();
    return this.db.transaction(async (trx) => {
      const lease = await this.lease(trx, input);
      if (lease.character_name !== input.name || lease.character_epoch !== input.epoch) throw new DataFailure(403);
      const hero = await trx("Character").where({ AccountID: input.account, Name: input.name }).forUpdate().first();
      if (!hero || hero.DbVersion !== 1) throw new DataFailure(409);
      try {
        hero.Experience = unsignedExperience(hero.Experience);
      } catch {
        throw new DataFailure(409);
      }
      const bytes = hero.Inventory ?? Buffer.alloc(760, 255);
      if (!Buffer.isBuffer(bytes) || bytes.length !== 760) throw new DataFailure(409);
      if (lease.item_operation_id === input.request) {
        const cached = lease.item_operation_result;
        if (
          !Buffer.isBuffer(lease.item_operation_hash) ||
          !lease.item_operation_hash.equals(digest) ||
          cached?.Inventory !== bytes.toString("hex") ||
          progressionFields.some((key) => cached[key] !== hero[key])
        )
          throw new DataFailure(409);
        return cached;
      }
      if (lease.inventory_revision !== input.revision || lease.inventory_revision >= 2147483647)
        throw new DataFailure(409);
      try {
        if (
          storedInventory(bytes, this.catalog!).some(
            (r) =>
              r.slot < 12 &&
              !plainWing(r) &&
              (r.slot > 6 ||
                r.metadata.group > 11 ||
                (r.slot >= 2 && r.metadata.group !== r.slot + 5) ||
                (r.slot < 2 && r.metadata.group > 6) ||
                r.bytes[1]! & 128 ||
                r.bytes[7]! & 63 ||
                ((r.bytes[1]! >> 3) & 15) > 11 ||
                (r.bytes[1]! & 3) + (r.bytes[7]! & 64 ? 4 : 0) > 4),
          )
        )
          throw Error("unsupported effects");
      } catch {
        throw new DataFailure(409);
      }
      let result;
      try {
        result = grantExperience(hero, input.experience, this.settings, input.preserveMana === true);
      } catch {
        throw new DataFailure(409);
      }
      const reply = {
        ...result,
        levelRules: {
          startingLevelUpPoints: this.settings.startingLevelUpPoints,
          pointsPerLevel: this.settings.pointsPerLevel[hero.Class >> 4],
        },
        Inventory: bytes.toString("hex"),
        revision: lease.inventory_revision + (result.ok ? 1 : 0),
      };
      if (result.ok)
        await trx("Character")
          .where({ AccountID: input.account, Name: input.name })
          .update({
            ...Object.fromEntries(progressionFields.map((key) => [key, result[key]])),
            Experience: storedExperience(result.Experience),
          });
      await trx
        .withSchema("mu_runtime")
        .table("session_leases")
        .where("account_id", input.account)
        .update({
          inventory_revision: reply.revision,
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
