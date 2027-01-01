// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 (telefonda bulundu) — kayıt başlığı "Hesa / p Olu / ştur" diye bölünüyor, hesap menüsünde e-posta adresi ortasından kesiliyordu.
 * Telefondaki yerleşim motoru (Yoga) satırdaki TEK büyüyen + küçülen öğenin tabanını 0 sayar: satır sarmaz, öğe ezilir. Tarayıcı ve jest bunu
 * göstermez → kural kaynaktan denetlenir: yeni `flexGrow` + `flexShrink` ya `fillWrapRow` olur ya da neden ezilmeyeceği aşağıya yazılır.
 */
import { readdirSync, readFileSync } from "fs";
import { join, relative } from "path";
import { fillWrapRow } from "@/theme/layout";

const SRC = join(__dirname, "..");

/** Sarmayan satır · satırda birden çok esnek öğe · komşusu da küçülür · satırda tek başına: dördünde de taban 0 sayılmaz ya da fark etmez. */
const SAFE: Record<string, "no wrap" | "all flexible" | "neighbour shrinks" | "alone"> = {
  "components/ai/ModuleWorkspace.tsx:description": "neighbour shrinks",
  "components/ai/ModuleWorkspace.tsx:actionCell": "all flexible",
  "components/ai/SoundWave.tsx:name": "no wrap",
  "components/domain/AiProPanel.tsx:metric": "all flexible",
  "components/domain/AiSpecApprovalModal.tsx:disclaimer": "neighbour shrinks",
  "components/domain/AnalysisHistoryRow.tsx:summary": "all flexible",
  "components/domain/CabinCalibrationCard.tsx:headText": "neighbour shrinks",
  "components/domain/PetOwnerTourCards.tsx:kart": "all flexible",
  "components/domain/aipro/ModelChoiceCards.tsx:card": "all flexible",
  "components/ui/ActionMenu.tsx:label": "no wrap",
  "components/ui/ActionMenu.tsx:texts": "no wrap",
  "components/ui/LaunchNotice.tsx:notice": "all flexible",
  "components/ui/Panel.tsx:title": "neighbour shrinks",
  "components/ui/SettingRow.tsx:words": "no wrap",
  "components/ui/ShellNavButton.tsx:bottomItem": "all flexible",
  "components/ui/StatStrip.tsx:cellWide": "all flexible",
  "screens/AiHubScreen.tsx:altlik": "alone",
  "screens/AiHubScreen.tsx:ikiliOge": "all flexible",
  "screens/AiHubScreen.tsx:gelismisMetin": "neighbour shrinks",
  "screens/AuthScreen.tsx:cell": "all flexible",
  "screens/ControlScreen.tsx:start": "alone",
  "screens/SettingsScreen.tsx:pairFooter": "alone",
};

const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? (e.name === "__tests__" ? [] : sources(join(dir, e.name))) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []);

/** Biçim adı → hem büyüyen hem küçülen ve sıfırdan büyük en az eni olmayan (`minWidth` sarmayı yine sağlar) biçimler. */
export const squeezable = (source: string): string[] =>
  [...source.matchAll(/(?:(\w+):\s*(?:[^\n{}]*\?\s*)?|[:?(={]\s*)\{([^{}]*)\}/g)]
    .filter(([, , body]) => /flexGrow:\s*[1-9]/.test(body) && /flexShrink:\s*[1-9]/.test(body) && !/minWidth:\s*(?!0\b)[\w.]/.test(body))
    .map(([, name]) => name ?? "?");

it("KRİTİK: satırı dolduran öğe telefonda ezilmez — flexGrow + flexShrink yalnız nedeni yazılı yerlerde", () => {
  const found = sources(SRC).flatMap((file) => squeezable(readFileSync(file, "utf8")).map((name) => `${relative(SRC, file).replace(/\\/g, "/")}:${name}`));
  expect([...new Set(found)].sort()).toEqual(Object.keys(SAFE).sort());
});

it("tarayıcı kör değil: tek satır, çok satır ve koşullu biçimi görür; en az eni olanı geçer", () => {
  expect(squeezable("a: { flexGrow: 1, flexShrink: 1 },")).toEqual(["a"]);
  expect(squeezable("b: {\n  flexShrink: 1,\n  flexGrow: 2,\n  minWidth: 0,\n},")).toEqual(["b"]);
  expect(squeezable("c: d.phone ? { flexGrow: 1, flexShrink: 1 } : {},")).toEqual(["c"]);
  expect(squeezable("style={{ flexGrow: 1, flexShrink: 1 }}")).toEqual(["?"]);
  expect(squeezable("d: { flexGrow: 1, flexShrink: 1, minWidth: 160 }, e: { ...fillWrapRow(200), gap: 2 },")).toEqual([]);
});

it("fillWrapRow: tabanı verilen kadar, küçülmez, satırdan geniş olamaz", () => {
  expect(fillWrapRow()).toEqual({ flexGrow: 1, flexBasis: "auto", maxWidth: "100%" });
  expect(fillWrapRow(220)).toEqual({ flexGrow: 1, flexBasis: 220, maxWidth: "100%" });
});

const STYLE = /(\w+):\s*(?:[^\n{}]*\?\s*)?(\{[^{}]*\}|fillWrapRow\([^()]*\))/g;
/** Aynı öğeye hem `flex: 1` hem içeriğinden gelen taban veren dizi: telefonda (Yoga, `processFlexBasis`) taban 0 kalır, tarayıcıda içerik kazanır. */
export const flexBeatsBasis = (source: string): string[] => {
  const styles = [...source.matchAll(STYLE)];
  const names = (rule: RegExp) => new Set(styles.filter(([, , body]) => rule.test(body)).map(([, name]) => name));
  const [flex, basis] = [names(/\bflex:\s*[1-9]/), names(/fillWrapRow\(|flexBasis:\s*"auto"/)];
  const mixes = (list: string) => {
    const used = [...list.matchAll(/\b(?:s|styles)\.(\w+)/g)].map(([, name]) => name);
    return used.some((n) => flex.has(n)) && used.some((n) => basis.has(n));
  };
  // `a ? x : y`: ikisi aynı anda verilmez → dizi iki kez okunur.
  return [...source.matchAll(/\[([^[\]]*)\]/g)].map(([, list]) => list)
    .filter((list) => [/\?([^:,]*):[^,]*/g, /\?[^:,]*:([^,]*)/g].some((branch) => mixes(list.replace(branch, "&& $1"))));
};

it("KRİTİK: `flex: 1` ile içeriğinden gelen taban aynı öğede birleşmez (hesaplar penceresinde e-posta yine bölünüyordu)", () => {
  expect(sources(SRC).flatMap((file) => flexBeatsBasis(readFileSync(file, "utf8")).map((list) => `${relative(SRC, file).replace(/\\/g, "/")}: ${list}`))).toEqual([]);
});

it("birleşme taraması kör değil: koşullu eklemeyi görür, ya biri ya öteki seçilince geçer", () => {
  const defs = "a: { flex: 1, gap: 2 },\n b: fillWrapRow(),\n c: { flexBasis: \"auto\" },\n d: { gap: 2 },";
  expect(flexBeatsBasis(`${defs} style={[s.a, wide && s.b]}`)).toHaveLength(1);
  expect(flexBeatsBasis(`${defs} style={[styles.a, styles.c]}`)).toHaveLength(1);
  expect(flexBeatsBasis(`${defs} style={[s.d, wide ? s.a : s.b]}`)).toEqual([]);
  expect(flexBeatsBasis(`${defs} style={[s.a, wide ? s.d : s.b]}`)).toHaveLength(1);
});
