/**
 * İstem 110 R1 (tezgâh 09-12 A1, sahip "neden hata" diye sordu) — Sürüş Kipi uyuşmazlık uyarısı sürüş YOKKEN nötr ("kaydedildi,
 * sürüş başlatılınca uygulanır"); KIRMIZI yalnız sürüş sırasında uyuşmazlık SÜRERSE.
 *
 * TASARIM GEREĞİ (T-c): kip karta sürüş paketiyle gider → sürüş yokken "kartın uyguladığı" ≠ "seçim" BEKLENEN durumdur; eskiden
 * kırmızı ⚠ + kırmızı çerçeve hata gibi görünüyordu. Sürüş başlayınca kart yeni kipi bildirir (seanssız sürüşte değişiklik anında
 * gider — Y472 (2)); geçiş anındaki kısa uyuşmazlık kırmızı yapmaz, 3 sn'den uzun sürerse gerçek bulgu → kırmızı metin + çerçeve.
 * GERÇEK: DriveModePicker; SAHTE: apiClient (ağ), zamanlayıcı.
 */
const mockApiPost = jest.fn(async () => ({ status: "success" }));
jest.mock("@/services/apiClient", () => ({
  apiPost: (...a: unknown[]) => mockApiPost(...(a as [])),
  platformConfirm: async () => true,
}));

import { act, render } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import i18n from "i18next";
import { DriveModePicker } from "@/components/domain/DriveModePicker";
import { colors } from "@/theme/tokens";
import type { CoilStatus } from "@/types/domain";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
/** Bobin 1–2: kayıtlı istek BİP, kart UNİ bildiriyor (uyuşmazlık); `kip1` verilirse bobin 1'in bildirdiği kip. */
const bobinler = (surus: boolean, kip1 = true): CoilStatus[] =>
  Array.from({ length: 7 }, (_, i) => ({
    id: i + 1, connected: true, running: surus && i < 2, frequencyHz: 0, dutyCycle: 0, magneticMt: 0, objectTemp: 0,
    ambientTemp: 0, currentA: 0, bipolarYetenek: i < 5,
    ...(i === 0 ? { unipolarIstek: false, unipolar: kip1 } : i === 1 ? { unipolarIstek: false, unipolar: true } : {}),
  }));
const KIRMIZI = /seçiminizden farklı/;
const notr = () => T("kontrol.surus.kayitliBaslatincaUygulanir", { count: 2, liste: "1, 2" });
type Bicim = { color?: string; borderColor?: string };
const renk = (el: { props: { style: unknown } }) => (StyleSheet.flatten(el.props.style as never) as Bicim | undefined)?.color;
const cerceve = (u: ReturnType<typeof render>, id: number) =>
  (StyleSheet.flatten(u.getByLabelText(new RegExp(`^Bobin ${id},`)).props.style as never) ?? {}) as Bicim;

beforeEach(() => { jest.useFakeTimers(); mockApiPost.mockClear(); });
afterEach(async () => { jest.useRealTimers(); await act(async () => { await i18n.changeLanguage("tr"); }); });

test("KRITIK: sürüş YOKKEN uyuşmazlık NÖTR — 'kaydedildi, başlatınca uygulanır', kırmızı metin / çerçeve YOK", () => {
  const u = render(<DriveModePicker coils={bobinler(false)} stmConnected />);
  act(() => { jest.advanceTimersByTime(10_000); });
  const m = u.getByText(notr());
  expect(renk(m)).not.toBe(colors.dangerText);
  expect(u.queryByText(KIRMIZI)).toBeNull();
  expect(cerceve(u, 1).borderColor).not.toBe(colors.dangerLine);
  expect(notr()).toBe("Seçim kaydedildi: bobin 1, 2 — sürüş başlatılınca karta uygulanır.");
});

test("KRITIK: sürüş sırasında uyuşmazlık 3 sn'den UZUN sürerse kırmızı metin + çerçeve (öncesinde kırmızı yok)", () => {
  const u = render(<DriveModePicker coils={bobinler(true)} stmConnected />);
  act(() => { jest.advanceTimersByTime(2_900); });
  expect(u.queryByText(KIRMIZI)).toBeNull();
  expect(cerceve(u, 1).borderColor).not.toBe(colors.dangerLine);
  act(() => { jest.advanceTimersByTime(200); });
  expect(renk(u.getByText(KIRMIZI))).toBe(colors.dangerText);
  expect(cerceve(u, 1).borderColor).toBe(colors.dangerLine);
  expect(u.queryByText(notr())).toBeNull();
});

test("KARŞIT: sürüş başlayınca kart yeni kipi 3 sn içinde bildirirse kırmızı HİÇ çıkmaz; sürüş bitince kırmızı düşer", () => {
  const u = render(<DriveModePicker coils={bobinler(true)} stmConnected />);
  act(() => { jest.advanceTimersByTime(1_000); });
  u.rerender(<DriveModePicker coils={bobinler(true, false)} stmConnected />); // bobin 1 eşitlendi, bobin 2 hâlâ farklı → yeni küme
  act(() => { jest.advanceTimersByTime(2_500); });
  expect(u.queryByText(KIRMIZI)).toBeNull(); // küme değişti → süre yeniden başladı
  act(() => { jest.advanceTimersByTime(600); });
  expect(u.getByText(KIRMIZI)).toBeTruthy();
  u.rerender(<DriveModePicker coils={bobinler(false, false)} stmConnected />);
  expect(u.queryByText(KIRMIZI)).toBeNull();
  expect(u.getByText(T("kontrol.surus.kayitliBaslatincaUygulanir", { count: 1, liste: "2" }))).toBeTruthy();
  u.rerender(<DriveModePicker coils={bobinler(true, false)} stmConnected />); // yeni sürüş, aynı uyuşmazlık → süre BAŞTAN
  expect(u.queryByText(KIRMIZI)).toBeNull();
  act(() => { jest.advanceTimersByTime(3_100); });
  expect(u.getByText(KIRMIZI)).toBeTruthy();
});

test("EN: nötr metin İngilizce ve çoğul", async () => {
  await act(async () => { await i18n.changeLanguage("en"); });
  const u = render(<DriveModePicker coils={bobinler(false)} stmConnected />);
  expect(u.getByText("Selection saved: coils 1, 2 — applied to the board when driving starts.")).toBeTruthy();
});
