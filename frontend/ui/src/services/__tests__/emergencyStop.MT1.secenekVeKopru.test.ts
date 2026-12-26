// Author: mertaygn, cglrgrkn
/**
 * MT1 (istem 67 · Y326) T1 — `emergencyStop.ts` mutasyon testinde (Stryker 10.1.1) HAYATTA KALAN gerçek test açıkları.
 *
 * 🔴 ÖLÇÜLEN (28-11): 95 mutanttan 15'i yaşadı. Gerçek açıklar:
 *   1. Üç yedek çağrının (`/hardware/emergency_stop` 2. adım, `stop_all_coils`, `/session/stop`) `{ silent: true, durdurma: true }`
 *      seçeneği — `{}` / `durdurma: false` / `silent: false` mutantları YAŞADI. `durdurma` = D3I-A1.3 · Y8 düz-HTTP kapısını
 *      ATLAMA bayrağı: düşerse uzak (düz HTTP) bağlantıda yedek STOP'lar kapıya takılır. Bugün yalnız kaynak METNİNİ tarayan
 *      `acilDurdur.Y8.duzHttp.D3I` yakalıyor — davranış testi yoktu (Stryker yerinde enstrümante ettiği için metin taraması
 *      mutasyon koşusunda kullanılamaz).
 *   2. Köprü isteğinin `method: "POST"` ve `"Content-Type": "application/json"` başlığı — `""` mutantları YAŞADI: sahte `fetch`
 *      yöntemi / başlığı denetlemiyordu. Gerçek `fetch` boş yöntemi / boş başlık adını REDDEDER → 1. adım (tek atışta STM + ESP)
 *      hiç çalışmaz, durdurma yalnız yedeklere kalır.
 * Eşdeğerler (`r?.` → `r.` try içinde aynı yola düşer · yutulan hata metni · boş catch = undefined ≡ null) `esdeger.json`'da.
 */
jest.mock("@/services/apiClient", () => ({
  apiPost: jest.fn(),
  authHeaders: jest.fn(() => ({ "X-API-Key": "dev-token" })),
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { bridgeBaseUrl: "https://tunnel.example/api" },
}));

import { apiPost } from "@/services/apiClient";
import { performEmergencyStop } from "@/services/emergencyStop";

const mockApiPost = apiPost as jest.Mock;
const fetchMock = () => (global as unknown as { fetch: jest.Mock }).fetch;

beforeEach(() => {
  mockApiPost.mockReset();
  (global as { fetch: unknown }).fetch = jest.fn().mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({ confirmed: true }),
  });
});

it("KRİTİK MT1: üç yedek çağrının HER BİRİ `{ silent: true, durdurma: true }` taşır (Y8 düz-HTTP kapısına bağlanmaz)", async () => {
  mockApiPost.mockResolvedValue({ confirmed: true });
  await performEmergencyStop();
  const cagrilar = new Map(mockApiPost.mock.calls.map((c) => [c[0], c]));
  expect([...cagrilar.keys()].sort()).toEqual(["/hardware/command", "/hardware/emergency_stop", "/session/stop"]);
  for (const [uc, c] of cagrilar) {
    expect({ uc, secenek: c[3] }).toEqual({ uc, secenek: { silent: true, durdurma: true } });
  }
  expect(cagrilar.get("/hardware/command")?.[1]).toEqual({ command: "stop_all_coils", params: {} });
});

it("KRİTİK MT1: köprü isteği POST + JSON başlığı + kimlik başlığıyla gider (boş yöntem / başlık gerçek fetch'te REDDEDİLİR)", async () => {
  mockApiPost.mockResolvedValue(null);
  await performEmergencyStop();
  expect(fetchMock()).toHaveBeenCalledTimes(1);
  const [adres, istek] = fetchMock().mock.calls[0];
  expect(adres).toBe("https://tunnel.example/api/hardware/emergency_stop");
  expect(istek.method).toBe("POST");
  expect(istek.headers).toEqual({ "Content-Type": "application/json", "X-API-Key": "dev-token" });
  expect(istek.signal).toBeDefined();
});
