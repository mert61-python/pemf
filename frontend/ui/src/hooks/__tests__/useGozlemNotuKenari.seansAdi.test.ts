// Author: mertaygn, cglrgrkn
/**
 * Gözlem notunun hayvan adı, birbiri ardına kenarsız geçilen seanslarda (INC-A-74 (3) · DA-05). "Önceki hayvan" SON görülen ad değil, o seansın
 * KENDİ hayvanıdır: yeni hayvanın adı canlı görüntüde seans no'sundan ÖNCE görünür.
 */
import { SEANS_ADI_YOK, seansAdiIlerlet } from "@/hooks/useGozlemNotuKenari";

type Durum = { patientName: string; dbSessionId: number | null };
/** Görüntüleri sırayla işler; her adımda nota yazılacak ad. */
const yurut = (adimlar: [string, number | null][]): string[] => {
  let adlar = SEANS_ADI_YOK;
  let onceki: Durum | null = null;
  return adimlar.map(([patientName, dbSessionId]) => {
    const s = seansAdiIlerlet(adlar, onceki, { patientName, dbSessionId });
    adlar = s.adlar;
    onceki = { patientName: s.patientName, dbSessionId };
    return s.patientName;
  });
};

it("KRİTİK SIRA: yeni hayvanın adı no'dan ÖNCE gelir → ad boşalınca da yeni hayvanınki kalır", () => {
  expect(yurut([["Pamuk", 41], ["Boncuk", 41], ["Boncuk", 42], ["", 42]])).toEqual(["Pamuk", "Boncuk", "Boncuk", "Boncuk"]);
});

it("KRİTİK SIRA: iki geçiş üst üste, canlı görüntüde hep ESKİ ad → önceki hayvanın adı üçüncü seansın notunda kalmaz", () => {
  // 42'nin kendi adı hiç görülmedi → 43'e geçerken de "önceki hayvan" Pamuk'tur; ad boşalınca nota Pamuk yazılmaz.
  expect(yurut([["Pamuk", 41], ["Pamuk", 42], ["Pamuk", 43], ["", 43]])).toEqual(["Pamuk", "Pamuk", "Pamuk", ""]);
});
