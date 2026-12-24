// Author: mertaygn, cglrgrkn
/** R243 D:G5b-4b UX-013 — Seans Geçmişi'nin tek kullanımlık hasta süzgeci isteği (`utils/gecmisHastaSuzgeci`). */
import { gecmisHastaSuzgeciAl, gecmisHastaSuzgeciIste } from "@/utils/gecmisHastaSuzgeci";

const HASTA = { id: "h1", ad: "Boncuk", adTek: false, kapsam: "all" as const };

describe("UX-013 — tek kullanımlık hasta süzgeci", () => {
  it("KRİTİK: istek BİR KEZ okunur (okununca silinir); kırpılır", () => {
    gecmisHastaSuzgeciIste({ ...HASTA, ad: "  Boncuk " });
    expect(gecmisHastaSuzgeciAl()).toEqual({ id: "h1", ad: "Boncuk", adTek: false, kapsam: "all" });
    expect(gecmisHastaSuzgeciAl()).toBeNull();
  });
  it("KARŞIT: boş ad istek değildir (önceki isteği de siler)", () => {
    gecmisHastaSuzgeciIste({ ...HASTA, ad: "Pamuk" });
    gecmisHastaSuzgeciIste({ ...HASTA, ad: "   " });
    expect(gecmisHastaSuzgeciAl()).toBeNull();
  });
});
