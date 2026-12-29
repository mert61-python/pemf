// Author: mertaygn, cglrgrkn
// Web çıktısı HER ZAMAN boş bir derleme önbelleğiyle alınır (GK6 YENİ-A1). Metro'nun ortak önbelleği (<geçici klasör>/metro-cache) app.json'un
// değiştiğini görmez: sürüm yükseltildikten sonra da çıktıya eski sürümü gömüyordu. `--clear` kullanılmaz: o, aynı bilgisayardaki öteki
// derlemelerin de kullandığı ortak önbelleği siler. Bunun yerine derlemeye özel geçici klasör açılır, iş bitince silinir.
// Kullanım: `npm run export:web` (ek seçenekler `expo export`a geçer). Çıktıyı denetleyen kapı: tools/build/embedded_values_gate.py
const { spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const gecici = fs.mkdtempSync(path.join(os.tmpdir(), "pemf-web-"));
let kod;
try {
  const expo = path.join(path.dirname(require.resolve("expo/package.json")), "bin", "cli");
  const r = spawnSync(process.execPath, [expo, "export", "--platform", "web", ...process.argv.slice(2)], {
    stdio: "inherit",
    env: { ...process.env, TEMP: gecici, TMP: gecici, TMPDIR: gecici },
  });
  if (r.error) console.error(`export-web: expo başlatılamadı — ${r.error.message}`);
  kod = r.status ?? 1;
} finally {
  fs.rmSync(gecici, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
process.exit(kod);
