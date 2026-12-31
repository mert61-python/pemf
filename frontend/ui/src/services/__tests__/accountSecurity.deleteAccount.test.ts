/**
 * 2.4.5 Y808 · Hesap silme servisi: şifre yeniden sınanır, silme sunucudaki tek işleme bırakılır, sonuç uydurulmaz ("silindi" yalnız
 * sunucu öyle dediyse). Sahte: yalnız `createClient` ve başlatıcı bildirimi; hata sınıfları supabase-js'in kendisidir.
 */
jest.mock("@supabase/supabase-js", () => {
  const actual = jest.requireActual("@supabase/supabase-js");
  const made: any[] = [];
  const next = { signIn: jest.fn(), rpc: jest.fn() };
  const createClient = () => {
    const c = { rpc: made.length === 0 ? jest.fn() : next.rpc, auth: { signInWithPassword: next.signIn, updateUser: jest.fn(), signOut: jest.fn(async () => ({ error: null })) } };
    made.push(c);
    return c;
  };
  return { ...actual, __made: made, __next: next, createClient };
});
jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem: jest.fn(async () => null), setItem: jest.fn(async () => undefined), removeItem: jest.fn(async () => undefined),
}));
jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(async () => null), setItemAsync: jest.fn(async () => undefined), deleteItemAsync: jest.fn(async () => undefined),
}));
const mockForget = jest.fn(async (_e: string) => undefined);
jest.mock("@/services/desktopSession", () => ({ forgetOfflineSignIn: (e: string) => mockForget(e) }));

import i18n from "i18next";
import { AuthApiError, AuthRetryableFetchError } from "@supabase/supabase-js";
import "@/i18n";
import { FIRMA } from "@/config/company";
import { changePassword, deleteAccount, deletionStateText, readDeletionInfo } from "@/services/accountSecurity";

type FakeClient = { rpc: jest.Mock; auth: Record<string, jest.Mock> };
const lib = jest.requireMock("@supabase/supabase-js") as { __made: FakeClient[]; __next: { signIn: jest.Mock; rpc: jest.Mock } };
const main = lib.__made[0];
const { signIn, rpc } = lib.__next;
const verifier = () => lib.__made[1];
const answer = (data: unknown) => ({ data, error: null });
const refusal = (code: string) => ({ data: null, error: { code, message: "ham ileti" } });
/** postgrest-js ağ hatasını fırlatmaz: kodu boş hata döner. */
const noAnswer = { data: null, error: { code: "", message: "TypeError: Failed to fetch" } };
const mayProceed = jest.fn(async () => true);
const remove = () => deleteAccount("a@b.co", " Sifre123 ", mayProceed);
const text = (key: string) => i18n.t(key as never, { eposta: FIRMA.eposta }) as unknown as string;

beforeEach(() => {
  lib.__made.length = 1;
  main.rpc.mockReset();
  main.auth.signOut.mockClear();
  signIn.mockReset().mockResolvedValue({ data: { session: {} }, error: null });
  rpc.mockReset().mockResolvedValue(answer({ status: "deleted" }));
  mayProceed.mockReset().mockResolvedValue(true);
  mockForget.mockClear();
});

it.each([
  ["unavailable", "hesap.sil.hata.yapilamiyor"],
  ["subscription", "hesap.sil.hata.abonelik"],
  ["debt", "hesap.sil.hata.borc"],
  ["offline", "hesap.sil.hata.internet"],
] as const)("silinemiyorsa (%s) nedeni kendi metniyle yazar", (state, key) => {
  expect(deletionStateText(state)).toBe(text(key));
});

it("#Z1: silme şifresi önce yazıldığı gibi, olmazsa boşluksuz sınanır", async () => {
  signIn.mockResolvedValueOnce({ data: { session: null }, error: new AuthApiError("Invalid login credentials", 400, "invalid_credentials") });
  expect(await remove()).toEqual({ deleted: true });
  expect(signIn.mock.calls.map(([a]) => a.password)).toEqual([" Sifre123 ", "Sifre123"]);
});

describe("silinebilir mi", () => {
  it.each([
    ["engel yok", answer({ block: "", credits: 12 }), { state: "ready", credits: 12 }],
    ["jeton bilgisi gelmedi", answer(null), { state: "ready", credits: 0 }],
    ["süren abonelik", answer({ block: "subscription", credits: 3 }), { state: "subscription" }],
    ["borç", answer({ block: "debt", credits: 0 }), { state: "debt" }],
    ["işlev canlıda yok", refusal("PGRST202"), { state: "unavailable" }],
    ["açık oturum yok / süresi dolmuş: engel şifre adımında çıkar", refusal("42501"), { state: "ready", credits: 0 }],
    ["internet yok", noAnswer, { state: "offline" }],
  ])("%s", async (_ad, reply, expected) => {
    main.rpc.mockResolvedValue(reply);
    expect(await readDeletionInfo()).toEqual(expected);
    expect(main.rpc).toHaveBeenCalledWith("account_delete_info");
  });

  it("istemci fırlatırsa da internet yok sayılır", async () => {
    main.rpc.mockRejectedValue(new TypeError("Network request failed"));
    expect(await readDeletionInfo()).toEqual({ state: "offline" });
  });
});

