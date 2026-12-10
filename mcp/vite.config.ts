import { builtinModules } from "node:module";
import { defineConfig } from "vite";

// One self-contained node file: every dependency is inlined, only node builtins stay external.
export default defineConfig({
  build: {
    ssr: "src/index.ts",
    target: "node20",
    outDir: "dist",
    emptyOutDir: true,
    minify: false,
    rollupOptions: {
      external: [...builtinModules, ...builtinModules.map((m) => `node:${m}`)],
      output: { format: "es", entryFileNames: "tastenote-mcp.js", banner: "#!/usr/bin/env node", inlineDynamicImports: true },
    },
  },
  ssr: { noExternal: true, target: "node" },
});
