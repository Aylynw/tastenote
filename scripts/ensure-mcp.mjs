// Builds the MCP bundle when it is missing, so a fresh clone can run `tauri dev` and `cargo test`.
import { existsSync } from "node:fs";
import { execSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
if (!existsSync(join(root, "mcp", "dist", "tastenote-mcp.js"))) {
  console.log("mcp/dist/tastenote-mcp.js is missing: building it (npm run build:mcp)");
  execSync("npm run build:mcp", { cwd: root, stdio: "inherit" });
}
