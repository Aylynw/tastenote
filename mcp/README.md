# tastenote-mcp

Read-only stdio MCP server for the References folder. Build it with `npm run build:mcp` (repo root).

On a fresh clone run `npm run build:mcp` before `cargo test` in `src-tauri`: the app bundles `mcp/dist/tastenote-mcp.js`, which is gitignored. `npm run tauri dev` builds it for you when it is missing.
