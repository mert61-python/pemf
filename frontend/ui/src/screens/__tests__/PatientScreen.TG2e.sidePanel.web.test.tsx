/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * TG2e (tasarım s. 14–17, 81, 82, 118, 119) — geniş ekranda Hastalar iki sütundur: solda liste, sağda seçilen hasta, form ya da silinecekler.
 * Dar pencerede aynı iş kendi penceresinde / tek başınadır (öteki PatientScreen testleri).
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
const mockApiGet = jest.fn();
const mockApiPost = jest.fn(async (..._a: unknown[]) => ({ status: "success" }) as Record<string, unknown>);
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a),
  apiPost: (...a: unknown[]) => mockApiPost(...a),
  platformConfirm: jest.fn(async () => true),
  platformAlert: jest.fn(),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8123/api" } }));
const mockToast = jest.fn();
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: mockToast }) }));
const mockNavigate = jest.fn();
const mockSelect = jest.fn();
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ selectedPatient: null, navigateTo: mockNavigate, setSelectedPatient: mockSelect }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => ({ operatorEmail: "a@x.com", operators: [], kimlikDbOkunamiyor: false }) }));
let mockMode = { userMode: "veterinarian", isExpert: true, isResearcher: false };
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => mockMode }));
let mockLive: Record<string, unknown> = { snapshot: null, wsConnected: true };
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockLive }));
jest.mock("@/services/backendKonumu", () => ({ backendBuMakinede: () => true }));
jest.mock("@/services/desktopSession", () => ({ isDesktopHost: () => true }));

import React from "react";
import i18n from "i18next";
import { PatientScreen } from "@/screens/PatientScreen";
import { Sahne } from "../../context/__tests__/operatorAparati";
import { profilSozlugu } from "@/utils/profilSozlugu";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
type Row = Record<string, string>;
const ROW = (id: string, name: string, more: Row = {}): Row => ({ id, name, species: "Kedi", breed: "Tekir", age: "3", weight: "4.2", owner: "Ayşe", vet_contact: "", owner_email: "", operator_email: "a@x.com", ...more });
const VET = { userMode: "veterinarian", isExpert: true, isResearcher: false };
const OWNER = { userMode: "pet_owner", isExpert: false, isResearcher: false };
const RESEARCH = { userMode: "researcher", isExpert: false, isResearcher: true };

let s: Sahne;
let rows: Row[];
const byId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const text = (id: string) => byId(id)?.textContent ?? "";
const side = () => byId("hastalar-side");
async function open(mode = VET, width = 1280, height = 800) {
  mockMode = mode;
  Object.defineProperty(document.documentElement, "clientWidth", { value: width, configurable: true });
  Object.defineProperty(document.documentElement, "clientHeight", { value: height, configurable: true });
  window.dispatchEvent(new Event("resize"));
  await s.ciz(<PatientScreen />);
  await s.bosalt(5);
}
beforeEach(() => {
  s = new Sahne();
  rows = [ROW("h1", "Mia"), ROW("h2", "Pamuk", { species: "Köpek", breed: "", owner: "" })];
  mockApiGet.mockReset().mockImplementation(async (path: string) => (path === "/patients" ? { status: "success", data: rows } : path.startsWith("/history/") ? [] : null));
  mockApiPost.mockClear();
  mockToast.mockClear();
  mockNavigate.mockClear();
  mockSelect.mockClear();
});
afterEach(async () => { await s.sok(); });

it("KRİTİK: sekmedeki sayı yalnız liste okunduysa yazar: okunamayan listede '(0)' denmez, boş listede denir", async () => {
  const scopes = () => Array.from(document.querySelectorAll('[role="tab"]')).map((e) => e.textContent);
  const terms = profilSozlugu({});
  const names = [terms.benimListe, terms.tumKapsam];
  await open();
  expect(scopes()).toEqual(names.map((x) => `${x} (2)`));
  mockApiGet.mockImplementation(async (path: string) => (path === "/patients" ? { status: "error", data: [] } : null));
  await s.ciz(<></>);
  await open();
  expect(scopes()).toEqual(names);
  mockApiGet.mockImplementation(async (path: string) => (path === "/patients" ? { status: "success", data: [] } : null));
  await s.ciz(<></>);
  await open();
  expect(scopes()).toEqual(names.map((x) => `${x} (0)`));
});

