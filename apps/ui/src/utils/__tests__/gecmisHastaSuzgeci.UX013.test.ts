// Author: mertaygn, cglrgrkn
/** R243 D:G5b-4b UX-013 — Seans Geçmişi'nin tek kullanımlık hasta süzgeci isteği (`utils/gecmisHastaSuzgeci`). */
import { gecmisHastaSuzgeciAl, gecmisHastaSuzgeciIste } from "@/utils/gecmisHastaSuzgeci";

describe("UX-013 — tek kullanımlık hasta süzgeci", () => {
  it("KRİTİK: istek BİR KEZ okunur (okununca silinir); kırpılır", () => {
    gecmisHastaSuzgeciIste("  Boncuk ");
    expect(gecmisHastaSuzgeciAl()).toEqual({ ad: "Boncuk" });
    expect(gecmisHastaSuzgeciAl()).toBeNull();
  });
  it("KARŞIT: boş / null ad istek değildir (önceki isteği de siler)", () => {
    gecmisHastaSuzgeciIste("Pamuk");
    gecmisHastaSuzgeciIste("   ");
    expect(gecmisHastaSuzgeciAl()).toBeNull();
    gecmisHastaSuzgeciIste(null);
    expect(gecmisHastaSuzgeciAl()).toBeNull();
  });
});
