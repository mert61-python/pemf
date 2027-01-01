// Author: mertaygn, cglrgrkn
/**
 * TG2e — Seans Detayı yeni düzende (tasarım s. 38, 94, 143; bulgular 15, 32): geniş pencerede özet sütunlarda, PDF ve CSV başlıkta, bobin tablosu
 * tam genişlikte; telefonda ve büyük yazıda özet satırlarda, bobin başına bir satır, düğmeler altta. Hiçbiri yana kaymaz.
 */
const mockApiGet = jest.fn();
jest.mock("@/services/apiClient", () => ({ apiGet: (...a: unknown[]) => mockApiGet(...a), apiPost: jest.fn(), platformAlert: jest.fn(), authHeaders: jest.fn(() => ({})) }));
const mockDownload = jest.fn();
jest.mock("@/services/downloadFile", () => ({ downloadFileWithAuth: (...a: unknown[]) => mockDownload(...a) }));

import React from "react";
import { ScrollView, StyleSheet, Text } from "react-native";
import { act, fireEvent, render, waitFor, within } from "@testing-library/react-native";
import { SessionDetailModal, WIDE_DETAIL_MIN, type SessionDetailModalProps } from "@/components/domain/SessionDetailModal";
import { setWindow } from "@/components/domain/__tests__/windowSize";

const EPOCH = 1_790_000_000;
const run = (coil_id: number, extra: object = {}) => ({
  coil_id, started_epoch: EPOCH, duration_seconds: 1800, frequency_hz: 7.8, duty_percent: 25, hw_type: "stm", summary: { temp_avg: 33.6, temp_max: 34.1 }, ...extra,
});
const session = (extra: object = {}) => ({
  id: 7, patient_name: "Karabaş", session_date: "2026-12-24", start_time: "10:00", end_time: "10:30", duration_minutes: 30, treatment_mode: "Manuel",
  operator_name: "Deniz Örnek", session_status: "completed", baslatma_turu: "toplu", patient_notes: "Sol arka bacak.", ...extra,
});
const details = (extra: object = {}) => ({ session: session(), coil_runs: [run(1), run(2, { summary: null })], sensor_samples: [], ...extra });
const open = async (width: number, answer: object = details(), props: Partial<SessionDetailModalProps> = {}, fontScale = 1) => {
  setWindow(width, 900, fontScale);
  mockApiGet.mockResolvedValue(answer);
  const u = render(<SessionDetailModal visible sessionId={7} onClose={() => {}} {...props} />);
  await waitFor(() => expect(u.queryByTestId("seans-detay-csv")).not.toBeNull());
  return u;
};
type View = Awaited<ReturnType<typeof open>>;
const texts = (u: Pick<View, "UNSAFE_getAllByType">) => u.UNSAFE_getAllByType(Text).map((n) => ([] as unknown[]).concat(n.props.children).filter((c) => typeof c === "string").join("")).filter(Boolean);
const inBody = (u: View, id: string) => within(u.getByTestId("seans-detay-govde")).queryByTestId(id) !== null;

beforeEach(() => { mockApiGet.mockReset(); mockDownload.mockReset(); });

