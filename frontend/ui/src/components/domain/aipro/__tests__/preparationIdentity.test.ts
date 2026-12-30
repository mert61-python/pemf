// Author: mertaygn, cglrgrkn
/** İNC A-1: süren önizleme, ekranın bıraktığı kimliğin mi. */
import { isPreparationOf, preparationIdentity } from "../preparationIdentity";

const PAMUK = preparationIdentity("veterinarian", { id: "h-1", name: "Pamuk" }, "kedi");
const HASTASIZ = preparationIdentity("researcher", null, "petri");

it.each([
  ["aynı hasta + profil", PAMUK, { patient_id: "h-1", client_mode: "veterinarian" }, "kedi", true],
  ["model bildirilmedi", PAMUK, { patient_id: "h-1", client_mode: "veterinarian" }, undefined, true],
  ["başka hasta", PAMUK, { patient_id: "h-2", client_mode: "veterinarian" }, "kedi", false],
  ["başka profil", PAMUK, { patient_id: "h-1", client_mode: "researcher" }, "kedi", false],
  ["başka model", PAMUK, { patient_id: "h-1", client_mode: "veterinarian" }, "petri", false],
  ["profilini söylemeyen", PAMUK, { patient_id: "h-1" }, "kedi", false],
  ["hasta seçilmeden başlayan", HASTASIZ, { patient_id: "", client_mode: "researcher" }, "petri", true],
  ["kimlik bilinmiyor (null)", PAMUK, null, "kedi", true],
  ["kimlik alanı yok (eski sunucu)", PAMUK, undefined, undefined, true],
  ["kimlik bilinmiyor, model başka", PAMUK, null, "fantom", false],
])("%s", (_ad, kimlik, sahip, model, beklenen) => {
  expect(isPreparationOf(kimlik, sahip, model)).toBe(beklenen);
});