describe("silme", () => {
  it("şifre sınanır → devam onayı → silme; sıra budur ve silmeyi az önce şifreyle açılan oturum yapar", async () => {
    const order: string[] = [];
    signIn.mockImplementation(async () => { order.push("sifre"); return { error: null }; });
    mayProceed.mockImplementation(async () => { order.push("onay"); return true; });
    rpc.mockImplementation(async (name: string) => { order.push(name); return answer({ status: "deleted" }); });
    expect(await remove()).toEqual({ deleted: true });
    expect(order).toEqual(["sifre", "onay", "delete_my_account"]);
    expect(signIn).toHaveBeenCalledWith({ email: "a@b.co", password: " Sifre123 " });
    expect(main.rpc).not.toHaveBeenCalled();
    expect(verifier().auth.signOut).not.toHaveBeenCalled(); // oturum hesapla birlikte gitti
  });

  it("şifre yanlış → kutunun altına yazılır; onay sorulmaz, silme istenmez", async () => {
    signIn.mockResolvedValue({ error: new AuthApiError("Invalid login credentials", 400, "invalid_credentials") });
    expect(await remove()).toEqual({ deleted: false, onPassword: true, error: text("hesap.sil.hata.sifreHatali") });
    expect(mayProceed).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["internet yok", new AuthRetryableFetchError("Load failed", 0), "giris.hata.sunucuyaUlasilamadi"],
    ["tanınmayan ret", new AuthApiError("Database error", 500, "unexpected_failure"), "hesap.sil.hata.silinemedi"],
    ["iletisiz hata", {}, "hesap.sil.hata.silinemedi"],
  ])("şifre sınanamadı (%s) → silme istenmez, nedeni yazar", async (_ad, error, key) => {
    signIn.mockResolvedValue({ error });
    expect(await remove()).toEqual({ deleted: false, error: text(key) });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("seans onayında vazgeçildi → hiçbir şey silinmez, sınama oturumu kapanır", async () => {
    mayProceed.mockResolvedValue(false);
    expect(await remove()).toEqual({ deleted: false });
    expect(rpc).not.toHaveBeenCalled();
    expect(verifier().auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it.each([
    ["abonelik", answer({ status: "subscription" }), { error: "hesap.sil.hata.abonelik" }],
    ["borç", answer({ status: "debt" }), { error: "hesap.sil.hata.borc" }],
    ["onayın süresi doldu", answer({ status: "reauth" }), { onPassword: true, error: "hesap.sil.hata.sureDoldu" }],
    ["tanınmayan yanıt", answer({ status: "?" }), { error: "hesap.sil.hata.silinemedi" }],
    ["boş yanıt", answer(null), { error: "hesap.sil.hata.silinemedi" }],
    ["veritabanı reddi", refusal("P0001"), { error: "hesap.sil.hata.silinemedi" }],
    ["işlev canlıda yok", refusal("PGRST202"), { error: "hesap.sil.hata.yapilamiyor" }],
  ])("sunucu silmedi (%s) → nedeni yazar, ikinci kez istenmez", async (_ad, reply, expected) => {
    rpc.mockResolvedValue(reply);
    expect(await remove()).toEqual({ deleted: false, ...expected, error: text(expected.error) });
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(verifier().auth.signOut).toHaveBeenCalled();
  });

  it("yanıt gelmedi → bir kez daha sorulur; silinmişse 'silindi' denir", async () => {
    rpc.mockResolvedValueOnce(noAnswer);
    expect(await remove()).toEqual({ deleted: true });
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it("ikincisi de yanıtsız → 'silinmiş olabilir', üçüncü kez istenmez", async () => {
    rpc.mockResolvedValue(noAnswer);
    expect(await remove()).toEqual({ deleted: false, error: text("hesap.sil.hata.belirsiz") });
    expect(rpc).toHaveBeenCalledTimes(2);
  });
});

it("şifre değişince başlatıcının internetsiz açma kaydı sildirilir, değişmezse sildirilmez", async () => {
  main.auth.updateUser.mockResolvedValueOnce({ error: new AuthApiError("boom", 500, "unexpected_failure") });
  await changePassword("a@b.co", "Eski1234", "Yeni1234");
  expect(mockForget).not.toHaveBeenCalled();
  main.auth.updateUser.mockResolvedValueOnce({ error: null });
  await changePassword("a@b.co", "Eski1234", "Yeni1234");
  expect(mockForget).toHaveBeenCalledWith("a@b.co");
  main.auth.updateUser.mockResolvedValueOnce({ error: new AuthRetryableFetchError("Load failed", 0) }); // yanıtsız, yeni şifre geçiyor
  await changePassword("a@b.co", "Eski1234", "Yeni1234");
  expect(mockForget).toHaveBeenCalledTimes(2);
});
