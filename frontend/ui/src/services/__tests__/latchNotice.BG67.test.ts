// Author: mertaygn, cglrgrkn
/** BG67 — başlatma kilit yüzünden olmadıysa pencere banttaki nedeni ve yapılacağı söyler; kilit yoksa / okunamazsa null. */
const mockGet = jest.fn();
jest.mock("@/services/apiClient", () => ({ apiGet: (...a: unknown[]) => mockGet(...a), apiPost: jest.fn(), platformAlert: jest.fn(), platformConfirm: jest.fn() }));

import i18n from "i18next";
import { latchNotice } from "@/services/latchNotice";

const RED = { aktif: true, neden: "stm_komut_reddi", eylem: "Çift yönlü kipte duty en fazla %50 olabilir.", eylemSifirlaSoyler: false };
afterEach(async () => { await i18n.changeLanguage("tr"); });

it("KRİTİK: kart sürüşü reddettiyse neden + eylem + kilidi açma adımı", async () => {
  mockGet.mockResolvedValue({ estopMandali: RED });
  await expect(latchNotice()).resolves.toEqual({
    title: "ACİL DURDUR KİLİTLİ — yeni başlatma kapalı",
    body: "Neden: kart komutları reddetti. Çift yönlü kipte duty en fazla %50 olabilir. Bobinlerin durduğunu cihazda kontrol edin. "
      + "Yeniden başlatmak için önce \"Kilidi aç\"a basın; kilidi açmak bobinleri başlatmaz. Kilit yalnız yeni başlatmayı kapatır, ACİL DURDUR çalışmaya devam eder.",
  });
  expect(mockGet).toHaveBeenCalledWith("/dashboard-snapshot", null, { silent: true, timeoutMs: 1500 });
});

it("çıkışta kurulan kilidin nedeni adıyla yazar (BG91), İngilizcede de", async () => {
  mockGet.mockResolvedValue({ estopMandali: { aktif: true, neden: "cikista_durdurma" } });
  expect((await latchNotice())?.body).toContain("Neden: çıkışta durduruldu. Bobinlerin");
  await i18n.changeLanguage("en");
  expect((await latchNotice())?.body).toContain("stopped on exit");
});

it.each([["kilit yok", { estopMandali: { aktif: false, neden: "manual" } }], ["eski sunucu", {}], ["okunamadı", null]])("%s → null", async (_ad, y) => {
  mockGet.mockResolvedValue(y);
  await expect(latchNotice()).resolves.toBeNull();
});
