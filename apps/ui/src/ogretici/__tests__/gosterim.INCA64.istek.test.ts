// Author: mertaygn, cglrgrkn
/** INC-A-64 (2) — Gösterim isteği TEK KULLANIMLIK: bir kez alınır; sonraki profil seçimi gösterimi yeniden başlatmaz. */
import { gosterimIste, gosterimIsteginiAl, gosterimiBosalt } from "@/ogretici/gosterim";

it("istek bir kez alınır; boşaltınca bekleyen istek de gider", () => {
  expect(gosterimIsteginiAl()).toBe(false);
  gosterimIste();
  expect([gosterimIsteginiAl(), gosterimIsteginiAl()]).toEqual([true, false]);
  gosterimIste();
  gosterimiBosalt();
  expect(gosterimIsteginiAl()).toBe(false);
});
