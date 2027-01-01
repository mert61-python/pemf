// Author: mertaygn, cglrgrkn
/**
 * BG81 — istem dışı biten oturumda tutulan hasta formu: yalnız yazan hesabın o profildeki oturumunda, bir kez verilir. Ekran akışı
 * `src/__tests__/sessionEnd.BG81.formKept.test.tsx`'te; burada saklama kuralının kendisi ölçülür.
 */
import { dropHeldForm, hasHeldForm, holdFormOnLeave, holdOpenForm, keepHeldFormFor, registerOpenForm, takeHeldForm, type PatientFormDraft } from "@/utils/heldPatientForm";

const draft = (ad: string): PatientFormDraft => ({ identity: "a@x.com", key: {}, editingId: null, form: { name: ad }, baseline: {}, ageUnit: "yil", otherSpecies: false });
const hold = (d: PatientFormDraft, account = "a@x.com") => {
  const release = registerOpenForm(() => ({ profile: "veterinarian", draft: d }));
  holdOpenForm(account);
  release();
};

beforeEach(() => dropHeldForm());

it("KRİTİK: form yalnız yazan hesaba ve yazıldığı profile verilir", () => {
  const d = draft("Mia");
  hold(d);
  for (const [account, profile] of [["b@x.com", "veterinarian"], [undefined, "veterinarian"], ["a@x.com", "pet_owner"]] as const) {
    expect(hasHeldForm(account, profile)).toBe(false);
    expect(takeHeldForm(account, profile)).toBeNull();
  }
  expect(takeHeldForm("a@x.com", "veterinarian")).toBe(d); // reddedilen istek formu silmez
});

it("KRİTİK: form bir kez verilir", () => {
  hold(draft("Mia"));
  expect(takeHeldForm("a@x.com", "veterinarian")).not.toBeNull();
  expect(hasHeldForm("a@x.com", "veterinarian")).toBe(false);
  expect(takeHeldForm("a@x.com", "veterinarian")).toBeNull();
});

it("e-posta büyük harfle ya da boşlukla yazılsa da aynı hesaptır", () => {
  hold(draft("Mia"), " A@X.com ");
  keepHeldFormFor("a@x.com");
  expect(hasHeldForm("a@X.COM", "veterinarian")).toBe(true);
  keepHeldFormFor("b@x.com");
  expect(hasHeldForm("a@x.com", "veterinarian")).toBe(false);
});

it("kaydı tamamlanan form silinir; başka bir formun kaydı tutulan formu silmez", () => {
  const d = draft("Mia");
  hold(d);
  dropHeldForm({});
  expect(hasHeldForm("a@x.com", "veterinarian")).toBe(true);
  dropHeldForm(d.key);
  expect(hasHeldForm("a@x.com", "veterinarian")).toBe(false);
});

it("KRİTİK SIRA: yeni ekran kaydolduktan SONRA kapanan eski ekran, yeni ekranın formunu saklanamaz yapmaz", () => {
  const eski = registerOpenForm(() => ({ profile: "veterinarian", draft: draft("Eski") }));
  const d = draft("Yeni");
  const yeni = registerOpenForm(() => ({ profile: "veterinarian", draft: d }));
  eski();
  holdOpenForm("a@x.com");
  expect(takeHeldForm("a@x.com", "veterinarian")).toBe(d);
  yeni();
  holdOpenForm("a@x.com"); // açık form kalmadı
  expect(hasHeldForm("a@x.com", "veterinarian")).toBe(false);
});

it.each([
  ["6 aylık kayıt açıldı, dokunulmadı", { age: "6" }, "0.5", "ay", false],
  ["ay 7 yapıldı", { age: "7" }, "0.5", "ay", true],
  ["yaş silindi", { age: "" }, "0.5", "ay", true],
  ["birim yıla çevrildi", { age: "6" }, "0.5", "yil", true],
  ["yaşsız kayıtta yalnız birime basıldı", { age: "" }, "", "ay", false],
  ["3 yaş, 36 ay diye yazıldı", { age: "36" }, "3", "ay", false],
  ["3 yaş, dokunulmadı", { age: "3" }, "3", "yil", false],
] as const)("KRİTİK YE-1: düzenlemede yalnız değişen form tutulur — %s", (_name, form, age, ageUnit, held) => {
  keepHeldFormFor("a@x.com");
  const release = registerOpenForm(() => ({ profile: "veterinarian", draft: { ...draft("Mia"), editingId: "h1", form: { name: "Mia", ...form }, baseline: { name: "Mia", age }, ageUnit } }));
  holdFormOnLeave("a@x.com");
  release();
  expect(hasHeldForm("a@x.com", "veterinarian")).toBe(held);
});
