// Author: mertaygn, cglrgrkn
/**
 * UX-050 (istem 136B G5-AI; AYRI commit, mercek B): AI Pro'da teknik jargon — "plaka, makullik ve görüntü kalitesi engelleri",
 * "Bobin Diagnostiği", "3B konum dönüşümü tezgâhta doğrulanmadı". SONRA (B'nin anahtarları): "akla yatkınlık … denetimleri",
 * "Bobin durumu". KALICI KAPI: ai.json TR'de "makullik" / "Diagnosti" geçen değer YOK. İstisna: kritik `pro.model.*DozOnaylanamaz`
 * (değerini yalnız D değiştirir — "3B konum dönüşümü …" önerisi raporda KRİTİK-ADAY).
 */
import tr from "@/i18n/tr/ai.json";
import en from "@/i18n/en/ai.json";

function duzlestir(d: Record<string, unknown>, on = ""): [string, string][] {
  return Object.entries(d).flatMap(([k, v]) =>
    v && typeof v === "object" ? duzlestir(v as Record<string, unknown>, `${on}${k}.`) : [[`${on}${k}`, String(v)] as [string, string]],
  );
}
const KRITIK = (k: string) => /^pro\.model\.(petri)?[dD]ozOnaylanamaz$/.test(k);

describe("UX-050 — AI Pro jargonu", () => {
  it("TR'de 'makullik' / 'Diagnosti' YOK (kritik doz anahtarları dışında)", () => {
    expect(duzlestir(tr as Record<string, unknown>).filter(([k, v]) => !KRITIK(k) && /makullik|diagnosti/i.test(v))).toEqual([]);
  });

  it("koşullu kip açıklaması 'akla yatkınlık', bobin bölümü 'Bobin durumu' (TR + EN)", () => {
    const t = Object.fromEntries(duzlestir(tr as Record<string, unknown>));
    const e = Object.fromEntries(duzlestir(en as Record<string, unknown>));
    expect(t["kosul.kosulluAciklama"]).toBe("Koşullu (önerilen): plaka, akla yatkınlık ve görüntü kalitesi denetimleri analizi ve bobin sürüşünü durdurur.");
    expect(t["pro.bobinDiagnostigi"]).toBe("📊 Bobin durumu");
    expect(e["pro.bobinDiagnostigi"]).toBe("📊 Coil status");
  });
});
