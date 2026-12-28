// Author: mertaygn, cglrgrkn
/**
 * INC-D-7 (Y585 / Y720 — UX-075 / UX-077 kalanı, sahipsiz bileşenler):
 *  · DilSecici: seçili dilin beyaz yazısı `colors.primary` zeminde 3,2 : 1 idi → `primaryStrong` (≥ 4,5 : 1). YALNIZ renk (DIL-1: yer /
 *    davranış aynı kalır — kapısı DIL1.dilSeciciYerindeKalir).
 *  · SurusKipiSecici: kutudaki "BİP / UNİ" ve kilit simgesi 9 px → ≥ 12 px; yazı mavi zeminde okunur. Kutu yazıyla BÜYÜYEBİLİR (sabit
 *    yükseklikte 🔒'li üç satır taşardı).
 *  · KabinSensoruKarti: açıklama / uyarı / konum yazıları 320 px telefonda 10–11 px'e iniyordu → ≥ 12.
 *  · `sonAnaliz` / `takipSerisi`: tarih TEK yardımcıdan (`utils/tarihBicimi`). Takip grafiği ekseni Türkçede "17/11" yazıyordu; uygulamanın
 *    öteki her yerinde "17.11".
 * ⚠️ MUTASYON: sabit küçük punto / `primary` zemin / kendi tarih biçimi geri gelirse KIRMIZI.
 */
let mockSnap: unknown = null;
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: mockSnap }) }));
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null),
  apiPost: jest.fn(async () => null),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
}));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
// 320 px telefon ölçeği (bkz. UX075.dEkranlariPunto): doğrudan `rf(n)` yazan bileşen küçük puntoyu burada gösterir.
jest.mock("@/theme/tokens", () => {
  const gercek = jest.requireActual("@/theme/tokens");
  return { ...gercek, rf: (n: number) => Math.round(n * (1 + (0.85 - 1) * 0.7)) };
});

import React from "react";
import { StyleSheet, Text } from "react-native";
import { act, render, within } from "@testing-library/react-native";
import { DilSecici } from "@/components/domain/DilSecici";
import { KabinSensoruKarti } from "@/components/domain/KabinSensoruKarti";
import { SurusKipiSecici } from "@/components/domain/SurusKipiSecici";
import { sonAnalizOzeti } from "@/utils/sonAnaliz";
import { takipSerisiKur } from "@/utils/takipSerisi";
import { __bayrakTestiAyarla } from "@/i18n/dil";
import { dilSec } from "@/i18n";
import { colors } from "@/theme/tokens";

const depo = { setItem: async () => undefined };
const dil = (d: "tr" | "en") => act(async () => { await dilSec(d, depo); });
type U = ReturnType<typeof render>;
const bicim = (n: { props: { style?: unknown } }) =>
  (StyleSheet.flatten(n.props.style as never) ?? {}) as Record<string, unknown>;