it("KRİTİK: başta sağ sütun boş, hiçbir hasta kendiliğinden seçilmez; satıra basınca sayfası SAĞDA açılır, liste yerinde kalır", async () => {
  await open();
  expect([side(), byId("hasta-sayfasi")]).toEqual([null, null]);
  const list = byId("hasta-liste");
  await s.testIdTikla("hasta-kart-h1");
  expect(side()?.contains(byId("hasta-sayfasi"))).toBe(true);
  expect(document.querySelector('[aria-modal="true"]')).toBeNull();
  expect(byId("hasta-liste")).toBe(list); // liste yeniden kurulmadı (kaydırma yeri korunur)
  expect(byId("hasta-kart-h1")?.getAttribute("aria-current")).toBe("true");
  for (const part of ["Mia", "Kedi · Tekir", "Ayşe", "4,2 kg", "3 yıl", T("hasta.sayfa.seansBaslat")]) expect(text("hasta-sayfasi")).toContain(part);
  await s.testIdTikla("hasta-kart-h2");
  expect(text("hasta-sayfasi")).toContain(T("hasta.kart.belirtilmemis"));
  await s.testIdTikla("hasta-sayfasi-kapat");
  expect(side()).toBeNull();
});

it("son seanslar: tarih solda, frekans ve süre sağda; frekansı yazılmamış kayıtta yalnız süre", async () => {
  const visit = (id: number, more: object) => ({ id, patient_uuid: "h1", patient_name: "Mia", session_date: "2026-12-26", start_time: "14:10:00", session_status: "completed", duration_minutes: 20, ...more });
  mockApiGet.mockImplementation(async (path: string) =>
    (path === "/patients" ? { status: "success", data: rows } : path.startsWith("/history/") ? [visit(9, { frequency_hz: 7.8 }), visit(8, { frequency_hz: null })] : null));
  await open();
  await s.testIdTikla("hasta-kart-h1");
  await s.bosalt(5);
  expect([text("hasta-sayfasi-seans-9"), text("hasta-sayfasi-seans-8")]).toEqual(["26.12.2026 14:107,8 Hz · 20 dk", "26.12.2026 14:1020 dk"]);
});

it("KRİTİK (güvenlik): sürüş sırasında da sağ sütun açılır — ACİL DURDUR'u örten bir pencere değildir", async () => {
  mockLive = { snapshot: { stm: "online", coils: [], activeTreatment: { isActive: true } }, wsConnected: true, donanimBelirsiz: false };
  await open();
  await s.testIdTikla("hasta-kart-h1");
  expect(side()?.contains(byId("hasta-sayfasi"))).toBe(true);
  mockLive = { snapshot: null, wsConnected: true };
});

it("form sağda açılır, liste görünür kalır; açıkken satır basılmaz (yazılanlar kaybolmasın), düzenlenen satır işaretlidir", async () => {
  await open();
  await s.testIdTikla("hasta-kart-h1");
  await s.testIdTikla("hasta-sayfasi-duzenle");
  expect(side()?.contains(byId("hasta-form"))).toBe(true);
  expect(byId("hasta-sayfasi")).toBeNull();
  expect(byId("hasta-kart-h2")?.getAttribute("role")).not.toBe("button");
  await s.testIdTikla("hasta-kart-h2");
  expect((s.etiket(T("hasta.form.adEtiketi")) as HTMLInputElement).value).toBe("Mia");
  await s.metneTikla(T("ayarlar.iptal"));
  expect(text("hasta-sayfasi")).toContain("Mia"); // İptal: hastanın sayfasına dönülür
});

it("KRİTİK: eksik alanda neden kutunun ALTINDA yazar, imleç ona gider, ayrıca bildirim ÇIKMAZ; yazınca hata kalkar", async () => {
  await open();
  await s.metneTikla(T("hasta.sozluk.klinikEkran.yeniKayit"));
  await s.metneTikla(T("ayarlar.kaydet"));
  expect(text("hasta-form")).toContain(T("hasta.form.adEksik"));
  expect(text("hasta-form")).toContain(T("hasta.form.turEksik"));
  expect(document.activeElement).toBe(s.etiket(T("hasta.form.adEtiketi")));
  expect(mockToast).not.toHaveBeenCalled();
  expect(mockApiPost).not.toHaveBeenCalled();
  await s.yaz(T("hasta.form.adEtiketi"), "Boncuk");
  expect(text("hasta-form")).not.toContain(T("hasta.form.adEksik"));
  expect(text("hasta-form")).toContain(T("hasta.form.turEksik"));
});

