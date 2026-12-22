// Author: mertaygn, cglrgrkn
/**
 * UX-077 (Y562, LİSTE-243-TAMAM) — uygulamada TEK tarih biçimi: TR "21.12.2026 23:22", EN (en-GB) "21/12/2026 23:22" (iki dilde aynı
 * kalıp, virgülsüz). ÖLÇÜLEN KUSUR (istem 134): dört biçim — 21.12.2026 · 2026-12-21 23:22 (AI Geçmişi) · 21/12/2026 (PDF) · 12-15
 * (Raporlar). Yalnız gün ("2026-12-21") YEREL gün olarak çözülür (UTC'de gece yarısı → +3'te saat UYDURULMAZ, gün kaymaz); çözülemeyen
 * değer HAM kalır (veri gizlenmez); boş → "—". Biçim yereli ETKİN DİLDEN (Y295 `etkinBicimYereli`) — sabit "tr-TR" yok.
 * ⚠️ MUTASYON: yerel sabitlenirse, saat 12'li olursa, yalnız gün UTC çözülürse ya da bozuk değer yutulursa KIRMIZI.
 */
import { act } from "@testing-library/react-native";
import i18n from "i18next";
import { tarihMetni, tarihSaatMetni } from "@/utils/tarihBicimi";

async function dil(d: "tr" | "en") {
  await act(async () => {
    await i18n.changeLanguage(d);
  });
}
afterEach(async () => {
  await dil("tr");
});

describe("UX-077 — tarihSaatMetni / tarihMetni", () => {
  it("KRİTİK: TR 'GG.AA.YYYY SS:DD' — ISO (T), boşluklu SQL biçimi, Date ve epoch ms aynı sonucu verir", () => {
    const yerel = new Date(2026, 11, 21, 23, 22, 5);
    expect(tarihSaatMetni("2026-12-21T23:22:05")).toBe("21.12.2026 23:22");
    expect(tarihSaatMetni("2026-12-21 23:22")).toBe("21.12.2026 23:22");
    expect(tarihSaatMetni(yerel)).toBe("21.12.2026 23:22");
    expect(tarihSaatMetni(yerel.getTime())).toBe("21.12.2026 23:22");
    expect(tarihMetni(yerel)).toBe("21.12.2026");
  });

  it("KRİTİK: EN aynı kalıp, dile göre 'GG/AA/YYYY SS:DD' (virgül YOK, 24 saat)", async () => {
    await dil("en");
    expect(tarihSaatMetni("2026-12-21T09:05:00")).toBe("21/12/2026 09:05");
    expect(tarihSaatMetni(new Date(2026, 11, 21, 21, 5))).toBe("21/12/2026 21:05");
    expect(tarihMetni("2026-12-21")).toBe("21/12/2026");
  });

  it("KRİTİK: yalnız gün YEREL gün — saat uydurulmaz, gün kaymaz", () => {
    expect(tarihSaatMetni("2026-12-21")).toBe("21.12.2026");
    expect(tarihMetni("2026-01-01")).toBe("01.01.2026");
  });

  it("KRİTİK: boş → '—'; çözülemeyen değer HAM kalır (veri gizlenmez); geçersiz Date / sayı → '—'", () => {
    expect(tarihSaatMetni(null)).toBe("—");
    expect(tarihSaatMetni(undefined)).toBe("—");
    expect(tarihSaatMetni("")).toBe("—");
    expect(tarihMetni("  ")).toBe("—");
    expect(tarihSaatMetni("dün")).toBe("dün");
    expect(tarihMetni("2026-13-45")).toBe("2026-13-45");
    expect(tarihSaatMetni("2026-12-21 25:99")).toBe("2026-12-21 25:99"); // biçim tutar ama saat geçersiz → ham
    expect(tarihSaatMetni(Number.NaN)).toBe("—");
    expect(tarihSaatMetni(new Date("x"))).toBe("—");
  });
});

describe("UX-077 — Seans Geçmişi kartı (`seansTarihi`) aynı yardımcıdan", () => {
  it("epoch saniye → yerel 'GG.AA.YYYY SS:DD'; tarih + saat alanları; ikisi de boşsa boş (kart satırı uydurmaz)", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { seansTarihi } = require("@/screens/TreatmentHistoryScreen") as typeof import("@/screens/TreatmentHistoryScreen");
    expect(seansTarihi({ started_epoch: new Date(2026, 11, 21, 23, 22).getTime() / 1000 })).toBe("21.12.2026 23:22");
    expect(seansTarihi({ session_date: "2026-12-21", start_time: "23:22:05" })).toBe("21.12.2026 23:22");
    expect(seansTarihi({ session_date: "2026-12-21" })).toBe("21.12.2026");
    expect(seansTarihi({})).toBe("");
  });
});
