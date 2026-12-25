// Author: mertaygn, cglrgrkn
/** R243 D:G5b-4b UX-013 — Seans Geçmişi'nin tek kullanımlık hasta süzgeci isteği (`utils/gecmisHastaSuzgeci`). */
import { gecmisHastaSuzgeciIste, gecmisHastaSuzgeciOku, gecmisHastaSuzgeciTemizle } from "@/utils/gecmisHastaSuzgeci";

const HASTA = { id: "h1", ad: "Boncuk", adTek: false, kapsam: "all" as const };

describe("UX-013 — tek kullanımlık hasta süzgeci", () => {
  it("KRİTİK: istek kırpılır; OKUMA silmez (çizim yinelenebilir — INC-D-73 (4)), temizleme siler", () => {
    gecmisHastaSuzgeciIste({ ...HASTA, ad: "  Boncuk " });
    expect(gecmisHastaSuzgeciOku()).toEqual({ id: "h1", ad: "Boncuk", adTek: false, kapsam: "all" });
    expect(gecmisHastaSuzgeciOku()?.ad).toBe("Boncuk");
    gecmisHastaSuzgeciTemizle();
    expect(gecmisHastaSuzgeciOku()).toBeNull();
  });
  it("KARŞIT: boş ad istek değildir (önceki isteği de siler)", () => {
    gecmisHastaSuzgeciIste({ ...HASTA, ad: "Pamuk" });
    gecmisHastaSuzgeciIste({ ...HASTA, ad: "   " });
    expect(gecmisHastaSuzgeciOku()).toBeNull();
  });
});
