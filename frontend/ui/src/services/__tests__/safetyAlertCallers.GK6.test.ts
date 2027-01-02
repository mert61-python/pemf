// Author: mertaygn, cglrgrkn
/**
 * GK6 (H4-D.4) — hangi uyarının sorunun ÖNÜNE çıkacağını çağıran açıkça söyler (`{ guvenlik: true }`), pencere metne bakmaz. Bobinin hâlâ
 * sürüyor olabileceğini (ya da eski değerle sürdüğünü) söyleyen her uyarı işaretli olmalı: yeni bir çağrı işareti unutursa KIRMIZI.
 */
import { readdirSync, readFileSync } from "fs";
import { join, relative } from "path";

const SRC = join(__dirname, "../..");
const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? (e.name === "__tests__" ? [] : files(join(dir, e.name))) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []);

/** `platformAlert(` çağrılarının parantez içi. */
function calls(src: string): string[] {
  const out: string[] = [];
  for (const m of src.matchAll(/(?<!function )\bplatformAlert\(/g)) {
    const from = m.index! + m[0].length;
    let depth = 1;
    let at = from;
    while (depth > 0) { depth += src[at] === "(" ? 1 : src[at] === ")" ? -1 : 0; at += 1; }
    const text = src.slice(from, at - 1);
    out.push(/^\s*baslik\b/.test(text) && FROM_ESTOP.test(src.slice(0, m.index)) ? `[estopWarning]${text}` : text);
  }
  return out;
}
const KEYS = /"(guvenlik\.acilDurdur\.(teyitsiz|kartRed)Baslik|kontrol\.ekran\.(durdurmaOnaylanamadi|guncellenemedi)|ai\.pro\.uyari\.durdurulamadi)"/;
/** 164-D (6): ACİL DURDUR uyarısının metnini tek yer (`estopWarning`) seçer; çağıran yalnız `baslik` taşır → o değişken de «sürüyor olabilir» demektir. */
const FROM_ESTOP = /const \{ baslik, govde \} = estopWarning\(result\);\s*$/;
const DRIVE_UNKNOWN = { test: (text: string) => KEYS.test(text) || text.startsWith("[estopWarning]") };
const all = files(SRC).flatMap((file) => calls(readFileSync(file, "utf8")).map((text) => ({ file: relative(SRC, file).replace(/\\/g, "/"), text })));
const marked = (text: string) => /\{ guvenlik: true \}\s*,?\s*$/.test(text);

it("bobinin sürüyor olabileceğini söyleyen HER uyarı güvenlik işaretli", () => {
  const unknown = all.filter((c) => DRIVE_UNKNOWN.test(c.text));
  expect(unknown.filter((c) => !marked(c.text)).map((c) => c.file)).toEqual([]);
  expect(unknown.map((c) => c.file).sort()).toEqual([
    "components/domain/AiProPanel.tsx",
    "components/ui/GlobalEmergencyStop.tsx", // kart reddi + teyitsiz: metni estopWarning seçer, çağrı tek
    "hooks/useSessionControl.ts",
    "hooks/useSessionControl.ts",
    "hooks/useSessionControl.ts",
    "hooks/useTeardownGuard.ts",
    "hooks/useUntouchedValues.ts",
    "screens/ControlScreen.tsx",
    "screens/ControlScreen.tsx",
    "services/apiClient.ts",
  ]);
});

it("164-D (6): estopWarning'in seçtiği HER başlık «sürüyor olabilir» anahtarıdır; onu çağıran her dosya uyarıyı gösterir", () => {
  const titles = [...readFileSync(join(SRC, "services/estopWarning.ts"), "utf8").matchAll(/baslik: (kritikMetin\([^)]*\))/g)].map((m) => m[1]);
  expect(titles).toHaveLength(2);
  expect(titles.filter((x) => !KEYS.test(x))).toEqual([]);
  const callers = files(SRC).filter((f) => /= estopWarning\(/.test(readFileSync(f, "utf8"))).map((f) => relative(SRC, f).replace(/\\/g, "/"));
  expect(callers.sort()).toEqual(["components/ui/GlobalEmergencyStop.tsx", "hooks/useSessionControl.ts", "hooks/useTeardownGuard.ts"]);
  expect(all.filter((c) => c.text.startsWith("[estopWarning]")).map((c) => c.file).sort()).toEqual(callers);
});

it("KARŞIT: sıradan uyarı işaret taşımaz (işaret yayılırsa öncelik anlamını yitirir)", () => {
  expect(all.filter((c) => marked(c.text) && !DRIVE_UNKNOWN.test(c.text))).toEqual([]);
  expect(all.length).toBeGreaterThan(30);
});
