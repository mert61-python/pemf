/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * TG2e (tasarım s. 40, 118–121, 143) — Geçmiş › Yapay zekâ: geniş ekranda solda güne göre liste, sağda basılan sonucun ayrıntısı (açılışta en yenisi) ya
 * da silinecekler; telefonda ayrıntı satırın altında, süzgeçler tek menüde. Hayvan sahibinde hayvanlar sekmedir, arama yoktur.
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
const mockApiGet = jest.fn();
const mockApiPost = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a), apiPost: (...a: unknown[]) => mockApiPost(...a),
  platformConfirm: jest.fn(async () => true), platformAlert: jest.fn(), authHeaders: () => ({}),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8123/api" } }));
const mockNavigate = jest.fn();
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigateTo: mockNavigate }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => ({ operatorEmail: "a@x.com", operators: [{ email: "A@x.com", display_name: "Deniz Örnek" }] }) }));
let mockMode = "veterinarian";
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockMode, isExpert: mockMode === "veterinarian", isResearcher: mockMode === "researcher" }) }));
const mockDownload = jest.fn();
jest.mock("@/services/downloadFile", () => ({ downloadFileWithAuth: (...a: unknown[]) => mockDownload(...a) }));

import React, { act } from "react";
import { Text } from "react-native";
import i18n from "i18next";
import { AiHistoryScreen } from "@/screens/AiHistoryScreen";
import { ekranEni, Sahne } from "../../context/__tests__/operatorRig";
import { profilSozlugu } from "@/utils/profileTerms";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const row = (id: number, patient: string, extra: object = {}) => ({
  id, created_at: "2026-12-26T17:10:00", mode: mockMode, module_id: "landmark", module_label: "Yüz Ağrısı", patient_name: patient, patient_uuid: `u-${patient}`,
  operator_email: "a@x.com", input_type: "image", result_summary: `sonuç-${id}`, result_detail: {}, confidence: null, review_status: "", ...extra,
});
let s: Sahne;
let rows: object[];
let clock = 0;
const byId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const side = () => byId("gecmis-yapay-zeka-side")?.textContent ?? null;
const listed = () => [...document.querySelectorAll('[data-testid^="ai-satir-"]')].map((e) => Number(e.getAttribute("data-testid")!.slice(9)));
async function open(width = 1280, props: object = {}, height = 800) {
  ekranEni(width, height);
  await s.ciz(<AiHistoryScreen {...props} />);
  await s.bosalt(5);
}
beforeEach(() => {
  s = new Sahne();
  mockMode = "veterinarian";
  rows = [
    row(4, "Boncuk"), row(3, "Mia", { module_id: "cat_sound", module_label: "Kedi Sesi", review_note: "ses kısık" }),
    row(2, "Boncuk", { created_at: "2026-12-25T09:00:00", operator_email: "" }), row(1, "Ayşe", { operator_email: "b@x.com" }),
  ];
  mockApiGet.mockReset().mockImplementation(async (path: string, fallback: unknown) => (path.startsWith("/ai/log?") ? { status: "success", data: rows } : fallback));
  mockApiPost.mockReset().mockResolvedValue({ status: "success" });
  [mockNavigate, mockDownload].forEach((f) => f.mockClear());
  clock = Date.now();
  jest.spyOn(Date, "now").mockImplementation(() => (clock += 1000)); // aynı düğmeye 400 ms içindeki ikinci basış yutulur (`Button`)
});
afterEach(async () => { jest.mocked(Date.now).mockRestore(); await s.sok(); });

it("KRİTİK: geniş ekranda sağda en yeni sonucun ayrıntısı durur; satıra basınca değişir, satır açılıp kapanmaz; hekimin adı yazar", async () => {
  await open();
  expect([side()?.includes("sonuç-4"), side()?.includes("Deniz Örnek"), byId("ai-ac-4")?.getAttribute("aria-current")]).toEqual([true, true, "true"]);
  expect([byId("ai-gun-26.12.2026") !== null, byId("ai-gun-25.12.2026") !== null, listed()]).toEqual([true, true, [4, 3, 2]]);
  await s.testIdTikla("ai-ac-3");
  expect([side()?.includes("sonuç-3"), byId("ai-ac-4")?.getAttribute("aria-current"), byId("ai-satir-3")?.querySelector('[data-testid^="ai-ayrinti"]')]).toEqual([true, null, null]);
  await s.testIdTikla("ai-ac-3");
  expect(side()).toContain("sonuç-3");
});

