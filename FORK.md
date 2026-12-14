# About this fork

This is a fork of [fr0ster/mcp-calm-server](https://github.com/fr0ster/mcp-calm-server).
Its `main` carries fixes found while running the server against a live SAP
Cloud ALM tenant, which have been offered upstream in
[PR #41](https://github.com/fr0ster/mcp-calm-server/pull/41):

- **List tools return data on live tenants.** Several Cloud ALM endpoints answer
  with a bare JSON array and ignore OData query options; the upstream release
  reads only `.value`, so these return nothing: tasks, task comments,
  references, workstreams, deliverables, projects, programs, timeboxes and team
  members. This fork pages, filters, selects fields and counts them locally.
- `withCount` returns a count (live services send `@count`, not `@odata.count`).
- `calm_features_list` is scoped to the project (upstream returns every feature
  in the tenant), and external references filter on `parent_uuid`.
- `projectId` filters on test cases and documents are sent as unquoted
  `Edm.Guid` (upstream gets HTTP 400).
- The startup log and MCP server version report the real package version.
- README: `/api` base URL, the BTP service-instance parameters, the correct
  `mcp-auth` package, and Claude Code setup.

The `sso` branch adds per-user sign-in (SSO) through the `authorization_code`
flow: `CALM_SESSION_DIR` for the session file (needed by Claude Desktop), the
user flow reading that file even when `CALM_UAA_*` are still in `.env`, and
login hints with the right `mcp-auth` flags. Setup is in README.md, *SSO —
each user signs in as themselves*.

Once PR #41 is merged and released on npm, the official package has the same
fixes and this fork is no longer needed.

## Install from this fork

The npm package `@mcp-abap-adt/calm-server` does **not** contain these fixes.
Build and install from a clone instead:

```bash
git clone https://github.com/amandeepbal/mcp-calm-server.git
cd mcp-calm-server
npm ci && npm run build
npm install -g "$(npm pack --silent)"
calm-mcp version
```

Don't run `npm install -g @mcp-abap-adt/calm-server` afterwards: it replaces
this build with the npm release.

After installing, reconnect the server in your MCP client (in Claude Code:
`/mcp` → reconnect `calm`). The running server keeps the old code until it
restarts.

## Keep it in sync with upstream

```bash
git remote add upstream https://github.com/fr0ster/mcp-calm-server.git   # once
git fetch upstream
git merge upstream/main
npm ci && npm run build && npm test
git push origin main
npm install -g "$(npm pack --silent)"
```

This file exists only in the fork, which keeps `README.md` close to upstream so
merges stay simple. Configuration and setup are in [README.md](README.md).
