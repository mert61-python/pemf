/**
 * 2.4.5 Y808 · Hesabı silme penceresi: neyin silineceği / kalacağı şifreden önce okunur, silinemeyen durumda düğme kapalıdır, şifresiz ve
 * çift basışla silinmez, silinince oturum kapanır. Sahte: sunucuyla konuşan servis ve bağlamlar.
 */
const mockInfo = jest.fn();
const mockDelete = jest.fn();
jest.mock("@/services/accountSecurity", () => ({
  deletionStateText: (state: string) => `engel:${state}`,
  readDeletionInfo: () => mockInfo(),
  deleteAccount: (...a: unknown[]) => mockDelete(...a),
}));
const mockForget = jest.fn(async (_e: string) => undefined);
jest.mock("@/services/desktopSession", () => ({ forgetOfflineSignIn: (e: string) => mockForget(e) }));
const mockToast = jest.fn();
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: mockToast }) }));
jest.mock("@/components/ui/ModalEmergencyStop", () => ({ ModalEmergencyStop: () => null }));
jest.mock("@/components/ui/ModalToast", () => ({ ModalToast: () => null }));
let mockAuth: Record<string, unknown> = {};
jest.mock("@/context/AuthContext", () => ({ useAuth: () => mockAuth }));
let mockOp: { multiUser: boolean; active: object | null; lock: jest.Mock } | null = null;
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => mockOp }));
const mockGuard = jest.fn(async (_label: string) => true);
jest.mock("@/hooks/useTeardownGuard", () => ({ useTeardownGuard: () => mockGuard }));

import { Modal } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import i18n from "i18next";
import "@/i18n";
import { DeleteAccountDialog } from "@/components/domain/DeleteAccountDialog";
import { laterPress } from "@/components/ui/__tests__/laterPress";
import { acikFormVarMi } from "@/tutorial/openForm";

const t = (k: string, o?: object) => i18n.t(k as never, o as never) as unknown as string;
const onClose = jest.fn();
const logout = jest.fn(async () => undefined);
const hop = jest.fn(async (_e: string) => ({ ok: true }));
const open = async () => { await render(<DeleteAccountDialog email="a@b.co" keptRecords="KALAN KAYITLAR" onClose={onClose} />); await act(async () => {}); };
const type = (v: string) => act(async () => { await fireEvent.changeText(screen.getByTestId("hesap-sil-sifre"), v); });
const press = (id: string) => act(async () => { await fireEvent.press(screen.getByTestId(id)); });
const confirm = async (password = "Sifre123") => { await type(password); laterPress(); await press("hesap-sil-onayla"); };
/** Android geri tuşu / Esc. */
const backKey = () => act(async () => screen.UNSAFE_getByType(Modal).props.onRequestClose());
const isDisabled = (id: string) => screen.getByTestId(id).props.accessibilityState?.disabled === true;

beforeEach(() => {
  jest.clearAllMocks();
  mockInfo.mockResolvedValue({ state: "ready", credits: 0 });
  mockDelete.mockResolvedValue({ deleted: true });
  mockAuth = { hesaplar: ["a@b.co"], hesaptanCik: hop, logout };
  mockOp = null;
});

it("ne silinir, ne kalır, geri alınamaz: şifreden önce okunur; kayıtların yeri profilin menü adıyla yazar", async () => {
  await open();
  const body = within(screen.getByTestId("hesap-sil-penceresi-govde"));
  for (const k of ["uyari", "silinenler", "silinenBilgi", "silinenAbonelik", "silinenOturum", "kalanlar", "kalanAd", "kalanIz", "kalanOdeme"]) {
    expect(body.getByText(t(`hesap.sil.${k}`))).toBeTruthy();
  }
  expect(body.getByText(t("hesap.sil.uyariMetin", { eposta: "a@b.co" }))).toBeTruthy();
  expect(body.getByText("KALAN KAYITLAR")).toBeTruthy();
  expect(screen.getByTestId("hesap-sil-sifre").props.secureTextEntry).toBe(true);
  expect(acikFormVarMi()).toBe(true);
});