/** WCAG karşıtlığı (#rgb / #rrggbb). */
function karsitlik(a: string, b: string): number {
  const L = (h: string) => {
    const s = h.replace("#", "");
    const uzun = s.length === 3 ? s.replace(/./g, "$&$&") : s;
    const [r, g, m] = [0, 2, 4].map((i) => {
      const v = parseInt(uzun.slice(i, i + 2), 16) / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * m;
  };
  const [x, y] = [L(a), L(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
/** Çizilen bütün yazılar: [metin, punto]. */
const yazilar = (u: U): [string, number][] =>
  u.UNSAFE_getAllByType(Text).map((n) => [String(n.props.children), Number(bicim(n).fontSize)]);

beforeEach(() => __bayrakTestiAyarla(true));
afterEach(async () => {
  mockSnap = null;
  await dil("tr");
  __bayrakTestiAyarla(null);
});

it("DilSecici: seçili dilin yazısı zemininde ≥ 4,5 : 1; seçili olmayan zeminsiz; dokunma yüksekliği aynı", () => {
  const u = render(<DilSecici />);
  const secili = bicim(u.getByTestId("dil-secici-tr"));
  const yazi = bicim(u.getByText("Türkçe"));
  expect(karsitlik(String(yazi.color), String(secili.backgroundColor))).toBeGreaterThanOrEqual(4.5);
  expect(secili.borderColor).toBe(secili.backgroundColor);
  const oteki = bicim(u.getByTestId("dil-secici-en"));
  expect(oteki.backgroundColor).toBeUndefined();
  expect([secili.minHeight, oteki.minHeight].every((h) => Number(h) >= 44)).toBe(true);
});

const BOBIN = (id: number, ek: Record<string, unknown> = {}) => ({
  id, connected: true, running: false, bipolarYetenek: id <= 5, unipolarIstek: id > 5 || id === 2, ...ek,
});

it("SurusKipiSecici: her yazı ≥ 12 px; kip yazısı kutusunun zemininde ≥ 4,5 : 1; kutu yazıyla büyüyebilir, ≥ 44 px", () => {
  const u = render(<SurusKipiSecici coils={[1, 2, 3, 4, 5, 6, 7].map((i) => BOBIN(i)) as never} stmConnected />);
  const kucuk = yazilar(u).filter(([, p]) => !(p >= 12));
  expect(kucuk).toEqual([]);
  for (const [ad, kip] of [[/^Bobin 1\b/, "BİP"], [/^Bobin 2\b/, "UNİ"], [/^Bobin 6\b/, "UNİ"]] as [RegExp, string][]) {
    const kutu = u.getByLabelText(ad);
    const b = bicim(kutu);
    expect(b.height).toBeUndefined(); // sabit yükseklik üç satırı (no · kip · 🔒) kırpar
    expect(Number(b.minHeight)).toBeGreaterThanOrEqual(44);
    const y = within(kutu).getByText(kip);
    expect(karsitlik(String(bicim(y).color), String(b.backgroundColor ?? colors.surface))).toBeGreaterThanOrEqual(4.5); // boyasız kutu panelin zemininde
  }
});

it("KabinSensoruKarti: açıklama / doğrulanamadı uyarısı / konum yazıları 320 px telefonda da ≥ 12 px", async () => {
  for (const alanDogrulanamadi of [true, false]) {
    mockSnap = {
      coils: [{ id: 6, magneticMt: 1.2, measuredFields: ["magneticMt"], alanDogrulanamadi }],
      activeTreatment: { isActive: true },
    };
    const u = render(<KabinSensoruKarti />);
    await act(async () => {});
    const y = yazilar(u);
    expect(y.length).toBeGreaterThanOrEqual(4); // başlık · değer + konum · uyarı ya da açıklama · düğme
    expect(y.filter(([, p]) => !(p >= 12))).toEqual([]);
    u.unmount();
  }
});

const kayit = (gun: string, g: number) => ({ created_at: `2026-11-${gun}T10:00:00`, module_id: "incd7", confidence: g });

it("takip grafiği ekseni uygulamanın gün.ay biçiminde: TR '17.11' · EN '17/11'", async () => {
  const etiketler = () => takipSerisiKur([kayit("18", 0.6), kayit("17", 0.5)] as never)?.noktalar.map((n) => n.etiket);
  await dil("tr");
  expect(etiketler()).toEqual(["17.11", "18.11"]);
  await dil("en");
  expect(etiketler()).toEqual(["17/11", "18/11"]);
});

it("son analiz özeti tarihi TEK yardımcıdan: yalnız gün verilen kayıtta gün saat dilimiyle KAYMAZ; çözülemeyen tarih yazılmaz", async () => {
  // Kaydın günü YEREL gündür. Eskiden UTC gece yarısı sayılıyordu → UTC'nin batısında bir önceki gün yazılırdı.
  const casus = jest.spyOn(Date.prototype, "toLocaleDateString").mockImplementation(function (this: Date) {
    return `${this.getHours()}:${this.getMinutes()}`; // yerel saat: 0:0 = gün yerel çözüldü (UTC çözüm +3'te 3:0)
  });
  try {
    expect(sonAnalizOzeti({ created_at: "2026-09-10", result_summary: "Kapanma %42" })).toBe("0:0 · Kapanma %42");
    // INC-C-34 (6) TD-5: CI jest'i UTC'de koşar, orada yukarıdaki iddia eski çağrıyla da yeşildi. Ortak yardımcının biçim seçenekleri saat
    // diliminden bağımsız ayırt eder (eski çağrı seçeneksizdi).
    expect(casus.mock.calls).toEqual([["tr-TR", { day: "2-digit", month: "2-digit", year: "numeric" }]]);
  } finally {
    casus.mockRestore();
  }
  await dil("tr");
  expect(sonAnalizOzeti({ created_at: "2026-09-10T10:00:00", result_summary: "Kapanma %42" })).toBe("10.09.2026 · Kapanma %42");
  expect(sonAnalizOzeti({ created_at: "bozuk", result_summary: "Kapanma %42" })).toBe("Kapanma %42");
});
