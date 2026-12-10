import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

export default function setup() {
  const bundle = fileURLToPath(new URL("./dist/tastenote-mcp.js", import.meta.url));
  if (!existsSync(bundle)) throw new Error("mcp/dist/tastenote-mcp.js is missing: run `npm run build` in mcp/ first (`npm test` does it for you).");
}
