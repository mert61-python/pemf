// Author: mertaygn, cglrgrkn
/**
 * UX-051 — `downloadFileWithAuth` 4. parametresi (`{ kaydedildi }`): bilgisayarda (backend bu makinede, `kaydet=1`) dosya Raporlar klasörüne
 * yazılınca çağıranın kendi bildirimini yapması için `kaydedildi(ad)` çağrılır ve varsayılan ileti ("… Seans Geçmişi'ndeki «Raporlar klasörü»
 * ile açın") GİTMEZ — ev sahibi profilinde Seans Geçmişi yok. Parametre verilmezse eski ileti AYNEN.
 */
const mockFetch = jest.fn();
jest.mock("react-native", () => ({ Platform: { OS: "web" } }));
jest.mock("expo-file-system/legacy", () => ({ cacheDirectory: "/tmp/", downloadAsync: jest.fn(), deleteAsync: jest.fn() }));
jest.mock("expo-sharing", () => ({ isAvailableAsync: jest.fn(), shareAsync: jest.fn() }));
jest.mock("@/services/config", () => ({ get serviceConfig() { return { apiBaseUrl: "http://localhost:8000/api", apiToken: "" }; } }));

import { downloadFileWithAuth } from "@/services/downloadFile";

let toastlar: [string, string | undefined][] = [];
const toast = (m: string, t?: "success" | "error" | "info") => { toastlar.push([m, t]); };

/** BG92: aynı dosyanın ikinci isteği bir saniye yok sayılır → her test kendi saatinde koşar. */
let clock = Date.now();
beforeEach(() => {
  clock += 60_000;
  jest.spyOn(Date, "now").mockReturnValue(clock);
  toastlar = [];
  mockFetch.mockReset().mockResolvedValue({
    ok: true, status: 200, headers: { get: () => "application/json" },
    json: async () => ({ status: "success", yol: "C:\\Users\\vet\\PEMF Vet\\Raporlar\\PEMF_AI_Mia_7.pdf", ad: "PEMF_AI_Mia_7.pdf" }),
  });
  (globalThis as Record<string, unknown>).fetch = mockFetch;
});

test("KRITIK UX-051: `kaydedildi` verilince çağrılır (dosya adıyla), varsayılan 'Seans Geçmişi' iletisi GİTMEZ", async () => {
  const kaydedildi = jest.fn();
  await downloadFileWithAuth("http://localhost:8000/api/ai/log/7/pdf", "a.pdf", toast, { kaydedildi });
  expect(kaydedildi).toHaveBeenCalledWith("PEMF_AI_Mia_7.pdf");
  expect(toastlar).toEqual([]);
});

test("KARŞIT UX-051: parametre yoksa varsayılan ileti (INC-D-49: gerçek yol Geçmiş › Seanslar › Dışa aktar ▾)", async () => {
  await downloadFileWithAuth("http://localhost:8000/api/history/1/pdf", "a.pdf", toast);
  expect(toastlar).toHaveLength(1);
  expect(toastlar[0][0]).toMatch(/Geçmiş › Seanslar/);
  expect(toastlar[0][0]).not.toMatch(/Seans Geçmişi/);
  expect(toastlar[0][1]).toBe("success");
});

test("UX-051: sunucu dosya adını vermezse `kaydedildi` güvenli yerel adla çağrılır (boş ileti yok)", async () => {
  mockFetch.mockResolvedValueOnce({ ok: true, status: 200, headers: { get: () => "application/json" }, json: async () => ({ status: "success", yol: "C:\\x" }) });
  const kaydedildi = jest.fn();
  await downloadFileWithAuth("http://localhost:8000/api/ai/log/7/pdf", "PEMF AI Mia.pdf", toast, { kaydedildi });
  expect(kaydedildi).toHaveBeenCalledWith("PEMF_AI_Mia.pdf");
});