it("KRİTİK: kaydedilen değişiklik açık sayfada da güncellenir; hasta silinince sayfası kapanır", async () => {
  await open();
  await s.testIdTikla("hasta-kart-h1");
  await s.testIdTikla("hasta-sayfasi-duzenle");
  await s.yaz(T("hasta.form.kiloEtiketi"), "5");
  rows = [ROW("h1", "Mia", { weight: "5" }), rows[1]];
  await s.metneTikla(T("guncelleme.guncelle"));
  expect(text("hasta-sayfasi")).toContain("5 kg");
  rows = [rows[1]];
  await s.testIdTikla("hasta-sayfasi-sil");
  await s.bosalt(5);
  expect(mockApiPost).toHaveBeenCalledWith("/patients/h1/delete", expect.anything(), expect.anything(), expect.anything());
  expect(byId("hasta-sayfasi")).toBeNull();
});

it("KRİTİK: seçim kipinde silinecekler sağda adlarıyla yazar; şeritte ikinci silme düğmesi yok; kip açılınca açık sayfa kapanır", async () => {
  await open();
  await s.testIdTikla("hasta-kart-h1");
  await s.metneTikla(T("hasta.liste.sec"));
  expect(byId("hasta-sayfasi")).toBeNull();
  expect(text("hastalar-side")).toContain(T("kabuk.secim.silmekIcinSecin"));
  await s.testIdTikla("hasta-secim-h1");
  await s.testIdTikla("hasta-secim-h2");
  for (const part of ["Mia", "Kedi · Tekir · Ayşe", "Pamuk", "(2)"]) expect(text("hastalar-side")).toContain(part);
  expect(document.querySelectorAll('[data-testid="hasta-secim-cubugu-sil"]').length).toBe(1);
  await s.testIdTikla("hasta-secim-cubugu-sil");
  await s.bosalt(5);
  expect(mockApiPost).toHaveBeenCalledWith("/patients/delete_bulk", expect.objectContaining({ patient_ids: ["h1", "h2"] }), expect.anything());
});

it("sayı olmayan eski kilo olduğu gibi yazılır", async () => {
  rows = [ROW("h1", "Mia", { weight: "4-5" })];
  await open();
  await s.testIdTikla("hasta-kart-h1");
  expect(text("hasta-sayfasi")).toContain("4-5 kg");
});

it("hayvan sahibi: seans yok, 'Değerlendir' hayvanı seçip Kedim ekranını açar", async () => {
  await open(OWNER);
  await s.testIdTikla("hasta-kart-h1");
  expect(byId("hasta-sayfasi-baslat")).toBeNull();
  expect(byId("hasta-sayfasi-seanslar")).toBeNull();
  await s.testIdTikla("hasta-sayfasi-degerlendir");
  expect(mockSelect).toHaveBeenCalledWith(expect.objectContaining({ id: "h1", name: "Mia" }));
  expect(mockNavigate).toHaveBeenCalledWith("ai");
});

it("araştırma: örneğin türü, hücre hattı, grubu ve notu yazar; 'Deney başlat' ve 'Son deneyler'", async () => {
  rows = [ROW("o1", "Petri-1", { species: "Petri", breed: "HeLa", owner: "Deney grubu", vet_contact: "24 saat", age: "", weight: "" })];
  await open(RESEARCH);
  await s.testIdTikla("hasta-kart-o1");
  for (const part of ["Petri", "HeLa", "Deney grubu", "24 saat", T("hasta.sayfa.sonDeneyler"), T("hasta.sayfa.deneyBaslat")]) expect(text("hasta-sayfasi")).toContain(part);
  await s.testIdTikla("hasta-sayfasi-baslat");
  expect(mockNavigate).toHaveBeenCalledWith("control");
});

it("KRİTİK (telefon genişliği): sütunlar yok; aynı adlı iki hastanın sahibi adın altında yazar, tek adlıda yazmaz", async () => {
  rows = [ROW("h1", "Boncuk"), ROW("h2", "Boncuk", { owner: "Mehmet" }), ROW("h3", "Mia")];
  await open(VET, 390);
  expect(byId("hasta-bilgi-h1")).toBeNull();
  expect(["h1", "h2", "h3"].map((id) => text(`hasta-kart-${id}`))).toEqual(["BoncukKedi · Tekir · Ayşe", "BoncukKedi · Tekir · Mehmet", "MiaKedi · Tekir"]);
  rows = [ROW("h1", "Boncuk"), { id: "h2", name: "Boncuk", species: "Kedi", breed: "Tekir", age: "", weight: "", operator_email: "a@x.com" }]; // sahibi hiç yazılmamış eski kayıt
  await s.ciz(<></>);
  await open(VET, 390);
  expect(text("hasta-kart-h2")).toBe("BoncukKedi · Tekir");
});

