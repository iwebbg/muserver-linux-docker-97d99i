# PostgreSQL compatibility

`database/legacy-contract.json` records identifiers/types from the website's
reviewed DarksTeam fixture and its SHA-256. Regenerate with
`python3 tools/database/import-schema.py <fixture>` under the bounded runner.
`001-legacy.sql` is a new-database migration, not an upgrade or a data dump.
All 23 fixture tables retain exact names/case, including web-owned fixture tables.
Use `public` search_path; no `dbo` aliases are installed.

Translations: nvarchar/varchar -> varchar, varbinary/binary -> bytea with maximum/
exact byte checks, tinyint -> smallint with 0..255 checks, identities -> generated
by default identity, getdate -> localtimestamp. Set database/session timezone UTC.
Defaults and primary keys are carried over; missing legacy keys are not invented.
No accounts/passwords or backup contents are copied.

Remaining compatibility decisions:
- SQL Server collation/case-insensitive comparison differs from PostgreSQL default.
  Resolve account/name uniqueness and lookup before admitting logins.
- SQL Server smalldatetime rounds to minutes; the current timestamp(0) mapping
  preserves date/time storage but does not reproduce that rounding.
- UTF-16 nvarchar limits and PostgreSQL character lengths can differ for non-BMP
  text. Wire account/hero limits must be validated independently.
- Legacy password field/representation is retained for website compatibility.
- Stored procedures, triggers and runtime game defaults are separate work;
  generating table DDL does not implement their behavior.

Concrete website adaptation findings (read-only audit):
`SqlServer97d99iMarketItemEscrowRepository.php` and
`SqlServer97d99iCharacterInventoryEscrowRepository.php` write via
`CONVERT(varbinary(max), ?, 2)`. PostgreSQL needs binary binding or decode(hex).
Laravel query-builder identifier quoting/lockForUpdate is promising, but the
site has NOT been tested with pgsql. Retain all gameplay/business features.
