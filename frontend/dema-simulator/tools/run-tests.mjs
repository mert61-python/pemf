// Birim testleri: `tests/*.test.ts` Vite ile derlenir ve node'un kendi koşucusuyla koşar; hocanın testleri (`upstream/tests/`) değişmeden
// koşar. Argüman verilirse yalnız adı geçen testler: `npm test -- live scene`.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { build } from "vite";

const root = path.resolve(import.meta.dirname, "..");
/** Tek test sürecinin bellek sınırı (olağanı 0,2 GB'ın altında). Yığın sınırı (`--max-old-space-size`) dizilerin belleğini saymaz, bu yüzden ayrı bir iş
 *  parçacığı sürecin tamamına bakar: tutmayan büyük bir karşılaştırma 18 GB'a çıkıp makineyi durma noktasına getirdi. */
const MEMORY_LIMIT_MB = 2048;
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
  const watch = `setInterval(() => { if (process.memoryUsage.rss() < ${MEMORY_LIMIT_MB} * 2 ** 20) return; require("node:fs").writeSync(2, "BELLEK SINIRI: test süreci ${MEMORY_LIMIT_MB} MB'ı aştı\\n"); process.kill(process.pid, "SIGKILL"); }, 100)`;
  const guard = `data:text/javascript,${encodeURIComponent(`import { isMainThread, Worker } from "node:worker_threads"; if (isMainThread) new Worker(${JSON.stringify(watch)}, { eval: true }).unref();`)}`;
  const files = [...readdirSync(outDir).filter((name) => name.includes(".test.")).map((name) => path.join(outDir, name)), ...list("upstream/tests", ".test.mjs")];
  status = spawnSync(process.execPath, ["--import", turkish, "--import", guard, "--enable-source-maps", "--test", "--test-concurrency=2", "--test-timeout=60000", "--test-reporter=spec", ...files], { cwd: root, stdio: "inherit" }).status ?? 1;
} finally {
  rmSync(outDir, { recursive: true, force: true });
}
process.exit(status);
