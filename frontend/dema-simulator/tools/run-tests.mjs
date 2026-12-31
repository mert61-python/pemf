// Birim testleri: `tests/*.test.ts` Vite ile derlenir ve node'un kendi koşucusuyla koşar; hocanın testleri (`upstream/tests/`) değişmeden
// koşar. Argüman verilirse yalnız adı geçen testler: `npm test -- live scene`.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { build } from "vite";

const root = path.resolve(import.meta.dirname, "..");
const wanted = process.argv.slice(2);
const list = (folder, ending) => readdirSync(path.join(root, folder))
  .filter((name) => name.endsWith(ending) && (!wanted.length || wanted.some((part) => name.includes(part)))).map((name) => path.join(root, folder, name));
const input = list("tests", ".test.ts");
const outDir = mkdtempSync(path.join(root, "node_modules", ".studio-tests-"));
let status = 1;
try {
  if (input.length) {
    await build({
      root, configFile: false, logLevel: "warn", define: { __UNIT_FIELDS__: "false" },
      build: { ssr: true, target: "node22", outDir, emptyOutDir: true, sourcemap: "inline", minify: false, rollupOptions: { input, output: { entryFileNames: "[name].mjs", chunkFileNames: "part-[hash].mjs" } } },
    });
  }
  // Testler Türkçe sayfayı ölçer; dil makineninkinden (GitHub: en-US) gelmesin.
  const turkish = 'data:text/javascript,Object.defineProperty(globalThis.navigator,"language",{value:"tr-TR",configurable:true})';
  const files = [...readdirSync(outDir).filter((name) => name.includes(".test.")).map((name) => path.join(outDir, name)), ...list("upstream/tests", ".test.mjs")];
  status = spawnSync(process.execPath, ["--import", turkish, "--enable-source-maps", "--test", "--test-timeout=60000", "--test-reporter=spec", ...files], { cwd: root, stdio: "inherit" }).status ?? 1;
} finally {
  rmSync(outDir, { recursive: true, force: true });
}
process.exit(status);