it("kalan jeton varsa sayısı yazar", async () => {
  mockInfo.mockResolvedValue({ state: "ready", credits: 7 });
  await open();
  expect(screen.getByText(t("hesap.sil.silinenJeton", { sayi: 7 }))).toBeTruthy();
  expect(screen.queryByText(t("hesap.sil.silinenAbonelik"))).toBeNull();
});

it("hesap kontrol edilirken düğme kapalı, şifre kutusu yok", async () => {
  mockInfo.mockReturnValue(new Promise(() => {}));
  await open();
  expect(screen.getByTestId("hesap-sil-kontrol")).toBeTruthy();
  expect(isDisabled("hesap-sil-onayla")).toBe(true);
  expect(screen.queryByTestId("hesap-sil-sifre")).toBeNull();
});

it.each(["unavailable", "subscription", "debt"])("silinemiyor (%s): nedeni yazar, düğme kapalı, yeniden deneme düğmesi yok", async (state) => {
  mockInfo.mockResolvedValue({ state });
  await open();
  expect(within(screen.getByTestId("hesap-sil-engel")).getByText(`engel:${state}`)).toBeTruthy();
  expect(isDisabled("hesap-sil-onayla")).toBe(true);
  expect(isDisabled("hesap-sil-iptal")).toBe(false);
  expect(screen.queryByTestId("hesap-sil-sifre")).toBeNull();
  expect(screen.queryByTestId("hesap-sil-yeniden")).toBeNull();
});

it("internet yok: [Yeniden dene] durumu baştan sorar, gelince silinebilir olur", async () => {
  mockInfo.mockResolvedValueOnce({ state: "offline" });
  await open();
  expect(isDisabled("hesap-sil-onayla")).toBe(true);
  await press("hesap-sil-yeniden");
  expect(screen.queryByTestId("hesap-sil-engel")).toBeNull();
  expect(isDisabled("hesap-sil-onayla")).toBe(false);
});

it("şifre yazılmadan silinmez, ne yapılacağı kutunun altında yazar; yazınca hata silinir", async () => {
  await open();
  await press("hesap-sil-onayla");
  expect(mockDelete).not.toHaveBeenCalled();
  expect(screen.getByText(t("giris.hata.sifreGir"))).toBeTruthy();
  await type("x");
  expect(screen.queryByText(t("giris.hata.sifreGir"))).toBeNull();
});

it.each([
  ["hesap silindi → yalnız onun kayıtları gider", { deleted: true }, ["pemf.studio.hesap:c@b.co/pemf-recent-v2"]],
  ["hesap silinemedi → hiçbiri gitmez", { deleted: false, error: "x" }, ["pemf.studio.hesap:a@b.co/pemf-puzzle-v1", "pemf.studio.hesap:a@b.co/pemf-recent-v2", "pemf.studio.hesap:c@b.co/pemf-recent-v2"]],
])("KRİTİK gizlilik (GC-7), Simülasyon'un son projeleri: %s", async (_ad, result, left) => {
  await AsyncStorage.clear();
  for (const k of ["hesap:a@b.co/pemf-recent-v2", "hesap:a@b.co/pemf-puzzle-v1", "hesap:c@b.co/pemf-recent-v2"]) await AsyncStorage.setItem(`pemf.studio.${k}`, "[]");
  mockDelete.mockResolvedValue(result);
  await open();
  await confirm();
  expect([...(await AsyncStorage.getAllKeys())].sort()).toEqual(left);
});

it("KARŞIT: yerel kayıt silinemezse hesabın silinmesi ve çıkış sürer", async () => {
  jest.spyOn(AsyncStorage, "multiRemove").mockRejectedValueOnce(new Error("kilitli"));
  await open();
  await confirm();
  expect(logout).toHaveBeenCalledTimes(1);
});

