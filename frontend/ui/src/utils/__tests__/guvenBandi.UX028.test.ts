// Author: mertaygn, cglrgrkn
/** UX-028: güven bandı — sınırlar (%90 / %70), gösterilen yüzdeyle aynı yuvarlama, iki dilde ad. */
import i18n from "i18next";
import { guvenBandi, guvenBandiMetni } from "@/utils/guvenBandi";

describe("guvenBandi", () => {
  it.each([
    [1, "yuksek"], [0.9, "yuksek"], [0.8996, "yuksek"], [0.899, "orta"], [0.7, "orta"], [0.699, "dusuk"], [0, "dusuk"],
  ])("%s → %s", (g, b) => {
    expect(guvenBandi(g)).toBe(b);
  });

  it("ekran adı TR + EN", async () => {
    expect([guvenBandiMetni(0.95), guvenBandiMetni(0.75), guvenBandiMetni(0.2)]).toEqual(["yüksek", "orta", "düşük"]);
    await i18n.changeLanguage("en");
    try {
      expect([guvenBandiMetni(0.95), guvenBandiMetni(0.75), guvenBandiMetni(0.2)]).toEqual(["high", "medium", "low"]);
    } finally {
      await i18n.changeLanguage("tr");
    }
  });
});
