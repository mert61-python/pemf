// Author: mertaygn, cglrgrkn
/**
 * «Çıkış yap» onaylandıktan sonra ekran saniyelerce bir şey söylemiyordu (2.4.6): onaydan çıkış bitene dek «Çıkılıyor…» yazar. Vazgeçilirse hiç
 * yazmaz; çıkış iptal edilirse yazı kalkar. GERÇEK: `useSignOut` + `useTeardownGuard` + toast köprüsü.
 */
const mockConfirm = jest.fn();
const mockAlert = jest.fn();
jest.mock("@/services/apiClient", () => ({ platformAlert: (...a: unknown[]) => mockAlert(...a), platformConfirm: (...a: unknown[]) => mockConfirm(...a) }));
const mockEngel = jest.fn();
jest.mock("@/services/accountHop", () => ({ onaySonrasiEngel: () => mockEngel() }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: { stm: "online", coils: [], activeTreatment: { isActive: false } }, donanimBelirsiz: false }) }));
const mockLogout = jest.fn();
let mockHesaplar = ["a@klinik.com"];
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ hesaplar: mockHesaplar, logout: () => mockLogout() }) }));

import { renderHook } from "@testing-library/react-native";
import "@/i18n";
import { useSignOut } from "@/hooks/useSignOut";
import { setToastHandler } from "@/services/toastBridge";

const sira: string[] = [];
let birak: () => void;
beforeEach(() => {
  sira.length = 0;
  birak = setToastHandler((m) => sira.push(`yaz:${m}`), (m) => sira.push(`kapat:${m}`));
  mockHesaplar = ["a@klinik.com"];
  mockAlert.mockReset();
  mockConfirm.mockReset().mockImplementation(async () => { sira.push("onay"); return true; });
  mockEngel.mockReset().mockImplementation(async () => { sira.push("sor"); return null; });
  mockLogout.mockReset().mockImplementation(async () => { sira.push("cik"); });
});
afterEach(() => birak());
const cik = () => renderHook(() => useSignOut()).result.current();

// İkinci yazı: soru 3 sn sürebilir, yazının kendi süresi biter; çıkış da 3 sn sürerse o arada ekran boş kalırdı.
it.each([[["a@klinik.com"]], [["a@klinik.com", "b@klinik.com"]]])("KRİTİK: onaydan çıkış bitene dek «Çıkılıyor…» yazar, çıkarken yeniden yazar: %j", async (hesaplar) => {
  mockHesaplar = hesaplar;
  await cik();
  expect(sira).toEqual(["onay", "yaz:Çıkılıyor…", "sor", "yaz:Çıkılıyor…", "cik", "kapat:Çıkılıyor…"]);
});

it("vazgeçilirse yazmaz, sormaz, çıkmaz", async () => {
  mockConfirm.mockResolvedValue(false);
  await cik();
  expect(sira).toEqual(["kapat:Çıkılıyor…"]);
});

it("KRİTİK: pencere açıkken seans başladıysa çıkış iptal, yazı kalkar", async () => {
  mockEngel.mockResolvedValue("seans başladı");
  await cik();
  expect(sira).toEqual(["onay", "yaz:Çıkılıyor…", "kapat:Çıkılıyor…"]);
  expect(mockAlert).toHaveBeenCalledWith(expect.any(String), "seans başladı");
  expect(mockLogout).not.toHaveBeenCalled();
});
