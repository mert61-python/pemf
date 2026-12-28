// Author: mertaygn, cglrgrkn
/**
 * LE1 (istem 68 · Y329) — kodla eşleştirmede ÖNCE BAĞLI olunan klinik ağı cihazına doğrudan takas (Supabase'siz).
 *
 * ÖLÇÜLEN (`7aec3d0f`): `cihazaBaglan(kod)` önce Supabase'e (`uzakCihaziKodlaCoz`) gidiyordu → internetsiz PEMF-Gateway hotspot'unda
 * telefon kodla eşleşemiyordu; LAN artık eşleştirmesiz anahtar vermediği için bu, telefonun hasta verisine HİÇ ulaşamaması demekti.
 * SÖZLEŞME: bağlı taban ÖZEL ağdaysa takas ona denenir; kabul → ok (bağlantı DEĞİŞMEZ, `updateServiceConfig` çağrılmaz), eşleşme
 * sinyali kalkar; red / genel adres / bozuk adres → bugünkü uzak çözümleme yolu AYNEN. Cihaz kimliği girdisi (> 8 karakter) bu yola
 * girmez (A-60: kimlik yolu kod ister).
 */
const mockCozKod = jest.fn();
const mockCozKimlik = jest.fn();
const mockHealth = jest.fn();
const mockExchange = jest.fn();
const mockKimlikErisim = jest.fn();
const mockUpdateCfg = jest.fn();
const mockTabanCoz = jest.fn();
const mockSetDeviceId = jest.fn();
const mockConfig = { apiBaseUrl: "http://192.168.137.1:8000/api" };

jest.mock("@/services/deviceRegistry", () => ({
  uzakCihaziKodlaCoz: (...a: unknown[]) => mockCozKod(...a),
  uzakCihaziKimlikleCoz: (...a: unknown[]) => mockCozKimlik(...a),
}));
jest.mock("@/services/discovery", () => ({
  checkHealth: (...a: unknown[]) => mockHealth(...a),
  exchangeCodeForToken: (...a: unknown[]) => mockExchange(...a),
  kimlikYoluErisimi: (...a: unknown[]) => mockKimlikErisim(...a),
}));
jest.mock("@/services/config", () => ({
  get serviceConfig() {
    return mockConfig; // getter: fabrika içe aktarmada koşar, `mockConfig` o an henüz atanmamıştır
  },
  updateServiceConfig: (...a: unknown[]) => mockUpdateCfg(...a),
  servisTabanlariniCoz: (...a: unknown[]) => mockTabanCoz(...a),
  setStoredDeviceId: (...a: unknown[]) => mockSetDeviceId(...a),
}));

import { cihazaBaglan } from "@/services/pairing";
import { eslesmeGerekli, eslesmeGerekliMi, eslesmeTamam } from "@/services/eslesmeDurumu";

beforeEach(() => {
  for (const m of [mockCozKod, mockCozKimlik, mockHealth, mockExchange, mockKimlikErisim, mockUpdateCfg, mockTabanCoz, mockSetDeviceId]) {
    m.mockReset();
  }
  mockConfig.apiBaseUrl = "http://192.168.137.1:8000/api";
  mockHealth.mockResolvedValue(true);
  mockCozKod.mockResolvedValue({ durum: "yok" });
  eslesmeTamam();
});

it("KRITIK: internetsiz hotspot — kod BAĞLI cihaza takas edilir, Supabase'e gidilmez, bağlantı değişmez, sinyal kalkar", async () => {
  eslesmeGerekli();
  mockExchange.mockResolvedValue(true);
  const s = await cihazaBaglan("K7M2Q9XA");
  expect(s).toEqual({ durum: "ok", url: "http://192.168.137.1:8000", deviceId: "" });
  expect(mockExchange).toHaveBeenCalledWith("http://192.168.137.1:8000", "K7M2Q9XA", expect.any(Function));
  expect(mockHealth).toHaveBeenCalledWith("http://192.168.137.1:8000");
  expect(mockCozKod).not.toHaveBeenCalled();
  expect(mockUpdateCfg).not.toHaveBeenCalled();
  expect(eslesmeGerekliMi()).toBe(false);
});

it("KARSIT: kod bağlı cihazın değilse (403) uzak çözümleme yolu AYNEN denenir", async () => {
  mockExchange.mockResolvedValue(false);
  const s = await cihazaBaglan("ABCD2345");
  expect(mockCozKod).toHaveBeenCalledWith("ABCD2345");
  expect(s).toEqual({ durum: "yok" });
});

it("KARSIT: genel (tünel) adreste doğrudan takas YAPILMAZ", async () => {
  mockConfig.apiBaseUrl = "https://ornek.trycloudflare.com/api";
  await cihazaBaglan("ABCD2345");
  expect(mockExchange).not.toHaveBeenCalled();
  expect(mockCozKod).toHaveBeenCalled();
});

it("KARSIT: çözülemeyen taban adresi eski yola düşer (çökmeden)", async () => {
  mockConfig.apiBaseUrl = "::bozuk::";
  await cihazaBaglan("ABCD2345");
  expect(mockExchange).not.toHaveBeenCalled();
  expect(mockCozKod).toHaveBeenCalled();
});

it("KARSIT: cihaz kimliği girdisi doğrudan takasa girmez (A-60 kimlik yolu)", async () => {
  mockCozKimlik.mockResolvedValue({ durum: "yok" });
  await cihazaBaglan("140936350360443");
  expect(mockExchange).not.toHaveBeenCalled();
  expect(mockCozKimlik).toHaveBeenCalled();
});

it("KARSIT: başarısız eşleştirme sinyali KALDIRMAZ", async () => {
  eslesmeGerekli();
  mockExchange.mockResolvedValue(false);
  await cihazaBaglan("ABCD2345");
  expect(eslesmeGerekliMi()).toBe(true);
});
