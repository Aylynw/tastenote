// index.js is the path the existing local Claude Code config runs; tastenote-mcp.js is the name the app ships.
import { chmodSync, copyFileSync, readFileSync } from "node:fs";

const src = "dist/tastenote-mcp.js";
if (!readFileSync(src, "utf8").startsWith("#!/usr/bin/env node\n")) throw new Error("bundle is missing its shebang");
copyFileSync(src, "dist/index.js");
for (const f of [src, "dist/index.js"]) chmodSync(f, 0o755);
