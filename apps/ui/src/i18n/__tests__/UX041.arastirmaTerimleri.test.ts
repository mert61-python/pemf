// Author: mertaygn, cglrgrkn
/**
 * UX-041 (istem 136B G5-AI; ai.json kolu): araştırma profilinde aynı şeye dört ad — örnek · hasta · numune · denek; "sahipsiz örnek".
 * Karar: tek sözcük "örnek"; "sahipsiz" → "bağlanmadan". KALICI KAPI: yapay zekâ / kalibrasyon kataloğunda (B'nin ai.json'u)
 * "numune" / "denek" / "sahipsiz" geçen değer YOK — istisnalar: `gecmis.*` (D:G5b-4b'nin, geçmiş ekranı) ve kritik
 * `pro.uyari.hastasizGovde*` (değerini yalnız D değiştirir — KRİTİK-ADAY raporda). Kapsam dışı yeni anahtar eklenirse burada KIRMIZI.
 */
import tr from "@/i18n/tr/ai.json";

function duzlestir(d: Record<string, unknown>, on = ""): [string, string][] {
  return Object.entries(d).flatMap(([k, v]) =>
    v && typeof v === "object" ? duzlestir(v as Record<string, unknown>, `${on}${k}.`) : [[`${on}${k}`, String(v)] as [string, string]],
  );
}

const ISTISNA = (k: string) => k.startsWith("gecmis.") || k.startsWith("pro.uyari.hastasizGovde");

describe("UX-041 — araştırma terimleri tek sözcük: 'örnek'", () => {
  it("ai.json (gecmis.* ve kritik hastasizGovde* dışında) 'numune' / 'denek' / 'sahipsiz' içermez", () => {
    const kalan = duzlestir(tr as Record<string, unknown>).filter(([k, v]) => !ISTISNA(k) && /numune|denek|sahipsiz/i.test(v));
    expect(kalan).toEqual([]);
  });

  it("kalibrasyon kartı bölümü 'Örnek ayarları', taban 'Örnek tabanı'", () => {
    const d = Object.fromEntries(duzlestir(tr as Record<string, unknown>));
    expect(d["kalibrasyon.numune.ac"]).toBe("Örnek ayarları ▸");
    expect(d["kalibrasyon.taban.baslik"]).toBe("Örnek tabanı");
    expect(d["pro.onay.hastaSecilmedi"]).toBe("— seçilmedi (hiçbir kayda bağlanmadan kaydedilir)");
  });
});
