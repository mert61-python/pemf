// Author: mertaygn, cglrgrkn
/**
 * SHP-21 (R243 D:G2a · Y554): uykudan / donmadan sonra kartın ölü-adamıyla kesilen seans geçmişte ve detayda "Acil Durduruldu (bilgisayar
 * uykuya geçti / yanıt vermedi)" — backend `durdurma_nedeni = "uyku"` (`api_server.ACIL_DURDURMA_NEDENLERI["stm_watchdog_uyku"]`,
 * PDF / CSV `seans_durum.DURDURMA_NEDENLERI` ile AYNI kod). ⚠️ Beklenen metinler BURADA sabittir (katalog değeri değişirse test kırmızı).
 */
import i18n from "i18next";

import { __bayrakTestiAyarla } from "@/i18n/dil";
import { dilSec } from "@/i18n";
import { nedenliDurum } from "@/utils/seansDegerEtiketi";

const depo = { setItem: async () => undefined };

afterEach(async () => {
  __bayrakTestiAyarla(null);
  await dilSec("tr", depo);
});

const t = ((k: string, o?: Record<string, unknown>) => i18n.t(k, o)) as never;

describe("SHP-21 uyku kesintisi nedeni", () => {
  it("TR", async () => {
    await dilSec("tr", depo);
    expect(nedenliDurum(t, "Acil Durduruldu", "uyku")).toBe("Acil Durduruldu (bilgisayar uykuya geçti / yanıt vermedi)");
  });

  it("EN", async () => {
    __bayrakTestiAyarla(true);
    await dilSec("en", depo);
    expect(nedenliDurum(t, "Emergency Stopped", "uyku")).toBe(
      "Emergency Stopped (computer went to sleep / stopped responding)",
    );
  });
});