it("KRİTİK: arama ve modül çipleri iki sütunun da üstünde tam satırdadır (s. 40)", async () => {
  await open();
  const columns = byId("gecmis-yapay-zeka-columns")!;
  const chip = document.querySelector(`[aria-label="${T("ai.gecmis.filtreEtiketi", { label: "Kedi Sesi" })}"]`);
  expect([chip !== null, columns.contains(chip), columns.contains(byId("ai-arama")), columns.contains(byId("ai-gecmis-liste")), columns.contains(byId("gecmis-yapay-zeka-side"))])
    .toEqual([true, false, false, true, true]);
});

it("KRİTİK: sağdaki sonuç süzgeçten çıkınca görünen ilk sonuca geçer; sonuç kalmayınca ayrıntı da kalmaz", async () => {
  await open();
  await s.testIdTikla("ai-ac-3");
  await s.yaz(T("seans.gecmis.araPlaceholder"), "boncuk");
  expect([listed(), side()?.includes("sonuç-4")]).toEqual([[4, 2], true]);
  await s.yaz(T("seans.gecmis.araPlaceholder"), "yok böyle");
  expect([listed(), side(), document.body.textContent?.includes(T("hasta.liste.aramaBos"))]).toEqual([[], null, true]);
});

it("arama sonuçta, notta, tarihte, hekim adında ve kapsamın içinde yapılır; benzer yazılış ayrı başlıkta; sayaç süzgeçli yazar", async () => {
  await open();
  await s.testIdTikla("ai-kapsam-all");
  const find = async (q: string) => { await s.yaz(T("seans.gecmis.araPlaceholder"), q); return listed(); };
  expect([await find("ses kısık"), await find("sonuç-2"), await find("25.12.2026"), await find("deniz örnek"), await find("kedi sesi")]).toEqual([[3], [2], [2], [4, 3], [3]]);
  expect([await find("ayse"), byId("ai-benzer")?.textContent, byId("ai-sayac")?.textContent])
    .toEqual([[1], T("hasta.liste.benzerYazilis"), T("ai.gecmis.kayitSayisiFiltreli", { count: 1 })]);
  expect([await find(""), byId("ai-benzer"), byId("ai-sayac")?.textContent]).toEqual([[4, 3, 2, 1], null, T("ai.gecmis.kayitSayisi", { count: 4 })]);
});

it("KRİTİK: yüklenmemiş kayıt varsa boş arama 'yok' demez", async () => {
  rows = Array.from({ length: 300 }, (_, i) => row(1000 - i, "Mia"));
  await open();
  await s.yaz(T("seans.gecmis.araPlaceholder"), "yok böyle");
  expect(document.body.textContent).toContain(T("seans.gecmis.eslesmeYok"));
  expect(byId("ai-daha-fazla")).not.toBeNull();
}, 30_000);

it("modül çipleri geniş ekranda satırdadır, hasta süzgeci menüde; seçili hasta çip olarak yazar ve kaldırılır", async () => {
  await open();
  await s.tikla(T("ai.gecmis.filtreEtiketi", { label: "Kedi Sesi" }));
  expect([listed(), byId("ai-suzgec-cipi-module")]).toEqual([[3], null]);
  await s.tikla(T("ai.gecmis.filtreEtiketi", { label: T("ai.gecmis.tumu") }));
  await s.testIdTikla("ai-suzgec");
  expect(byId("ai-suzgec-module-Kedi Sesi")).toBeNull();
  await s.tikla(T("ai.gecmis.filtreEtiketi", { label: "Boncuk" }));
  expect([listed(), byId("ai-suzgec-cipi-patient")?.textContent]).toEqual([[4, 2], "Boncuk"]);
  await s.testIdTikla("ai-suzgec-cipi-patient");
  expect(listed()).toEqual([4, 3, 2]);
});

it("KRİTİK: PDF düğmesi o kaydın dosyasını ister ve kaydı sağda açar; kaydedilince 'Klasörü aç' orada durur", async () => {
  mockDownload.mockImplementation((_u: string, name: string, _t: unknown, o: { kaydedildi: (n: string) => void }) => o.kaydedildi(name));
  await open();
  await s.testIdTikla("ai-pdf-3");
  expect([String(mockDownload.mock.calls[0][0]).split("?")[0], mockDownload.mock.calls[0][1]]).toEqual(["http://127.0.0.1:8123/api/ai/log/3/pdf", "PEMF_AI_Mia_3.pdf"]);
  expect([side()?.includes("sonuç-3"), byId("ai-klasoru-ac-3") !== null]).toEqual([true, true]);
});

