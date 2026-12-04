import { createDatabase, connectionFromEnvironment } from "./database/client.ts";
/** Explicit operator command. Never changes an existing account/password. */
export async function createDevelopmentAccount(
  db: ReturnType<typeof createDatabase>,
  account: string,
  password: string,
) {
  if (!/^[A-Za-z0-9_]{1,10}$/.test(account) || !/^[\x21-\x7e]{1,10}$/.test(password))
    throw Error("Account: 1..10 ASCII letters/digits/underscore; password: 1..10 printable ASCII");
  await db.transaction(async (trx) => {
    await trx("MEMB_INFO").insert({
      memb___id: account,
      memb__pwd: password,
      memb_name: "Dev",
      sno__numb: "0000000000000",
      bloc_code: "0",
      ctl1_code: "0",
    });
    await trx("AccountCharacter").insert({ Id: account });
  });
}
if (import.meta.main) {
  if (process.env.MU_ALLOW_DEV_ACCOUNT !== "1")
    throw Error("Set MU_ALLOW_DEV_ACCOUNT=1 explicitly for a development database");
  const db = createDatabase(connectionFromEnvironment());
  try {
    await createDevelopmentAccount(db, process.env.MU_DEV_ACCOUNT ?? "", process.env.MU_DEV_PASSWORD ?? "");
    console.log("Development account created; existing accounts are never replaced.");
  } catch {
    console.error("Account creation failed; check input, database and existing accounts.");
    process.exitCode = 1;
  } finally {
    await db.destroy();
  }
}
