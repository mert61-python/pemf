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