it("satırdaki ⋮ kaydı siler; yalnız kimliğin kendi kaydı", async () => {
  await open();
  await s.testIdTikla("ai-diger-4");
  await s.tikla(T("ai.gecmis.kaydiSilEtiketi", { ad: "Yüz Ağrısı" }));
  await s.bosalt(5);
  expect(mockApiPost.mock.calls.map((c) => [c[0], c[1]])).toEqual([["/ai/log/delete", { id: 4, operator_email: "a@x.com" }]]);
  expect([listed(), side()?.includes("sonuç-3")]).toEqual([[3, 2], true]);
});

it("KRİTİK: seçim kipinde sağda silineceklerin adı ve tek Sil düğmesi durur; araç satırı ve ayrıntı kalkar", async () => {
  await open();
  await s.testIdTikla("ai-secim-kipi");
  expect([byId("ai-arama"), byId("ai-paylas-4"), byId("ai-secim-cubugu-panel") !== null]).toEqual([null, null, true]);
  await s.testIdTikla("ai-secim-3");
  expect(side()).toContain("Mia · 26.12.2026 17:10");
  mockApiPost.mockResolvedValue({ silinen: [3] });
  expect(document.querySelectorAll('[data-testid="ai-secim-cubugu-sil"]')).toHaveLength(1);
  await s.testIdTikla("ai-secim-cubugu-sil");
  await s.bosalt(5);
  expect(mockApiPost.mock.calls[0][1]).toMatchObject({ ids: [3], operator_email: "a@x.com" });
  expect(listed()).toEqual([4, 2]);
  await s.testIdTikla("ai-secim-cubugu-vazgec");
  expect([byId("ai-arama") !== null, side()?.includes("sonuç-4")]).toEqual([true, true]);
});

it("BG42: hayvan sahibinde silineceklerin listesi analizin günlük adını yazar", async () => {
  mockMode = "pet_owner";
  rows = [row(4, "Boncuk", { module_label: "Ağrı Analizi (FGS)" })];
  await open();
  await s.testIdTikla("ai-suzgec");
  await s.testIdTikla("ai-secim-kipi");
  await s.testIdTikla("ai-secim-4");
  expect(side()).toContain("Ağrı puanıBoncuk · 26.12.2026 17:10");
});

it("telefonda ayrıntı satırın altında açılır; kapsam, hasta ve modül tek menüde, varsayılandan farklısı çip", async () => {
  await open(390, { sections: <Text testID="tabs">Seanslar</Text> });
  expect([side(), byId("tabs") !== null, byId("ai-kapsam-mine"), byId("ai-pdf-4")]).toEqual([null, true, null, null]);
  await s.testIdTikla("ai-ac-4");
  expect(byId("ai-satir-4")?.querySelector('[data-testid="ai-ayrinti-4"]')).not.toBeNull();
  expect(byId("ai-ac-4")?.getAttribute("aria-expanded")).toBe("true");
  await s.testIdTikla("ai-ac-4");
  expect(byId("ai-ayrinti-4")).toBeNull();
  await s.testIdTikla("ai-suzgec");
  await s.testIdTikla("ai-kapsam-all");
  for (const label of ["Mia", "Kedi Sesi"]) {
    await s.testIdTikla("ai-suzgec");
    await s.tikla(T("ai.gecmis.filtreEtiketi", { label }));
  }
  const chips = () => [...document.querySelectorAll('[data-testid^="ai-suzgec-cipi-"]')].map((e) => e.textContent);
  expect([chips(), listed()]).toEqual([[profilSozlugu({}).tumKapsam, "Mia", "Kedi Sesi"], [3]]);
  for (const key of ["scope", "patient", "module"]) await s.testIdTikla(`ai-suzgec-cipi-${key}`);
  expect([chips(), listed()]).toEqual([[], [4, 3, 2]]);
});

