/**
 * BG8 — Geçmiş araması BÜTÜN geçmişte: sunucuya `q` ile sorulur, yüklenmiş 50 satırla sınırlı değildir; listede "25.12.2026" görünen gün
 * bulunur; yanıt gelmeden "eşleşme yok" denmez; geç gelen eski yanıt yeni aramayı ezmez. BG13 — benzer yazılış ayrı başlık altında.
 */
const mockApiGet = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a), apiPost: jest.fn(async () => ({ status: "success" })),
  platformConfirm: jest.fn(async () => true), platformAlert: jest.fn(), authHeaders: () => ({}),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://192.168.1.5:8000/api" } }));
const mockToast = jest.fn();
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: (...a: unknown[]) => mockToast(...a) }) }));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigateTo: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => ({ operatorEmail: "a@x.com", operators: [] }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", isExpert: true, isResearcher: false }) }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: { coils: [] } }) }));
const mockIndir = jest.fn();
jest.mock("@/services/dosyaIndir", () => ({ downloadFileWithAuth: (...a: unknown[]) => mockIndir(...a) }));
jest.mock("@/components/domain/SessionDetailModal", () => ({ SessionDetailModal: () => null }));

import { act, fireEvent, render, within } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";

import { SEARCH_DELAY_MS, TreatmentHistoryScreen } from "@/screens/TreatmentHistoryScreen";
import { gecmisHastaSuzgeciIste } from "@/utils/gecmisHastaSuzgeci";
import { pdfIndir } from "./gecmisEkraniAparati";

const T = (k: string, o?: Record<string, unknown>) => i18n.t(k as never, o as never) as unknown as string;
type Row = Record<string, unknown> & { id: number };
const row = (id: number, name: string, extra: Record<string, unknown> = {}): Row => ({
  id, patient_name: name, session_date: "2026-12-26", start_time: "10:00:00", session_status: "completed", operator_email: "a@x.com", patient_notes: "", ...extra,
});
const PAGE = 50;
/** 120 seanslık klinik: Boncuk'un 13 seansının 12'si ilk sayfada, biri en eskide (kimliği başka günde). */
const ALL: Row[] = Array.from({ length: 120 }, (_, i) => {
  const id = 120 - i;
  if (id === 3) return row(id, "Boncuk", { session_date: "2026-12-05", patient_uuid: "h1" });
  if (id === 2) return row(id, "Karabaş");
  return row(id, i < 48 && i % 4 === 0 ? "Boncuk" : `Hasta ${id}`, i < 48 && i % 4 === 0 ? { patient_uuid: "h1" } : {});
});
let data: Row[] = ALL;
const urls = (): string[] => mockApiGet.mock.calls.map((c) => String(c[0]));
/** Türkçe harfsiz yazılış ("Ayşe" → "ayse"). */
const plain = (x: string) => x.toLocaleLowerCase("tr").replace(/ı/g, "i").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
/** Sunucunun sözleşmesi: `q` bütün geçmişte (ad / not / tarih; harfsiz yazılış da, aynı listede yeniden eskiye), `cursor`dan eskiler, en çok `limit`. */
function server(url: string): unknown {
  if (url === "/history/statistics") return { total_sessions: data.length };
  const p = new URLSearchParams(url.split("?")[1]);
  const q = plain(p.get("q") ?? "");
  const patient = p.get("patient_uuid");
  const before = p.get("cursor") ? Number(p.get("cursor")) : Infinity;
  return data
    .filter((s) => s.id < before && (patient === null || s.patient_uuid === patient))
    .filter((s) => !q || plain(`${s.patient_name}|${s.patient_notes}`).includes(q) || String(s.session_date).split("-").reverse().join(".").includes(q))
    .slice(0, Number(p.get("limit")));
}
const settle = async (ms = 0) => { await act(async () => { await jest.advanceTimersByTimeAsync(ms); }); };
async function open() {
  const u = render(<TreatmentHistoryScreen />);
  await settle();
  return u;
}
type Screen = Awaited<ReturnType<typeof open>>;
const type = (u: Screen, text: string) => act(async () => { fireEvent.changeText(u.getByTestId("gecmis-arama"), text); });
const search = async (u: Screen, text: string) => { await type(u, text); await settle(SEARCH_DELAY_MS); };
const ids = (u: Screen) => u.queryAllByTestId(/^gecmis-satir-/).map((x) => Number(String(x.props.testID).split("-")[2]));
const count = (u: Screen) => u.queryByTestId("gecmis-sayac")?.props.children;

beforeEach(() => {
  jest.useFakeTimers();
  data = ALL;
  mockIndir.mockReset();
  mockApiGet.mockReset().mockImplementation(async (url: string) => server(url));
});
afterEach(() => jest.useRealTimers());

it("yüklenmemiş sayfadaki seans da bulunur: 13 seansın 13'ü, sayı eksiksiz", async () => {
  const u = await open();
  expect(count(u)).toBe(T("seans.gecmis.gosterilenSeans", { gosterilen: 50, count: 120 }));
  await search(u, "Boncuk");
  expect(ids(u)).toHaveLength(13);
  expect(ids(u)).toContain(3);
  expect(ids(u)).toEqual([...ids(u)].sort((a, b) => b - a)); // yeniden eskiye
  expect(count(u)).toBe(T("seans.gecmis.gosterilenSeans", { gosterilen: 13, count: 120 }));
  expect(u.queryByLabelText(T("seans.gecmis.dahaFazlaEtiket"))).toBeNull(); // eksik yok
  expect(urls().filter((x) => x.includes("q="))).toEqual([`/history/?limit=${PAGE}&q=Boncuk`]);
  await pdfIndir(u);
  expect(String(mockIndir.mock.calls[0][0]).split("session_ids=")[1].split(",")).toHaveLength(13);
});

it("listede yazan tarih bulunur (25.12.2026 biçimi), özel karakter adresi bozmaz", async () => {
  const u = await open();
  await search(u, "05.12.2026");
  expect(ids(u)).toEqual([3]);
  await search(u, "a&b=ş");
  expect(urls().at(-1)).toBe(`/history/?limit=${PAGE}&q=${encodeURIComponent("a&b=ş")}`);
});

it("çok uzun metin sunucunun sınırında (200) kesilir", async () => {
  const u = await open();
  await search(u, "x".repeat(300));
  expect(urls().at(-1)).toBe(`/history/?limit=${PAGE}&q=${"x".repeat(200)}`);
});

it("GEÇ GELEN VERİ: yanıt gelmeden 'yok' ya da sayı yazılmaz; her harfte istek gitmez", async () => {
  let answer: (v: unknown) => void = () => undefined;
  const u = await open();
  mockApiGet.mockClear();
  mockApiGet.mockImplementation((url: string) => (url.includes("q=") ? new Promise((r) => { answer = r; }) : Promise.resolve(server(url))));
  await type(u, "kara");
  await settle(SEARCH_DELAY_MS - 1);
  await type(u, "karabaş");
  await settle(SEARCH_DELAY_MS - 1);
  expect(urls()).toEqual([]); // yazma sürüyor
  expect(u.queryByTestId("gecmis-araniyor")).not.toBeNull(); // istek gitmeden de "yok" denmez
  expect(u.queryByText(T("hasta.liste.aramaBos"))).toBeNull();
  await settle(1);
  expect(urls()).toEqual([`/history/?limit=${PAGE}&q=${encodeURIComponent("karabaş")}`]);
  expect(u.getByTestId("gecmis-araniyor").props.children).toBe(T("seans.gecmis.araniyor"));
  expect(count(u)).toBeUndefined();
  expect(u.queryByText(T("hasta.liste.aramaBos"))).toBeNull();
  await act(async () => { answer(server(urls()[0])); });
  expect(ids(u)).toEqual([2]);
  expect(u.queryByTestId("gecmis-araniyor")).toBeNull();
});

it("eski aramanın geç yanıtı yenisini ezmez", async () => {
  const answers: Record<string, (v: unknown) => void> = {};
  const u = await open();
  mockApiGet.mockImplementation((url: string) => (url.includes("q=") ? new Promise((r) => { answers[url.split("q=")[1]] = r; }) : Promise.resolve(server(url))));
  await search(u, "Boncuk");
  await search(u, "2.12.2025");
  await act(async () => { answers["2.12.2025"]([]); });
  expect(u.getByText(T("hasta.liste.aramaBos"))).toBeTruthy();
  await act(async () => { answers.Boncuk(Array.from({ length: PAGE }, (_, i) => row(900 - i, "Boncuk"))); });
  expect(u.queryByLabelText(T("seans.gecmis.dahaFazlaEtiket"))).toBeNull(); // eski yanıtın "daha var"ı geçersiz
  await type(u, "Boncuk");
  expect(ids(u)).not.toContain(900);
});

it("arama sonucu bir sayfadan çoksa 'Daha fazla' aynı aramayla sürer; ikinci sayfa da gelince düğme kalkar", async () => {
  data = Array.from({ length: 130 }, (_, i) => row(130 - i, i % 2 === 0 ? "Pamuk" : "Mia"));
  const u = await open();
  await search(u, "Pamuk");
  expect(ids(u)).toHaveLength(50);
  await act(async () => { fireEvent.press(u.getByLabelText(T("seans.gecmis.dahaFazlaEtiket"))); });
  expect(urls().at(-1)).toBe(`/history/?limit=${PAGE}&q=Pamuk&cursor=32`);
  expect(ids(u)).toHaveLength(65);
  expect(u.queryByLabelText(T("seans.gecmis.dahaFazlaEtiket"))).toBeNull();
  await search(u, "Mia"); // arama sayfası bitti ≠ bütün geçmiş yüklü → yine sunucuya sorulur
  expect(urls().at(-1)).toBe(`/history/?limit=${PAGE}&q=Mia`);
});

it("arama silinince liste baştan kurulur: arada eksik gün kalmaz", async () => {
  const u = await open();
  await search(u, "Karabaş");
  await search(u, "");
  expect(ids(u)).toEqual(ALL.slice(0, PAGE).map((s) => s.id));
  await act(async () => { fireEvent.press(u.getByLabelText(T("seans.gecmis.dahaFazlaEtiket"))); });
  expect(urls().at(-1)).toBe(`/history/?limit=${PAGE}&cursor=71`);
});

it("'Daha fazla' her basışta sıradaki sayfayı getirir", async () => {
  const u = await open();
  const more = async () => { await settle(500); await act(async () => { fireEvent.press(u.getByLabelText(T("seans.gecmis.dahaFazlaEtiket"))); }); }; // çift basış koruması 400 ms
  await more();
  await more();
  expect(urls().filter((x) => x.includes("cursor="))).toEqual([`/history/?limit=${PAGE}&cursor=71`, `/history/?limit=${PAGE}&cursor=21`]);
  expect(ids(u)).toHaveLength(120);
});

it("KRİTİK: sıradaki sayfa okunamazsa 'Daha fazla' DURUR (liste tamamlanmış gibi görünmez); yeniden basınca kaldığı yerden gelir", async () => {
  const u = await open();
  const more = () => u.queryByLabelText(T("seans.gecmis.dahaFazlaEtiket"));
  const press = async () => { await settle(500); await act(async () => { fireEvent.press(more()!); }); await settle(); };
  mockApiGet.mockResolvedValueOnce(null);
  mockToast.mockClear();
  await press();
  expect([ids(u).length, more() !== null]).toEqual([50, true]);
  expect(mockToast.mock.calls).toEqual([[T("seans.gecmis.yuklenemedi"), "error"]]);
  await press();
  expect(ids(u)).toHaveLength(100);
});

it("arama uçarken 'Daha fazla'ya basılırsa yeni sayfa istenmez", async () => {
  const u = await open();
  let answer: (v: unknown) => void = () => undefined;
  mockApiGet.mockImplementation((url: string) => (url.includes("q=") ? new Promise((r) => { answer = r; }) : Promise.resolve(server(url))));
  await search(u, "Hasta");
  mockApiGet.mockClear();
  await act(async () => { fireEvent.press(u.getByLabelText(T("seans.gecmis.dahaFazlaEtiket"))); });
  expect(urls()).toEqual([]);
  await act(async () => answer(server(`/history/?limit=${PAGE}&q=Hasta`)));
  expect(ids(u)).toHaveLength(50);
});

it("'Daha fazla' uçarken arama yapılırsa geç gelen sayfa aramanın durumunu bozmaz", async () => {
  let answer: (v: unknown) => void = () => undefined;
  const u = await open();
  mockApiGet.mockImplementation((url: string) => (url.includes("cursor=") ? new Promise((r) => { answer = r; }) : Promise.resolve(server(url))));
  await act(async () => { fireEvent.press(u.getByLabelText(T("seans.gecmis.dahaFazlaEtiket"))); });
  await search(u, "Karabaş");
  await act(async () => { answer(ALL.slice(50, 100)); });
  expect(ids(u)).toEqual([2]);
  expect(u.queryByLabelText(T("seans.gecmis.dahaFazlaEtiket"))).toBeNull();
});

it("bütün geçmiş yüklüyse sunucuya sorulmaz (ilk sayfa kısa ya da son sayfa yüklendi)", async () => {
  data = ALL.slice(0, 60);
  const u = await open();
  await act(async () => { fireEvent.press(u.getByLabelText(T("seans.gecmis.dahaFazlaEtiket"))); });
  mockApiGet.mockClear();
  await search(u, "Boncuk");
  expect(ids(u)).toHaveLength(12);
  expect(u.queryByTestId("gecmis-araniyor")).toBeNull();
  expect(urls()).toEqual([]);
});

it("arama okunamazsa söylenir; 'Tekrar dene' listeyi ve aramayı yeniden okur", async () => {
  const u = await open();
  mockApiGet.mockImplementation(async (url: string) => (url.includes("q=") ? null : server(url)));
  await search(u, "Karabaş");
  expect(u.getByText(T("seans.gecmis.yuklenemedi"))).toBeTruthy();
  mockApiGet.mockImplementation(async (url: string) => server(url));
  await act(async () => { fireEvent.press(u.getByText(T("ortak.tekrarDene"))); });
  await settle();
  expect(ids(u)).toEqual([2]);
});

it("KRİTİK SIRA: arama açıkken 'Tekrar dene'den sonra 'Daha fazla' ARAMANIN kaldığı yerden sürer (bütün listeninkinden değil)", async () => {
  const u = await open();
  mockApiGet.mockResolvedValueOnce(null);
  await search(u, "Hasta");
  await act(async () => { fireEvent.press(u.getByText(T("ortak.tekrarDene"))); });
  await settle();
  const lastFound = (server(`/history/?limit=${PAGE}&q=Hasta`) as Row[]).at(-1)!.id;
  expect(lastFound).not.toBe(ALL[PAGE - 1].id);
  await act(async () => { fireEvent.press(u.getByLabelText(T("seans.gecmis.dahaFazlaEtiket"))); });
  await settle();
  expect(urls().at(-1)).toBe(`/history/?limit=${PAGE}&q=Hasta&cursor=${lastFound}`);
});

const patientFilter = (id = "h1") => gecmisHastaSuzgeciIste({ id, ad: "Boncuk", adTek: true, kapsam: "mine" });
const more = (u: Screen) => u.queryByLabelText(T("seans.gecmis.dahaFazlaEtiket"));

it("KRİTİK: hasta süzgeci bütün geçmişte kimlikle sorulur: en eski seans da, adı sonradan değişmiş ESKİ seans da gelir; adla ayrıca sorulur (kimliksiz kayıtlar)", async () => {
  data = ALL.map((s) => (s.id === 5 ? { ...s, patient_name: "Eski Ad", patient_uuid: "h1" } : s)); // ilk sayfada yok, adı da tutmuyor
  patientFilter();
  const u = await open();
  expect(urls().filter((x) => /q=|patient_uuid=/.test(x))).toEqual(["/history/?limit=500&q=Boncuk", "/history/?limit=500&patient_uuid=h1"]);
  expect(ids(u)).toHaveLength(14);
  expect(ids(u)).toEqual(expect.arrayContaining([3, 5]));
  expect(more(u)).toBeNull(); // hastanın bütün seansları ekranda
  await type(u, "05.12.2026"); // süzgeçliyken arama eldeki seanslarda, beklemeden
  expect(ids(u)).toEqual([3]);
  expect(u.queryByTestId("gecmis-araniyor")).toBeNull();
});

it("KRİTİK: serbest aramada ve kimliği bilinmeyen hastada `patient_uuid` hiç gitmez (boş değer sunucuda hatadır); kimlik adreste kaçışlı", async () => {
  const u = await open();
  await search(u, "Boncuk");
  u.unmount();
  patientFilter("");
  (await open()).unmount();
  expect(urls().filter((x) => x.includes("patient_uuid"))).toEqual([]);
  patientFilter("a&b c");
  await open();
  expect(urls().filter((x) => x.includes("patient_uuid"))).toEqual(["/history/?limit=500&patient_uuid=a%26b%20c"]);
});

it("KRİTİK: `patient_uuid` tanımayan eski sunucuda başka hastanın seansı listeye girmez; hastanın kaydı eksik olabilirse 'Daha fazla' durur", async () => {
  data = Array.from({ length: 700 }, (_, i) => row(700 - i, i % 300 === 0 ? "Boncuk" : "Mia", { patient_uuid: i % 300 === 0 ? "h1" : "h2" }));
  mockApiGet.mockImplementation(async (url: string) => server(url.replace(/&patient_uuid=[^&]*/, "")));
  patientFilter();
  const u = await open();
  expect(ids(u)).toEqual([700, 400, 100]);
  expect(more(u)).not.toBeNull();
});

it("KRİTİK: hastanın seansları okunamazsa söylenir, eksik liste tam gibi gösterilmez", async () => {
  mockApiGet.mockImplementation(async (url: string) => (url.includes("patient_uuid=") ? null : server(url)));
  patientFilter();
  const u = await open();
  expect(ids(u)).toEqual([]);
  expect(u.getByText(T("seans.gecmis.yuklenemedi"))).toBeTruthy();
});

it("hasta süzgecinde bütün geçmiş ilk sayfaya sığıyorsa ikinci istek gitmez", async () => {
  data = ALL.slice(0, 20);
  gecmisHastaSuzgeciIste({ id: "h1", ad: "Boncuk", adTek: true, kapsam: "mine" });
  const u = await open();
  expect(ids(u)).toHaveLength(5);
  expect(urls().filter((x) => x.includes("q="))).toEqual([]);
});

it("KRİTİK (BG8 + BG13): 'ayse' yüklenmemiş 'Ayşe'yi de bulur; ilk sayfa yalnız benzer yazılışsa 'yok' denmez, sonraki sayfadaki tam eşleşen ÜSTE gelir", async () => {
  const name = (id: number) => (id === 2 ? "Ayse" : id > 60 ? `Hasta ${id}` : "Ayşe");
  data = Array.from({ length: 120 }, (_, i) => row(120 - i, name(120 - i)));
  const u = await open();
  await search(u, "ayse");
  expect(ids(u)).toEqual(Array.from({ length: PAGE }, (_, i) => 60 - i));
  expect(u.queryByTestId("gecmis-benzer") !== null).toBe(true);
  const more = () => u.queryByLabelText(T("seans.gecmis.dahaFazlaEtiket"));
  expect(more() !== null).toBe(true); // aranacak kayıt kaldığı görünür
  await act(async () => { fireEvent.press(more()!); });
  await settle();
  expect(ids(u)[0]).toBe(2);
  expect(ids(u)).toHaveLength(60);
  expect(more() === null).toBe(true);
});

it("BG13: benzer yazılış tam eşleşenin ALTINDA, kendi başlığıyla; dışa aktarma ikisini de kapsar", async () => {
  data = [row(5, "Şeker"), row(4, "Seker"), row(3, "Pamuk")];
  const u = await open();
  await search(u, "seker");
  expect(ids(u)).toEqual([4, 5]);
  expect(u.getByTestId("gecmis-benzer").props.children).toBe(T("hasta.liste.benzerYazilis"));
  expect(within(u.getAllByTestId(/^gecmis-gun-/)[0]).queryByText("Seker")).toBeTruthy();
  await pdfIndir(u);
  expect(String(mockIndir.mock.calls[0][0])).toMatch(/session_ids=4,5$/);
  await search(u, "şeker");
  expect(ids(u)).toEqual([5, 4]);
  await search(u, "Pamuk");
  expect(u.queryByTestId("gecmis-benzer")).toBeNull();
});
