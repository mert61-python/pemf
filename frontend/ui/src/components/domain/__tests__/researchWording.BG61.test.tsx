// Author: mertaygn, cglrgrkn
/**
 * BG61 (kalan) — araştırma profilinde yapay zekâ değerlendirmesi, silme notları ve hazır sensör noktaları klinik diliyle yazılmaz
 * ("Hekim onayladı", "Doğru teşhis", "başka bir hekime ait", petri kabı için "Kedi orta · mide"). Veteriner metinleri AYNEN.
 */
import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";

import { __bayrakTestiAyarla } from "@/i18n/lang";
import { AiReviewControls, reviewEtiketi, ReviewBadge } from "@/components/domain/AiReviewControls";
import { SensorPosForm } from "@/components/domain/SensorPosForm";
import { authHeaders, PROFIL_BASLIGI, setProfilBasligi } from "@/services/apiClient";
import * as scope from "@/utils/patientScope";

const KLINIK = { tr: /hekim|hasta|klinik|teşhis|kedi/i, en: /veterinar|patient|clinic|diagnos|\bcat\b/i };
const dil = async (d: "tr" | "en") => { __bayrakTestiAyarla(d === "en" ? true : null); await act(async () => { await i18n.changeLanguage(d); }); };
const yazilar = (u: ReturnType<typeof render>) => JSON.stringify(u.toJSON());
/** Değerlendirmenin bütün hâlleri: karar yok · üç karar · ret ve düzeltme formu. */
function degerlendirmeMetinleri(): string {
  const parca: string[] = ["approved", "rejected", "corrected"].map(reviewEtiketi);
  for (const status of ["", "approved", "rejected", "corrected"] as const) {
    const u = render(<><ReviewBadge status={status} /><AiReviewControls status={status} onSubmit={() => undefined} /></>);
    parca.push(yazilar(u));
    for (const no of [1, 2]) { // Reddet · Düzelt
      fireEvent.press(u.getAllByRole("button")[no]);
      parca.push(yazilar(u));
      fireEvent.press(u.getAllByRole("button")[0]); // Vazgeç
    }
    u.unmount();
  }
  return parca.join("\n");
}
const silmeMetinleri = () => [scope.yalnizKendiSilmeMetni(), scope.baskaHekimSilmeMetni(), scope.eklemeKimlikIstemiMetni(), scope.kimlikDbOkunamiyorMetni(),
  scope.silinmeyecekNotu(1), scope.silinmeyecekNotu(3), scope.silinmeyecekNotu(1, true), scope.silinmeyecekNotu(3, true)];

afterEach(async () => { setProfilBasligi(null); await dil("tr"); });

it.each(["tr", "en"] as const)("KRİTİK (%s): araştırmada değerlendirme ve silme sözlerinde hekim / hasta / teşhis geçmez", async (d) => {
  await dil(d);
  setProfilBasligi("researcher");
  expect(degerlendirmeMetinleri()).not.toMatch(KLINIK[d]);
  const silme = silmeMetinleri();
  expect(silme.filter((m) => KLINIK[d].test(m))).toEqual([]);
  expect(new Set(silme).size).toBe(8); // hepsi dolu ve ayrı
  expect(scope.kimlikDbArizaMi(scope.kimlikDbOkunamiyorMetni())).toBe(true); // arıza tanıma ön eki korunur
});

it("veteriner ve profil seçilmemişken metinler AYNEN; profil değişince bir sonraki çizimde değişir", async () => {
  for (const p of [null, "veterinarian", "pet_owner"]) {
    setProfilBasligi(p);
    expect(["approved", "rejected", "corrected", "yok"].map(reviewEtiketi)).toEqual(["Hekim onayladı", "Hekim reddetti", "Hekim düzeltti", ""]);
    expect(scope.yalnizKendiSilmeMetni()).toContain("başka bir hekime ait");
    expect(scope.silinmeyecekNotu(2)).toBe("\n\n2 kayıt başka bir hekime ait — SİLİNMEYECEK.");
  }
  setProfilBasligi("researcher");
  expect(["approved", "rejected", "corrected", "yok"].map(reviewEtiketi)).toEqual(["Araştırmacı onayladı", "Araştırmacı reddetti", "Araştırmacı düzeltti", ""]);
  expect(scope.silinmeyecekNotu(2)).toBe("\n\n2 kayıt başka bir araştırmacıya ait — SİLİNMEYECEK.");
  expect(authHeaders()[PROFIL_BASLIGI]).toBe("researcher"); // istek başlığı aynı kaynaktan
});

const NOKTALAR = [
  { ad: { tr: "Kedi orta · Tüm Vücut", en: "Cat orta · Whole body" }, sol_cm: 27, on_cm: 20, yukseklik_cm: 7.25 },
  { ad: { tr: "Kedi orta · Tüm Vücut", en: "" }, sol_cm: 11.6, on_cm: 20, yukseklik_cm: 7.25 },
];
it.each([["tr", "Nokta 2 · sol 11,6 · ön 20 cm"], ["en", "Point 2 · left 11.6 · front 20 cm"]] as const)(
  "KRİTİK (%s): araştırmada hazır sensör noktası yeriyle anılır; aynı söz nota yazılır, ölçüler dolar", async (d, ad) => {
    await dil(d);
    setProfilBasligi("researcher");
    const kaydet = jest.fn(async () => null);
    const u = render(<SensorPosForm hazir={NOKTALAR} onKaydet={kaydet} onVazgec={() => undefined} />);
    expect(yazilar(u)).not.toMatch(KLINIK[d]);
    expect(u.getByTestId("sensor-konumu-hazir-1")).toHaveTextContent(ad);
    fireEvent.press(u.getByTestId("sensor-konumu-hazir-1"));
    await act(async () => { fireEvent.press(u.getAllByRole("button")[2]); });
    expect(kaydet).toHaveBeenCalledWith({ serbest: false, solCm: 11.6, onCm: 20, yukseklikCm: 7.25, notMetni: ad });
  });

it("veterinerde hazır nokta planın adıyla kalır (aynı adlı ikincisi varsa yerini de yazar: OYZ4 FK1)", () => {
  setProfilBasligi("veterinarian");
  const u = render(<SensorPosForm hazir={NOKTALAR.slice(0, 1)} onKaydet={async () => null} onVazgec={() => undefined} />);
  expect(u.getByTestId("sensor-konumu-hazir-0")).toHaveTextContent("Kedi orta · Tüm Vücut");
});