it("KRİTİK: hayvan sahibinde arama ve gün başlığı yok, hayvanlar sekme; Seç, Yenile ve modüller ⋮ menüsünde", async () => {
  mockMode = "pet_owner";
  rows = rows.map((r) => ({ ...r, operator_email: "a@x.com" }));
  await open();
  expect([byId("ai-arama"), byId("ai-gun-26.12.2026"), listed()]).toEqual([null, null, [4, 3, 2, 1]]);
  expect([...document.querySelectorAll('[role="tab"]')].map((e) => e.textContent)).toEqual([T("hasta.sozluk.sahip.tumListeCipi"), "Ayşe", "Boncuk", "Mia"]);
  expect([byId("gecmis-yapay-zeka-columns"), byId("ai-gecmis-liste")?.parentElement?.contains(document.querySelector('[role="tablist"]'))]).toEqual([null, true]); // sekmeler listenin sütununda (s. 121)
  await s.tikla(T("ai.gecmis.filtreEtiketi", { label: "Mia" }));
  expect([listed(), byId("ai-suzgec-cipi-patient")]).toEqual([[3], null]); // seçili hayvan sekmede görünür, çip yinelemez
  expect(document.body.textContent).not.toContain(T("ai.gecmis.sahipIpucu")); // geniş ekranda ayrıntı zaten sağda
  await s.testIdTikla("ai-suzgec");
  await s.testIdTikla("ai-yenile");
  await s.bosalt(5);
  expect(mockApiGet.mock.calls.filter((c) => String(c[0]).startsWith("/ai/log?"))).toHaveLength(2);
  await s.testIdTikla("ai-suzgec");
  await s.testIdTikla("ai-secim-kipi");
  expect(byId("ai-gecmisi-sil-satiri")).not.toBeNull();
});

it("hayvan sahibinde dörtten çok hayvan sekmelere sığmaz: menüde ve seçilince çipte; telefonda ne yapılacağı altta yazar", async () => {
  mockMode = "pet_owner";
  rows = ["A", "B", "C", "D", "E"].map((x, i) => row(9 - i, x));
  await open(390);
  expect([document.querySelectorAll('[role="tab"]').length, document.body.textContent?.includes(T("ai.gecmis.sahipIpucu"))]).toEqual([0, true]);
  await s.testIdTikla("ai-suzgec");
  await s.tikla(T("ai.gecmis.filtreEtiketi", { label: "C" }));
  expect([listed(), byId("ai-suzgec-cipi-patient")?.textContent]).toEqual([[7], "C"]);
});

it("yan çevrik telefon (s. 162): kapsam ile modüller süzgeç menüsünde, araç satırında sekme yok; satıra basınca ayrıntı altında açılır", async () => {
  await open(780, {}, 360);
  expect([document.querySelectorAll('[role="tab"]').length, byId("ai-suzgec") !== null, side()]).toEqual([0, true, null]);
  await open(1280);
  expect(document.querySelectorAll('[role="tab"]').length).toBeGreaterThan(0);
});

it("boş geçmiş: ne yapılacağı ve analizi başlatan ekranın düğmesi; Seç yok, Yenile var", async () => {
  rows = [];
  await open();
  expect([side(), byId("ai-secim-kipi"), byId("ai-yenile") !== null, byId("ai-suzgec"), byId("ai-sayac")]).toEqual([null, null, true, null, null]);
  expect(document.body.textContent).toContain(T("ai.gecmis.bos"));
  await s.testIdTikla("ai-gecmis-bos-ac");
  expect(mockNavigate).toHaveBeenCalledWith("ai");
});

it("hayvan sahibinde boş geçmişte ⋮ yalnız Yenile'dir", async () => {
  mockMode = "pet_owner";
  rows = [];
  await open(390);
  await s.testIdTikla("ai-suzgec");
  expect([byId("ai-secim-kipi"), byId("ai-yenile") !== null, document.body.textContent?.includes(T("ai.gecmis.kayitYok", { ekran: T("kabuk.menu.kedim") }))]).toEqual([null, true, true]);
});

it("liste gelene dek satırların yeri durur; okunamazsa iletideki Yenile yeniden okur", async () => {
  let release: (v: unknown) => void = () => undefined;
  mockApiGet.mockImplementationOnce(() => new Promise((r) => { release = r; }));
  await open(390);
  expect(byId("ai-yukleniyor")).not.toBeNull();
  await act(async () => { release({ status: "error", data: [] }); });
  expect(document.body.textContent).toContain(T("ai.gecmis.yuklenemedi"));
  await s.metneTikla(T("ai.gecmis.yenile")); // telefonda araç satırındaki yalnız simgedir
  await s.bosalt(5);
  expect(listed()).toEqual([4, 3, 2]);
});

it("KRİTİK: adı silinmiş eski kayıtta arama ve silinecekler listesi ham işareti yazmaz", async () => {
  rows = [row(9, "[ANONIM]"), row(8, "Boncuk")];
  await open();
  await s.yaz(profilSozlugu({}).gecmisAraYer, "ad silindi");
  expect(listed()).toEqual([9]);
  await s.testIdTikla("ai-secim-kipi");
  await s.testIdTikla("ai-secim-9");
  expect([side()?.includes(T("hasta.kart.adSilindi")), document.body.innerHTML.includes("[ANONIM]")]).toEqual([true, false]);
});
