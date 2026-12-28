// Author: mertaygn, cglrgrkn
/** INC-D-69 (1) — seans ↔ hasta eşlemesi: kimlik varsa YALNIZ kimlik; kimliksiz eski kayıt ancak ad TEKSE hastanın (`utils/sessionPatient`). */
import { adTekMi, seansHastaEslesmesi } from "@/utils/sessionPatient";

const H = { id: "h1", ad: "İpek", adTek: true };

describe("seansHastaEslesmesi", () => {
  it.each([
    ["kimlik aynı, ad değişmiş", { patient_uuid: "h1", patient_name: "Eski ad" }, H, "evet"],
    ["kimlik farklı, ad aynı", { patient_uuid: "h2", patient_name: "İpek" }, H, "hayir"],
    ["seans kimliksiz, ad aynı (TR harf / boşluk katlanır) ve tek", { patient_uuid: null, patient_name: "ipek" }, H, "evet"],
    ["seans kimliksiz, ad aynı ama adaş var", { patient_uuid: "  ", patient_name: "İpek" }, { ...H, adTek: false }, "belirsiz"],
    ["seans kimliksiz, ad başka", { patient_name: "Mia" }, { ...H, adTek: false }, "hayir"],
    ["hasta kimliksiz (eski kayıt), ad tek", { patient_uuid: "h9", patient_name: "İpek" }, { ad: "İpek", adTek: true }, "evet"],
    ["hasta kimliksiz, adaş var", { patient_uuid: "h9", patient_name: "İpek" }, { id: null, ad: "İpek", adTek: false }, "belirsiz"],
  ])("KRİTİK: %s → %s", (_ad, seans, hasta, beklenen) => {
    expect(seansHastaEslesmesi(seans, hasta)).toBe(beklenen);
  });
});

// INC-B-45 (1) (Y723 · R4a-18 VG-2): silinmiş yinelenen kartın seansı "hayir" sayılıp sessizce düşüyordu.
describe("INC-B-45 (1) — seansın kimliği artık KAYITLI DEĞİLSE", () => {
  const KAYITLI = { ...H, kayitliKimlikler: ["h1", "h2", null, undefined] };
  it.each([
    ["silinmiş kart, ad aynı → sayıya girer (başka hayvana YAZILMAZ: 'evet' değil)", { patient_uuid: "silinmis", patient_name: "ipek " }, KAYITLI, "belirsiz"],
    ["silinmiş kart, ad başka", { patient_uuid: "silinmis", patient_name: "Mia" }, KAYITLI, "hayir"],
    ["KAYITLI adaş (A-62): onun seansı sayılmaz", { patient_uuid: " h2 ", patient_name: "İpek" }, KAYITLI, "hayir"],
    ["kimliği aynı olan hastanındır", { patient_uuid: "h1", patient_name: "İpek" }, KAYITLI, "evet"],
    ["liste verilmediyse silindiği iddia edilmez", { patient_uuid: "silinmis", patient_name: "İpek" }, H, "hayir"],
  ])("KRİTİK: %s", (_ad, seans, hasta, beklenen) => {
    expect(seansHastaEslesmesi(seans, hasta)).toBe(beklenen);
  });
});

it("adTekMi: adaş (harf duyarsız) → false; tek ya da listede yok → true", () => {
  const liste = [{ name: "İpek" }, { name: "ipek" }, { name: "Mia" }, { name: null }];
  expect(adTekMi(liste, "İPEK")).toBe(false);
  expect(adTekMi(liste, "Mia")).toBe(true);
  expect(adTekMi(liste, "Zeytin")).toBe(true);
});

it("KRİTİK (INC-D-70 DG-7): adın kenar boşluğu (telefon klavyesi) eski seansı hastasından KOPARMAZ; iki yönde de", () => {
  const seans = { patient_uuid: null, patient_name: "Boncuk " };
  expect(seansHastaEslesmesi(seans, { id: "h1", ad: "Boncuk", adTek: true })).toBe("evet");
  expect(seansHastaEslesmesi({ ...seans, patient_name: "Boncuk" }, { id: "h1", ad: " boncuk ", adTek: true })).toBe("evet");
  expect(seansHastaEslesmesi(seans, { id: "h1", ad: "Bon cuk", adTek: true })).toBe("hayir"); // iç boşluk ayrı addır
  expect(adTekMi([{ name: "Boncuk " }, { name: "Boncuk" }], "Boncuk")).toBe(false); // iki adaş: belirsiz → tahmin edilmez
});