describe("geniş pencere", () => {
  it("KRİTİK: özet sütunları (boş hedef '—'), bobin tablosu, sağda not; düğmeler ve hastanın adı başlıkta", async () => {
    const u = await open(WIDE_DETAIL_MIN);
    expect(u.getByRole("header", { name: "Seans Detayı — Karabaş" })).toBeTruthy();
    expect(u.getAllByTestId(/^seans-ozet-(tarih|deger)$/).map((n) => texts(within(n)).join(" = "))).toEqual([
      "Tarih = 24.12.2026", "Saat = 10:00 – 10:30", "Süre = 30 dk", "Mod = Manuel", "Hedef = —", "Hekim = Deniz Örnek", "Durum = Tamamlandı", "Başlatma = Toplu Başlat",
    ]);
    const start = new Date(EPOCH * 1000).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    expect(texts(within(u.getByTestId("seans-bobin-satiri-1")))).toEqual(["Bobin 1", start, "30 dk 0 sn", "7,8 Hz", "%25", "—", "—", "33,6", "34,1"]);
    expect(texts(within(u.getByTestId("seans-bobin-satiri-2"))).slice(-2)).toEqual(["—", "—"]);
    expect(u.queryByText("Donanım")).toBeNull(); // bütün bobinler aynı karttan: sütun yalnız eski ESP kaydında
    expect(u.getByText("Sol arka bacak.")).toBeTruthy();
    expect(inBody(u, "seans-detay-csv")).toBe(false);
    expect(u.UNSAFE_getAllByType(ScrollView).filter((n) => n.props.horizontal)).toHaveLength(0);
  });

  it("KRİTİK (2.4.5 göz R1-41): uygulayan kişi kayıtta yoksa 'Hekim —' yazmaz; sağdaki özet ve telefon da yazmıyor", async () => {
    const u = await open(WIDE_DETAIL_MIN, details({ session: session({ operator_name: "" }) }));
    const fields = u.getAllByTestId(/^seans-ozet-(tarih|deger)$/).map((n) => texts(within(n))[0]);
    expect([fields.includes("Hekim"), fields.includes("Hedef"), fields.includes("Durum")]).toEqual([false, true, true]);
  });

  it("eski ESP kaydı: 'Donanım' sütunu ve uyarı çıkar, satır soluk; kabin satırı aynı sütunlarla hizalı", async () => {
    const u = await open(1280, details({ coil_runs: [run(1), run(6, { summary: { field_avg: 1.2 } }), run(8, { hw_type: "esp" }), run(3, { hw_type: undefined })] }));
    expect(u.getByText("Donanım")).toBeTruthy();
    expect(within(u.getByTestId("seans-bobin-satiri-8")).getByText("ESP (sökülü)")).toBeTruthy();
    expect(within(u.getByTestId("seans-bobin-satiri-3")).getAllByText("—").length).toBeGreaterThan(2); // donanımı yazılmamış kayıt
    expect(StyleSheet.flatten(u.getByTestId("seans-bobin-satiri-8").props.style).opacity).toBeLessThan(1);
    expect(StyleSheet.flatten(u.getByTestId("seans-bobin-satiri-1").props.style).opacity).toBeUndefined();
    expect(u.getByTestId("seans-sokulu-uyarisi")).toBeTruthy();
    const grow = (id: string) => within(u.getByTestId(id)).UNSAFE_getAllByType(Text).reduce((sum, n) => sum + (StyleSheet.flatten(n.props.style).flexGrow ?? 0), 0);
    expect(grow("seans-kabin-sensoru-satiri")).toBe(grow("seans-bobin-satiri-1"));
  });

  it("başlangıcı yazılmamış iki satır aynı bobinden de olsa ikisi de çizilir", async () => {
    const u = await open(1280, details({ coil_runs: [run(1, { started_epoch: null }), run(1, { started_epoch: null, duty_percent: 40 })] }));
    expect(u.getAllByTestId("seans-bobin-satiri-1").map((n) => texts(within(n))[1])).toEqual(["—", "—"]);
  });

  it("AI Pro ve bobin ayarlı seansın ek alanları yazar; alanı olmayan seansta çıkmaz", async () => {
    const range = { frequency: [63, 147], duty: [20, 50], phase: [0, 300], duration_minutes: [1, 5] };
    const u = await open(1280, details({ session: session({ baslatma_turu: "bobin", odak_amac: "odakli", bobin_ayar_araligi: range, target_condition: "Eklem" }) }));
    for (const label of ["Sürüş amacı", "Bobin başına ayar", "Bobin Ayarlarıyla Başlat", "Eklem"]) expect(u.queryByText(label)).not.toBeNull();
    u.unmount();
    const plain = await open(1280, details({ session: session({ baslatma_turu: null }) }));
    for (const label of ["Sürüş amacı", "Bobin başına ayar", "Başlatma"]) expect(plain.queryByText(label)).toBeNull();
  });
});

