// Author: mertaygn, cglrgrkn
/**
 * UX-050 (istem 136B G5-AI; AYRI commit, mercek B): AI Pro'da teknik jargon — "plaka, makullik ve görüntü kalitesi engelleri",
 * "Bobin Diagnostiği", "3B konum dönüşümü tezgâhta doğrulanmadı". SONRA: «görüntü denetimlerden geçmezse … yapılmaz» (göz bulgusu R1-16),
 * "Bobin durumu". KALICI KAPI: ai.json TR'de "makullik" / "Diagnosti" geçen değer YOK. "3B konum dönüşümü … doğrulanmadı" 2.4.5
 * #55 (Y805) ile kalktı; istisna yok.
 */
import tr from "@/i18n/tr/ai.json";
import en from "@/i18n/en/ai.json";

function duzlestir(d: Record<string, unknown>, on = ""): [string, string][] {
  return Object.entries(d).flatMap(([k, v]) =>
    v && typeof v === "object" ? duzlestir(v as Record<string, unknown>, `${on}${k}.`) : [[`${on}${k}`, String(v)] as [string, string]],
  );
}

describe("UX-050 — AI Pro jargonu", () => {
  it("TR'de 'makullik' / 'Diagnosti' / 'konum dönüşümü' YOK", () => {
    expect(duzlestir(tr as Record<string, unknown>).filter(([, v]) => /makullik|diagnosti|konum dönüşümü/i.test(v))).toEqual([]);
  });

  it("koşullu kip açıklaması ne olacağını söyler, bobin bölümü 'Bobin durumu' (TR + EN)", () => {
    const t = Object.fromEntries(duzlestir(tr as Record<string, unknown>));
    const e = Object.fromEntries(duzlestir(en as Record<string, unknown>));
    expect(t["kosul.kosulluAciklama"]).toBe("Koşullu (önerilen): görüntü denetimlerden geçmezse analiz ve bobin sürüşü yapılmaz.");
    expect(e["kosul.kosulluAciklama"]).toBe("Conditional (recommended): if the image does not pass the checks, neither the analysis nor the coil drive runs.");
    expect(t["pro.bobinDiagnostigi"]).toBe("Bobin durumu");
    expect(e["pro.bobinDiagnostigi"]).toBe("Coil status");
  });
});
