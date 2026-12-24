// Author: mertaygn, cglrgrkn
/** Bölümlerin ÖRNEK ARAÇLARI — yalnız tanıtım deposuna ve tanıtımın seçimine dokunur (ağ yok); tanıtım kapalıyken etkisiz. */
import { ornekAraclari } from "@/ogretici/ornekAraclar";
import { ORNEK_HASTA_KIMLIGI, tanitimDeposu } from "@/ogretici/tanitimKarti";

const DIL = { ornekHastaAdi: "Pamuk", ornekTur: "Kedi", ornekIrk: "", ornekSahip: "" };
const sec = jest.fn();
const a = ornekAraclari(sec);
beforeAll(() => void tanitimDeposu.seridiBagla());
beforeEach(() => {
  sec.mockClear();
  tanitimDeposu.kapat("kullanici");
  tanitimDeposu.ac(null, DIL);
});

it("hasta: tanıtımda eklenen hastadan sonra da ÖRNEK hasta seçilir", () => {
  a.hastaEkle("Tekir", "Köpek");
  expect(tanitimDeposu.durum().hastalar.map((h) => [h.name, h.species])).toEqual([["Tekir", "Köpek"], ["Pamuk", "Kedi"]]);
  a.hastaSec();
  expect(sec.mock.calls).toEqual([[{ id: ORNEK_HASTA_KIMLIGI, name: "Pamuk", species: "Kedi" }]]);
});

it("seans: örnek hastayla 20 dk; süren seansa dokunmaz; bitince Geçmiş'e düşer, örnek geçmiş onun üstüne EKLENMEZ", () => {
  a.seansBaslat();
  const ilk = tanitimDeposu.durum().seans;
  expect(ilk).toMatchObject({ hastaAdi: "Pamuk", hastaTuru: "Kedi", sureSn: 1200, mod: "Otomatik", frekansHz: 50, yogunlukMt: 1 });
  a.seansBaslat();
  expect(tanitimDeposu.durum().seans).toBe(ilk);
  a.seansBitir();
  a.gecmisEkle();
  expect(tanitimDeposu.durum().seans).toBeNull();
  expect(tanitimDeposu.durum().biten.map((b) => b.session_status)).toEqual(["stopped"]);
});

it("gecmisEkle boş geçmişe bitmiş örnek seans koyar", () => {
  a.gecmisEkle();
  expect(tanitimDeposu.durum().biten.map((b) => b.session_status)).toEqual(["completed"]);
});

it("KRİTİK: tanıtım kapalıyken hiçbir araç hasta seçmez / kayıt üretmez", () => {
  tanitimDeposu.kapat("kullanici");
  a.hastaSec();
  a.seansBaslat();
  a.seansBitir();
  a.gecmisEkle();
  a.hastaEkle("x", "Kedi");
  a.ayarKaydet("x");
  expect(sec).not.toHaveBeenCalled();
  expect(tanitimDeposu.durum()).toMatchObject({ acik: false, seans: null, hastalar: [], biten: [], ayarlar: [] });
});
