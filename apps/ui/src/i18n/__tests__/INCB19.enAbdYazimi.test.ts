// Author: mertaygn, cglrgrkn
/**
 * INC-B-19 (erken inceleme B:G5b-3a PUI-07 / D1, Y650) — İngilizce yapay zekâ / AI Pro / kalibrasyon metinleri ABD yazımında: aynı onay
 * bloğunda "neighbor" ile "neighbour", kalibrasyon karesinde "grey" duruyordu (INC-B-12 tumor / color'ı düzeltmişti, kalıcı kapı yoktu).
 * KALICI KAPI: B'nin EN `ai.json`'unda (D'nin `gecmis.*` bölümü ve kritik anahtarlar hariç — değerlerini yalnız D değiştirir) İngiliz yazımı
 * YOK. Yeni metin eklenirken de geçerli.
 */
import en from "@/i18n/en/ai.json";

const kritik: { anahtarlar: { yuzey: string; anahtar: string }[] } = require("../../../../../tools/i18n/kritik-anahtarlar.json");

function duzlestir(d: Record<string, unknown>, on = ""): [string, string][] {
  return Object.entries(d).flatMap(([k, v]) =>
    v && typeof v === "object" ? duzlestir(v as Record<string, unknown>, `${on}${k}.`) : [[`${on}${k}`, String(v)] as [string, string]],
  );
}

// INC-B-28 (R4a-8 MET-5): "aluminium" de (kalibrasyon kataloğunda kaçmıştı)
const INGILIZ = /\b(tumour|colour|neighbour|grey|recognis|centre|behaviour|aluminium)/i;

describe("INC-B-19 — EN yapay zekâ metinleri ABD yazımı", () => {
  it("ai.json (gecmis.* ve kritik anahtarlar dışında) İngiliz yazımı içermez", () => {
    const kritikler = new Set(kritik.anahtarlar.filter((a) => a.yuzey === "arayuz").map((a) => a.anahtar));
    const kalan = duzlestir(en as Record<string, unknown>).filter(
      ([k, v]) => !k.startsWith("gecmis.") && !kritikler.has(`ai.${k}`) && INGILIZ.test(v),
    );
    expect(kalan).toEqual([]);
  });

  it("düzeltilen metinler ABD yazımında", () => {
    const d = Object.fromEntries(duzlestir(en as Record<string, unknown>));
    expect(d["pro.onay.odak.odakYok"]).toContain("neighboring wells");
    expect(d["pro.onay.odak.kaynak"]).toContain("nearest neighbor");
    expect(d["kalibrasyon.isaret.kareEtiketi"]).toContain("in gray");
  });
});
