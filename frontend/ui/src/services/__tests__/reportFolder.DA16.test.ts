// Author: mertaygn, cglrgrkn
/** DA-16 / BG40: rapor düğmesinin adı işini söyler (telefonda paylaşma penceresi, tarayıcıda dosya); klasör açma sonucu bildirilir. */
jest.mock("@/services/apiClient", () => ({ apiPost: jest.fn() }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
import { Platform } from "react-native";
import i18n from "@/i18n";
import { apiPost } from "@/services/apiClient";
import { emitToast } from "@/services/toastBridge";
import { dosyaAdiYazisi, raporDugmesiEtiketi, raporKlasorunuAc } from "@/services/reportFolder";

afterEach(() => { jest.restoreAllMocks(); jest.clearAllMocks(); });

it("KRİTİK BG40: telefonda 'Veterinere gönder', tarayıcıda 'rapor kaydet'", () => {
  expect(raporDugmesiEtiketi()).toBe("Veterinere gönder");
  jest.replaceProperty(Platform, "OS", "web");
  expect(raporDugmesiEtiketi()).toBe("Veteriner için rapor kaydet");
});

it.each([
  [{ status: "success", yol: "C:/R" }, "seans.gecmis.raporKlasoruAcildi", { yol: "C:/R" }, "success"],
  [{ status: "success" }, "seans.gecmis.raporKlasoruAcildi", { yol: "" }, "success"],
  [{ status: "uzak", yol: "C:/R" }, "seans.gecmis.raporKlasoruUzak", { yol: "C:/R" }, "info"],
  [{ status: "uzak" }, "seans.gecmis.raporKlasoruUzak", { yol: "" }, "info"],
  [null, "seans.gecmis.raporKlasoruAcilamadi", {}, "error"],
])("klasör aç %j → bildirim", async (yanit, anahtar, deger, tur) => {
  (apiPost as jest.Mock).mockResolvedValue(yanit);
  await raporKlasorunuAc();
  expect((apiPost as jest.Mock).mock.calls[0].slice(0, 3)).toEqual(["/history/raporlar_klasoru/ac", {}, null]);
  expect(emitToast).toHaveBeenCalledWith((i18n.t as any)(anahtar, deger), tur);
});

it("KRİTİK PC 21: klasör açılamazsa sunucunun nedeni yazar (yeri ve ne yapılacağı); genel kutu ayrıca çıkmaz", async () => {
  const neden = "Raporlar klasörü açılamadı (C:/PEMF Vet/Raporlar) — klasörü dosya gezgininde elle açın.";
  (apiPost as jest.Mock).mockImplementation(async (_u, _g, geri, o) => { o.onHttpError(500, neden); return geri; });
  await raporKlasorunuAc();
  expect((emitToast as jest.Mock).mock.calls).toEqual([[neden, "error"]]);
  expect((apiPost as jest.Mock).mock.calls[0][3].gerekceyiCagiranGosterir).toBe(true);
});

it("klasör açılamaz ve sunucu neden yazmazsa genel cümle çıkar, boş kutu değil", async () => {
  (apiPost as jest.Mock).mockImplementation(async (_u, _g, geri, o) => { o.onHttpError(500, ""); return geri; });
  await raporKlasorunuAc();
  expect((emitToast as jest.Mock).mock.calls).toEqual([[i18n.t("seans.gecmis.raporKlasoruAcilamadi"), "error"]]);
});

it("R2-32: uzun dosya adı tarihin ortasından bölünmez, alt çizgiden bölünür; görünen harfler aynı", () => {
  const ad = "PEMF_Gecmis_2027-01-01_12-47.csv";
  const yazi = dosyaAdiYazisi(ad);
  expect(yazi.split("\u200B")).toEqual(["PEMF_", "Gecmis_", "2027-\u206001-\u206001_", "12-\u206047.csv"]);
  expect(yazi.replace(/[\u200B\u2060]/g, "")).toBe(ad);
});
