# MU Linux server 97d+99i

A new TypeScript/Node.js MU server targeting Linux and PostgreSQL. The original
C++ source describes protocol/game rules; DarksTeam data describes the desired
97d+99i behavior. No Wine or Windows server executable is used.

Development plan: [ROADMAP.md](ROADMAP.md). Current implementation and checks:
[docs/STATUS.md](docs/STATUS.md). Project workflows: [.agents/skills](.agents/skills).

The database preserves the website's existing table/column names, including
case. Driver replacement alone is not yet a verified website migration: SQL
Server-specific queries, binary handling, collation and stored procedures need
compatibility checks. The website and client are not modified by this project.