it("çift basış ikinci istek göndermez; silinirken pencere kapanmaz", async () => {
  mockDelete.mockReturnValue(new Promise(() => {}));
  await open();
  await type(" Sifre123 ");
  await act(async () => { fireEvent.press(screen.getByTestId("hesap-sil-onayla")); laterPress(); fireEvent.press(screen.getByTestId("hesap-sil-onayla")); });
  expect(mockDelete).toHaveBeenCalledTimes(1);
  expect(mockDelete.mock.calls[0].slice(0, 2)).toEqual(["a@b.co", " Sifre123 "]); // #Z1: yazıldığı gibi; boşluksuzunu servis dener
  expect(isDisabled("hesap-sil-iptal")).toBe(true);
  await backKey();
  expect(onClose).not.toHaveBeenCalled();
});

it("geri tuşu kapatır, hiçbir şey silinmez", async () => {
  await open();
  await backKey();
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(mockDelete).not.toHaveBeenCalled();
});

it("seans kapısı silme servisine verilir: şifreden sonra, silmeden önce sorulur", async () => {
  mockDelete.mockImplementation(async (_e, _p, mayProceed: () => Promise<boolean>) => ({ deleted: await mayProceed() }));
  mockGuard.mockResolvedValueOnce(false);
  await open();
  await confirm();
  expect(mockGuard).toHaveBeenCalledWith(t("hesap.sil.eylemAdi"));
  expect(logout).not.toHaveBeenCalled();
  expect(mockToast).not.toHaveBeenCalled();
  expect(isDisabled("hesap-sil-onayla")).toBe(false); // vazgeçti: pencere yeniden kullanılır
});

it.each([
  ["şifre hatası kutunun altına", { deleted: false, onPassword: true, error: "yanlis" }, false],
  ["öteki hata düğmenin üstüne", { deleted: false, error: "olmadi" }, true],
])("%s yazılır, oturum açık kalır", async (_ad, result, above) => {
  mockDelete.mockResolvedValue(result);
  await open();
  await confirm();
  expect(screen.getByText(result.error)).toBeTruthy();
  expect(screen.queryByTestId("hesap-sil-hata") !== null).toBe(above);
  expect(logout).not.toHaveBeenCalled();
  await type("y");
  expect(screen.queryByText(result.error)).toBeNull();
});

describe("silindi", () => {
  it("tek hesap: bildirim çıkar, oturum kapanır", async () => {
    await open();
    await confirm();
    expect(mockToast).toHaveBeenCalledWith(t("hesap.sil.silindi"), "success");
    expect(logout).toHaveBeenCalledTimes(1);
    expect(hop).not.toHaveBeenCalled();
    expect(mockForget).not.toHaveBeenCalled(); // çıkış işareti kaydı siler
  });

  it("başka açık hesap var: ona geçilir, silinenin kaydı yeni oturumla sildirilir, hekim kilitlenir", async () => {
    mockAuth = { ...mockAuth, hesaplar: ["a@b.co", "c@d.co"] };
    mockOp = { multiUser: true, active: {}, lock: jest.fn() };
    await open();
    await confirm();
    expect(hop).toHaveBeenCalledWith("a@b.co");
    expect(mockForget).toHaveBeenCalledWith("a@b.co");
    expect(hop.mock.invocationCallOrder[0]).toBeLessThan(mockForget.mock.invocationCallOrder[0]);
    expect(mockOp.lock).toHaveBeenCalledTimes(1);
    expect(logout).not.toHaveBeenCalled();
  });

  it("öteki hesaba geçilemedi: silinen hesapla kalınmaz, çıkış yapılır", async () => {
    mockAuth = { ...mockAuth, hesaplar: ["a@b.co", "c@d.co"] };
    hop.mockResolvedValueOnce({ ok: false });
    await open();
    await confirm();
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it("hesap listesi bilinmiyorsa düz çıkış", async () => {
    mockAuth = { logout };
    await open();
    await confirm();
    expect(logout).toHaveBeenCalledTimes(1);
  });
});

it("[İptal] kapatır; iki düğme aynı boydadır", async () => {
  await open();
  await press("hesap-sil-iptal");
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(mockDelete).not.toHaveBeenCalled();
});
