// Author: mertaygn, cglrgrkn
/**
 * INC-D-4 (Y585, D:G5-M K-d3 / K-d4 — UX-077 kalanı B dosyalarında): kabin kalibrasyonu kartı tarihleri ham ISO kesitiyle
 * ("2026-11-13 14:45") yazıyordu; uygulamanın TEK tarih biçimi `utils/tarihBicimi` (TR "13.11.2026 14:45" · EN "13/11/2026 14:45").
 * KAPI: eski kalibrasyon uyarısı, Servis'teki durum satırı, elle kaynak ve son kamera oynaması aynı biçimle; boş tarih "—" (ham "" değil).
 */
import { act, fireEvent, render } from "@testing-library/react-native";

jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockGet(...a),
  apiPost: (...a: unknown[]) => mockPost(...a),
  KAMERA_TIMEOUT_MS: 120000,
  AI_TIMEOUT_MS: 120000,
}));
const mockGet = jest.fn();
const mockPost = jest.fn();

import { KabinKalibrasyonuKarti } from "@/components/domain/KabinKalibrasyonuKarti";

const ISARET = { gecerli: true, neden: null, eylem: null, gorunen: 9, toplam: 9, zaman: "2026-12-03T22:00:00", sonOynama: null, kalite: null };
/** Yerel saatle 2 saat önce (oynama "yakın" sayılsın) — beklenen metin aynı Date'ten tek biçimle üretilir. */
const yakin = new Date(Date.now() - 2 * 3600 * 1000);
const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:00`;
const tr = (d: Date) =>
  `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

beforeEach(() => {
  mockGet.mockReset();
  mockPost.mockReset().mockResolvedValue(null);
});

async function ciz(durum: unknown) {
  mockGet.mockResolvedValue(durum);
  const u = render(<KabinKalibrasyonuKarti model="petri" />);
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  return u;
}
const metin = (u: ReturnType<typeof render>, id: string) => {
  const el = u.queryByTestId(id);
  expect(el).not.toBeNull();
  const c = el!.props.children;
  return Array.isArray(c) ? c.join("") : String(c);
};

it("KRİTİK INC-D-4: eski kalibrasyon uyarısı + Servis'teki elle kaynak + son oynama TEK biçimle (ham ISO kesiti YOK)", async () => {
  const u = await ciz({ var: true, gecerli: true, kaynak: "elle", tarih: "2026-11-13T14:45:00", eski: true, eskiTarih: "2026-11-13T14:45:00",
    isaret: { ...ISARET, sonOynama: { tarih: iso(yakin), fark_mm: 34.9 } } });
  expect(metin(u, "kabin-kalibrasyonu-eski")).toContain("13.11.2026 14:45");
  expect(metin(u, "kabin-kalibrasyonu-eski")).not.toContain("2026-11-13");
  await act(async () => { fireEvent.press(u.getByTestId("kabin-kalibrasyonu-gelismis-ac")); });
  expect(metin(u, "kabin-kalibrasyonu-elle-kaynak")).toContain("13.11.2026 14:45");
  expect(metin(u, "kabin-kalibrasyonu-oynadi")).toContain(tr(yakin));
  expect(metin(u, "kabin-kalibrasyonu-oynadi")).not.toContain(iso(yakin).slice(0, 10));
});

it("INC-D-4: elle (işaretsiz) kalibrasyonun Servis durum satırı TEK biçimle; tarih yoksa '—' (ham boş değil)", async () => {
  const u = await ciz({ var: true, gecerli: true, kaynak: "cetvel", tarih: "2026-11-13T14:45:00", konumSayisi: 2, izdusumHatasiPx: 0.5,
    lensFarkiCm: 1, isaret: { ...ISARET } });
  await act(async () => { fireEvent.press(u.getByTestId("kabin-kalibrasyonu-gelismis-ac")); });
  expect(metin(u, "kabin-kalibrasyonu-durum")).toContain("13.11.2026 14:45");
  u.unmount();
  const u2 = await ciz({ var: true, gecerli: true, kaynak: "elle", tarih: null, eski: true, eskiTarih: null, isaret: { ...ISARET } });
  expect(metin(u2, "kabin-kalibrasyonu-eski")).toContain("—");
});