describe("telefon ve büyük yazı", () => {
  it("KRİTİK (telefon): özet satırlarda, bobin başına ad · ayar · sıcaklık; saat, süre ve en yüksek altta; düğmeler dipte", async () => {
    const u = await open(360, details(), { onPdf: jest.fn() });
    expect(u.getAllByTestId(/^seans-ozet-(tarih|deger)$/).map((n) => texts(within(n)).join(" "))).toEqual([
      "Hasta Karabaş", "Tarih 24.12.2026 · 10:00 – 10:30", "Süre 30 dk", "Mod · Başlatma Manuel · Toplu Başlat", "Hekim Deniz Örnek", "Durum Tamamlandı", "Notlar Sol arka bacak.",
    ]);
    const start = new Date(EPOCH * 1000).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    expect(texts(within(u.getByTestId("seans-bobin-satiri-1")))).toEqual(["Bobin 1", "7,8 Hz", "·", "Duty %25", "33,6 °C", start, "·", "30 dk 0 sn", "·", "maks. 34,1 °C"]);
    expect(texts(within(u.getByTestId("seans-bobin-satiri-2")))).toEqual(["Bobin 2", "7,8 Hz", "·", "Duty %25", "—", start, "·", "30 dk 0 sn"]); // ölçülmeyen yazılmaz
    expect([inBody(u, "seans-detay-pdf"), inBody(u, "seans-detay-csv")]).toEqual([false, false]);
    expect(within(u.getByTestId("seans-detay-csv")).getByText("CSV")).toBeTruthy();
    expect(u.UNSAFE_getAllByType(ScrollView).filter((n) => n.props.horizontal)).toHaveLength(0);
  });

  it("ölçülen ve kayıtlı alan, eski donanım ve kabin sensörü satırda adıyla yazar", async () => {
    const u = await open(360, details({ session: session({ target_condition: "Eklem" }), coil_runs: [run(8, { hw_type: "esp", intensity_mt: 1.5, summary: { field_avg: 0.8, alan_notu: "÷5" } }), run(6, { summary: { field_avg: 1.2 } })] }), { subject: "Örnek" });
    expect(u.getByTestId("seans-bobin-recorded-8").props.children).toBe("Alan şiddeti (kayıt): 1,5 mT");
    expect(u.getByTestId("seans-bobin-measured-8").props.children).toBe("Alan (ölçülen): 0,80 mT *");
    expect(u.getByTestId("seans-bobin-hardware-8").props.children).toBe("ESP (sökülü)");
    expect(u.queryByTestId("seans-bobin-measured-6")).toBeNull();
    expect(u.getByTestId("seans-kabin-sensoru-alan").props.children).toBe("1,20 mT");
    expect(u.getByText("Örnek")).toBeTruthy();
    expect(u.getByText("Eklem")).toBeTruthy();
  });

  it("KRİTİK: pencere geniş ama yazı büyükse de satır düzeni (sabit sütunlara büyük yazı sığmaz); dar pencerede tam CSV adı", async () => {
    const large = await open(1280, details(), {}, 1.3);
    expect(large.queryByText("Başlangıç")).toBeNull();
    large.unmount();
    const tablet = await open(WIDE_DETAIL_MIN - 1);
    expect(tablet.queryByText("Başlangıç")).toBeNull();
    expect(within(tablet.getByTestId("seans-detay-csv")).getByText("Bu seansın CSV'si")).toBeTruthy();
  });
});

it("PDF düğmesi yalnız verilince çizilir ve bu seansla çağrılır; CSV bu seansın dosyasını indirir", async () => {
  const onPdf = jest.fn();
  const u = await open(1280, details(), { onPdf });
  fireEvent.press(u.getByTestId("seans-detay-pdf"));
  expect(onPdf).toHaveBeenCalledWith(expect.objectContaining({ id: 7, patient_name: "Karabaş" }));
  fireEvent.press(u.getByTestId("seans-detay-csv"));
  expect(mockDownload.mock.calls[0].slice(0, 2)).toEqual([expect.stringMatching(/\/history\/7\/coil_runs\.csv$/), "PEMF_Session_7_Coils.csv"]);
  u.unmount();
  expect((await open(1280)).queryByTestId("seans-detay-pdf")).toBeNull();
});

it("beklerken satır yeri görünür ve okunur; okunamazsa söylenir, 'Tekrar Dene' yeniden ister", async () => {
  let answer!: (v: unknown) => void;
  mockApiGet.mockImplementationOnce(() => new Promise((r) => { answer = r; }));
  const u = render(<SessionDetailModal visible sessionId={7} onClose={() => {}} />);
  await waitFor(() => expect(u.getByTestId("seans-detay-yukleniyor").props.accessibilityLabel).toBe("Detaylar yükleniyor…"));
  await act(async () => { answer(null); });
  expect(u.getByText("Seans detayları yüklenemedi.")).toBeTruthy();
  mockApiGet.mockResolvedValue(details());
  await act(async () => { fireEvent.press(u.getByTestId("seans-detay-tekrar")); });
  await waitFor(() => expect(u.queryByTestId("seans-bobin-satiri-1")).not.toBeNull());
});

it("alan ölçülen seansta iki grafik yeri eşit paylaşır; ölçülmeyende sıcaklığa geniş yer kalır; telefonda alt alta", async () => {
  const flexOf = (u: View) => {
    const chart = u.getByTestId("seans-alan-bolumu").parent!;
    let n: typeof chart | null = chart;
    while (n && StyleSheet.flatten(n.props.style)?.flex === undefined) n = n.parent;
    return n ? StyleSheet.flatten(n.props.style).flex : undefined;
  };
  const measured = details({ sensor_samples: [{ coil_id: 6, sample_ts: EPOCH, magnetic_field_mt: 1.2 }] });
  const both = await open(1280, measured);
  expect(flexOf(both)).toBe(1);
  both.unmount();
  const one = await open(1280);
  expect(flexOf(one)).toBe(3);
});
