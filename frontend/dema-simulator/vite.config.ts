import path from "node:path";
import { defineConfig } from "vite";
import { studio } from "./tools/studio-plugin";

const root = import.meta.dirname;

/** Hocanın sayfasının yanına konan betikler: `app/<ad>.js` adları `index.html` yamasında ve içe aktarma yamalarında geçer. */
const entries = ["bridge", "panels", "field-source", "worker-prelude", "unit-fields-worker"];

export default defineConfig({
  base: "./",
  plugins: [studio(root)],
  build: {
    target: "es2022",
    modulePreload: false,
    rollupOptions: {
      input: Object.fromEntries(entries.map((name) => [name, path.join(root, "src", `${name}.ts`)])),
      preserveEntrySignatures: "exports-only",
      output: { entryFileNames: "app/[name].js", chunkFileNames: "app/[name]-[hash].js", assetFileNames: "app/[name][extname]" },
    },
  },
});
