// Author: mertaygn, cglrgrkn
/** BG2 — aynı adlı iki hayvan sahibiyle (araştırmada grubuyla) ayrılır; kayıt alanları seçime EKSİKSİZ taşınır (`secilenHasta`). */
import i18n from "i18next";
import { adVeSahip, sahipYazisi, secilenHasta } from "@/utils/patientIdentity";

it("kayıt → seçim: ırk (tasarım s. 22), sahip, yaş, kilo ve veteriner telefonu (BG37) da taşınır; boş / null alan taşınmaz", () => {
  expect(secilenHasta({ id: "p1", name: "Zeytin", species: "Köpek", breed: "Golden Retriever", owner: "Ayşe Deneme", age: 3, weight: "12.5", vet_contact: "0232 555 00 11" })).toEqual({
    id: "p1", name: "Zeytin", species: "Köpek", breed: "Golden Retriever", owner: "Ayşe Deneme", age: "3", weight: "12.5", vetContact: "0232 555 00 11",
  });
  expect(secilenHasta({ id: "p2", name: "Boncuk", species: "", breed: null, owner: null, age: "", weight: null, vet_contact: "" })).toEqual({
    id: "p2", name: "Boncuk", species: undefined, breed: undefined, owner: undefined, age: undefined, weight: undefined,
  });
});

it.each([
  ["veterinarian", "  Ayşe Deneme ", "Sahip: Ayşe Deneme", "Zeytin (Ayşe Deneme)"],
  ["researcher", "Kontrol", "Grup: Kontrol", "Zeytin (Kontrol)"],
  ["pet_owner", "Ayşe Deneme", "", "Zeytin"],
  ["veterinarian", "   ", "", "Zeytin"],
  ["veterinarian", null, "", "Zeytin"],
] as const)("%s · sahip %p → satır %p · cümle %p", (profil, owner, satir, cumle) => {
  expect(sahipYazisi(i18n.t, owner, profil)).toBe(satir);
  expect(adVeSahip("Zeytin", owner, profil)).toBe(cumle);
});
it("ad yoksa parantez de yok", () => expect(adVeSahip("", "Ayşe", "veterinarian")).toBe(""));