it("KRİTİK (yan çevrik telefon, s. 162): liste iki sütun, sıra önce solda sonra sağda; dik telefonda ve benzer kayıtlar ayrı yazılınca tek sütun", async () => {
  const COLUMNS = () => Array.from(byId("hasta-iki-sutun")?.children ?? []).map((c) => Array.from(c.querySelectorAll('[data-testid^="hasta-kart-"]')).map((e) => e.getAttribute("data-testid")));
  rows = [ROW("h1", "Mia"), ROW("h2", "Pamuk"), ROW("h3", "Zeytin"), ROW("h4", "Ada"), ROW("h5", "Boncuk")];
  await open(VET, 780, 360);
  expect(COLUMNS()).toEqual([["hasta-kart-h1", "hasta-kart-h2", "hasta-kart-h3"], ["hasta-kart-h4", "hasta-kart-h5"]]);
  expect([byId("hasta-bilgi-h1"), text("hasta-kart-h3")]).toEqual([null, "ZeytinKedi · Tekir"]); // yarım sütuna sahip / kilo sütunları sığmaz
  await s.testIdTikla("hasta-kart-h3");
  expect(byId("hasta-sayfasi")).not.toBeNull();
  await s.ciz(<></>);
  await open(VET, 390);
  expect([byId("hasta-iki-sutun"), byId("hasta-kart-h3") !== null]).toEqual([null, true]);
  rows = [ROW("h1", "Mia")];
  await s.ciz(<></>);
  await open(VET, 780, 360);
  expect([byId("hasta-iki-sutun"), byId("hasta-kart-h1") !== null]).toEqual([null, true]);
});

it("yan çevrik telefonda aramanın 'benzer' kayıtları kendi başlığıyla ayrı durur: sütunlara bölünmez", async () => {
  rows = [ROW("h1", "Gulya"), ROW("h2", "Gulsum"), ROW("h3", "Gül")];
  await open(VET, 780, 360);
  await s.yaz(T("hasta.liste.araEtiketi"), "gul");
  expect([byId("hasta-iki-sutun"), byId("hasta-kart-h1") !== null, byId("hasta-kart-h3") !== null]).toEqual([null, true, true]);
});

it("telefon: hayvan sahibinde kilo ve yaş, araştırmada grup adın altında; ekleme düğmesi hayvan sahibinde listenin altında", async () => {
  await open(OWNER, 390);
  expect(text("hasta-kart-h1")).toBe("MiaKedi · Tekir · 4,2 kg · 3 yıl");
  expect(byId("hasta-liste")?.textContent).toContain(T("hasta.sozluk.sahip.ekle"));
  await s.ciz(<></>);
  await open(RESEARCH, 390);
  expect(text("hasta-kart-h1")).toBe("MiaKedi · Tekir · Ayşe");
});

it("KRİTİK (telefon): eksik alanda ayrıca bildirim çıkar (kutu ekran dışında kalabilir); tek hata o alanın kendi iletisi", async () => {
  await open(VET, 390);
  await s.tikla(T("hasta.sozluk.klinikEkran.yeniKayit"));
  expect(byId("hasta-liste")).toBeNull(); // form kendi sayfası
  await s.metneTikla(T("ayarlar.kaydet"));
  expect(mockToast).toHaveBeenLastCalledWith(T("hasta.form.doldurun"), "error");
});

it("hiç kayıt yoksa ekranda tek düğme vardır: boş ekranın 'ekle'si", async () => {
  rows = [];
  await open(VET, 390);
  expect(document.querySelectorAll('[role="button"]').length).toBe(1);
  await s.metneTikla(T("hasta.sozluk.klinikEkran.yeniKayit"));
  expect(byId("hasta-form")).not.toBeNull();
  await s.ciz(<></>);
  await open(OWNER, 390);
  expect(document.querySelectorAll('[role="button"]').length).toBe(1);
  await s.metneTikla(T("hasta.sozluk.sahip.ekle"));
  expect(byId("hasta-form")).not.toBeNull();
});
