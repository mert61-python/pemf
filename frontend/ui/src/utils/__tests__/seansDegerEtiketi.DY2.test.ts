// Author: mertaygn, cglrgrkn
/**
 * DY-2 (R243 D:G2a; istem 135 DY1 / DY2): ACİL DURDUR'la kesilen seansın NEDENİ geçmiş kartında ve seans detayında —
 * backend `session_parameters.durdurma_nedeni` (`api_server.ACIL_DURDURMA_NEDENLERI`, PDF / CSV `seans_durum.DURDURMA_NEDENLERI` ile AYNI
 * kodlar). "Acil Durduruldu (kart bağlantısı koptu)" · "(kart güvenlik zaman aşımı)" · "(operatör)"; bilinmeyen kod eklenmez.
 * ⚠️ Beklenen metinler BURADA sabittir (katalog değeri değişirse test kırmızı).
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

const t = i18n.t;

describe("DY-2 ACİL DURDUR kesinti nedeni", () => {
  it("TR: üç neden durum etiketine eklenir", async () => {
    await dilSec("tr", depo);
    expect(nedenliDurum(t, "Acil Durduruldu", "kart_koptu")).toBe("Acil Durduruldu (kart bağlantısı koptu)");
    expect(nedenliDurum(t, "Acil Durduruldu", "kart_zaman_asimi")).toBe("Acil Durduruldu (kart güvenlik zaman aşımı)");
    expect(nedenliDurum(t, "Acil Durduruldu", "operator_acil")).toBe("Acil Durduruldu (operatör)");
    expect(nedenliDurum(t, "Acil Durduruldu", "kart_reddetti")).toBe("Acil Durduruldu (kart reddetti)"); // BG67
    expect(nedenliDurum(t, "Acil Durduruldu", "cikista")).toBe("Acil Durduruldu (çıkışta)"); // BG91
    expect(nedenliDurum(t, "Durduruldu", "olcum_yavas")).toBe("Durduruldu (konum ölçümü çok uzun sürdü)"); // Y782
  });

  it("EN: aynı kodlar İngilizce", async () => {
    __bayrakTestiAyarla(true);
    await dilSec("en", depo);
    expect(nedenliDurum(t, "Emergency Stopped", "kart_koptu")).toBe("Emergency Stopped (board connection lost)");
    expect(nedenliDurum(t, "Emergency Stopped", "kart_zaman_asimi")).toBe("Emergency Stopped (board safety timeout)");
    expect(nedenliDurum(t, "Emergency Stopped", "operator_acil")).toBe("Emergency Stopped (operator)");
    expect(nedenliDurum(t, "Emergency Stopped", "kart_reddetti")).toBe("Emergency Stopped (rejected by the board)");
    expect(nedenliDurum(t, "Emergency Stopped", "cikista")).toBe("Emergency Stopped (on exit)");
    expect(nedenliDurum(t, "Stopped", "olcum_yavas")).toBe("Stopped (position measurement took too long)");
  });

  it("KARŞIT: bilinmeyen / boş neden eklenmez", async () => {
    await dilSec("tr", depo);
    expect(nedenliDurum(t, "Acil Durduruldu", "uydurma")).toBe("Acil Durduruldu");
    expect(nedenliDurum(t, "Acil Durduruldu", null)).toBe("Acil Durduruldu");
  });
});
