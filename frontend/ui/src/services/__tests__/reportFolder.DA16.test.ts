// Author: mertaygn, cglrgrkn
/** DA-16 / BG40: rapor düğmesinin adı işini söyler (telefonda paylaşma penceresi, tarayıcıda dosya); klasör açma sonucu bildirilir. */
jest.mock("@/services/apiClient", () => ({ apiPost: jest.fn() }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
import { Platform } from "react-native";
import i18n from "@/i18n";
import { apiPost } from "@/services/apiClient";
import { emitToast } from "@/services/toastBridge";
import { raporDugmesiEtiketi, raporKlasorunuAc } from "@/services/reportFolder";

afterEach(() => { jest.restoreAllMocks(); jest.clearAllMocks(); });

it("KRİTİK BG40: telefonda 'Veterinere gönder', tarayıcıda 'rapor kaydet'", () => {
  expect(raporDugmesiEtiketi()).toBe("📤 Veterinere gönder");
  jest.replaceProperty(Platform, "OS", "web");
  expect(raporDugmesiEtiketi()).toBe("📄 Veteriner için rapor kaydet");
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
  expect(apiPost).toHaveBeenCalledWith("/history/raporlar_klasoru/ac", {}, null);
  expect(emitToast).toHaveBeenCalledWith((i18n.t as any)(anahtar, deger), tur);
});
