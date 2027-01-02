// Author: mertaygn, cglrgrkn
/**
 * Raporlar'daki bobin tablosu (tasarım s. 60): bobin · durum · sıcaklık · alan. Ölçülmeyen "—"; doğrulanmamış sensörün alanı yazılmaz (TD2);
 * bağlı olmayan bobin ve bayat değer soluk; 45 °C üstü kırmızı.
 */
import { StyleSheet } from "react-native";
import { render, within } from "@testing-library/react-native";
import { CoilReadings } from "@/components/domain/CoilReadings";
import { colors } from "@/theme/tokens";

const bobin = (id: number, ek: object = {}): any => ({
  id, connected: true, running: false, magneticMt: 0, objectTemp: 0, ambientTemp: 0, currentA: 0, dutyCycle: 0, frequencyHz: 0, measuredFields: [], ...ek,
});
const ciz = (coils: any[], ek: object = {}) => render(<CoilReadings coils={coils} history={{}} narrow={false} showCurrent={false} stale={false} {...ek} />);
const renk = (n: { props: { style?: unknown } }) => StyleSheet.flatten(n.props.style as never as object as { color?: string }).color;

it("durum: çalışan frekansıyla, bekleyen 'hazır', kopuk 'bağlı değil'; takılı olmayan ESP yuvası çizilmez", () => {
  const u = ciz([bobin(1, { running: true, frequencyHz: 50 }), bobin(2), bobin(3, { connected: false }), bobin(4, { running: true }), bobin(8, { connected: false })]);
  expect(u.getByText("çalışıyor · 50 Hz")).toBeTruthy();
  expect(u.getByText("çalışıyor")).toBeTruthy();
  expect(u.getByText("hazır")).toBeTruthy();
  expect(u.getByText("bağlı değil")).toBeTruthy();
  expect(u.queryByTestId("report-coil-8")).toBeNull();
});

it("ölçülen değer birimiyle, ölçülmeyen '—'; geçmişin son noktası daha taze; doğrulanmamış sensörün alanı YAZILMAZ", () => {
  const olcer = { objectTemp: 30, magneticMt: 1.2, measuredFields: ["objectTemp", "magneticMt"] };
  const u = ciz([bobin(1, olcer), bobin(2), bobin(3, { ...olcer, alanDogrulanamadi: true })], { history: { 1: [{ objectTemp: 20 }, { objectTemp: 31.26, magneticMt: 1.5 }] } });
  const hucre = (id: number) => u.getByTestId(`report-coil-${id}`).findAll((n: any) => typeof n.type === "string" && !!n.props.accessibilityLabel).map((n: any) => n.props.accessibilityLabel);
  expect(hucre(1)).toEqual(["Sıcaklık: 31,3 °C", "Alan: 1,50 mT"]);
  expect(hucre(2)).toEqual(["Sıcaklık: —", "Alan: —"]);
  expect(hucre(3)).toEqual(["Sıcaklık: 30,0 °C", "Alan: —"]);
});

it("KRİTİK (2.4.5 göz R2-22): dar ekranda da sütunların adı yazar; durum adın altında olduğu için ayrı sütunu yok", () => {
  const head = (narrow: boolean) => within(ciz([bobin(1)], { narrow }).getByTestId("report-coils-head", { includeHiddenElements: true })).getAllByText(/./, { includeHiddenElements: true }).map((n) => n.props.children);
  expect(head(true)).toEqual(["Bobin", "Sıcaklık", "Alan"]);
  expect(head(false)).toEqual(["Bobin", "Durum", "Sıcaklık", "Alan"]);
});

it("KRİTİK (Y871): geniş düzende «Temperature» sütunu sözcüğün eninden dar olamaz; başlık ve satır aynı ende (sütun kaymaz)", () => {
  const widths = (narrow: boolean) => {
    const u = ciz([bobin(1, { objectTemp: 30, measuredFields: ["objectTemp"] })], { narrow });
    return [u.getByText("Sıcaklık", { includeHiddenElements: true }), u.getByText("30,0 °C")].map((n) => StyleSheet.flatten(n.props.style).minWidth as number);
  };
  const [head, row] = widths(false);
  expect(head).toBe(row);
  expect(head).toBeGreaterThanOrEqual(7.26 * 13); // Verdana Bold, 13 px
  expect(widths(true)).toEqual([80, 80]);
});

it("45 °C üstü kırmızı; kopuk bobinin ve bayat verinin yazısı soluk", () => {
  const sicak = { objectTemp: 50, measuredFields: ["objectTemp"] };
  expect(renk(ciz([bobin(1, sicak)]).getByText("50,0 °C"))).toBe(colors.dangerText);
  expect(renk(ciz([bobin(1, { objectTemp: 45, measuredFields: ["objectTemp"] })]).getByText("45,0 °C"))).toBe(colors.text);
  expect(renk(ciz([bobin(1, { connected: false })]).getByText("Bobin 1"))).toBe(colors.textTertiary);
  expect(renk(ciz([bobin(1, sicak)], { stale: true }).getByText("50,0 °C"))).toBe(colors.textTertiary);
});

it("akım sütunu yalnız akım ölçümü açıkken; güvenilmez akım sayı DEĞİL", () => {
  const akimli = [bobin(1, { currentA: 1.234, measuredFields: ["currentA"] }), bobin(2, { currentA: 74.63, akimGuvenilmez: true, measuredFields: ["currentA"] })];
  expect(ciz(akimli).queryByText("Akım")).toBeNull();
  const u = ciz(akimli, { showCurrent: true });
  expect(u.getByText("Akım", { includeHiddenElements: true })).toBeTruthy();
  expect(u.getByText("1,234 A")).toBeTruthy();
  expect(u.queryByText(/74,63/)).toBeNull();
});

it("dar: sütun başlığı yok, durum adın altında; değer adıyla okunur", () => {
  const u = ciz([bobin(1, { objectTemp: 30, measuredFields: ["objectTemp"] })], { narrow: true });
  expect(u.queryByText("Durum", { includeHiddenElements: true })).toBeNull();
  expect(u.getByLabelText("Sıcaklık: 30,0 °C")).toBeTruthy();
  expect(ciz([bobin(1)]).getByText("Durum", { includeHiddenElements: true })).toBeTruthy();
});
