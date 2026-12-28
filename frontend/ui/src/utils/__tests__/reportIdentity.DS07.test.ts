// Author: mertaygn, cglrgrkn
/** DS-07 — kayda ve rapora giden adlar: hesaptaki ad, PIN'le seçilen hekim, klinik / kurum; hayvan sahibinde HİÇBİRİ. */
import i18n from "@/i18n";
import { reportClinic, sessionPerson, sessionPersonLine, withReportClinic } from "@/utils/reportIdentity";

const PROFIL = { first_name: "Ada", last_name: "Demir", full_name: "", clinic_name: "  Pati   Kliniği ", institution: "Ankara Üniversitesi" };
afterEach(async () => { await i18n.changeLanguage("tr"); });

it("seansı yapan: tam ad → ad + soyad; PIN'le seçilen hekim öncelikli", () => {
  expect(sessionPerson("veterinarian", PROFIL)).toBe("Ada Demir");
  expect(sessionPerson("veterinarian", { ...PROFIL, full_name: " Ada  Nur Demir " })).toBe("Ada Nur Demir");
  expect(sessionPerson("researcher", PROFIL)).toBe("Ada Demir");
  expect(sessionPerson("veterinarian", PROFIL, { display_name: "Dr. Can" })).toBe("Dr. Can");
  expect(sessionPerson("veterinarian", PROFIL, { display_name: " " })).toBe("Ada Demir");
  expect(sessionPerson("veterinarian", { last_name: "Demir" })).toBe("Demir");
});

it("KRİTİK: hayvan sahibinde ya da profil seçilmemişken ad ve klinik BOŞ (hesap 'Veteriner' diye yazılmaz)", () => {
  for (const mode of ["pet_owner", "", null, undefined]) {
    expect(sessionPerson(mode, PROFIL, { display_name: "Dr. Can" })).toBe("");
    expect(reportClinic(mode, PROFIL)).toBe("");
  }
});

it("klinik adı veterinerde, kurum adı araştırmada; profil yoksa boş", () => {
  expect(reportClinic("veterinarian", PROFIL)).toBe("Pati Kliniği");
  expect(reportClinic("researcher", PROFIL)).toBe("Ankara Üniversitesi");
  expect([sessionPerson("veterinarian"), sessionPerson("veterinarian", null, null), reportClinic("veterinarian", null), reportClinic("researcher")]).toEqual(["", "", "", ""]);
});

it("satır iki dilde ve profile göre; ad yoksa satır yok", async () => {
  expect(sessionPersonLine("veterinarian", "Ada Demir")).toBe("Veteriner: Ada Demir");
  expect(sessionPersonLine("researcher", "Ada Demir")).toBe("Araştırmacı: Ada Demir");
  expect(sessionPersonLine("veterinarian", "")).toBe("");
  await i18n.changeLanguage("en");
  expect(sessionPersonLine("veterinarian", "Ada Demir")).toBe("Veterinarian: Ada Demir");
  expect(sessionPersonLine("researcher", "Ada Demir")).toBe("Researcher: Ada Demir");
});

it("rapor adresi: ad kodlanarak eklenir; ad yoksa adres AYNEN", () => {
  expect(withReportClinic("http://c/api/history/export_pdf?session_ids=1,2", "Pati & Dost Kliniği"))
    .toBe("http://c/api/history/export_pdf?session_ids=1,2&kurum=Pati%20%26%20Dost%20Klini%C4%9Fi");
  expect(withReportClinic("http://c/api/ai/log/7/pdf", "Pati")).toBe("http://c/api/ai/log/7/pdf?kurum=Pati");
  expect(withReportClinic("http://c/api/ai/log/7/pdf", "")).toBe("http://c/api/ai/log/7/pdf");
});
