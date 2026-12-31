/**
 * 2.4.5 #39 · Şifre değiştirme: mevcut şifre GERÇEKTEN sınanır, yeni şifreyi açık oturum yazar, yanıt gelmezse sonuç uydurulmaz.
 * Sahte: yalnız `createClient` (iki istemci: açık oturum + tek kullanımlık sınama); hata sınıfları supabase-js'in kendisidir.
 */
jest.mock("@supabase/supabase-js", () => {
  const actual = jest.requireActual("@supabase/supabase-js");
  const client = () => ({
    auth: { signInWithPassword: jest.fn(), updateUser: jest.fn(), setSession: jest.fn(), signOut: jest.fn(async () => ({ error: null })) },
  });
  const made: { options: any; auth: Record<string, jest.Mock> }[] = [];
  return { ...actual, __made: made, createClient: (_u: string, _k: string, options: any) => { const c = { ...client(), options }; made.push(c); return c; } };
});
jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem: jest.fn(async () => null), setItem: jest.fn(async () => undefined), removeItem: jest.fn(async () => undefined),
}));
jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(async () => null), setItemAsync: jest.fn(async () => undefined), deleteItemAsync: jest.fn(async () => undefined),
}));

import i18n from "i18next";
import { AuthApiError, AuthRetryableFetchError, AuthSessionMissingError } from "@supabase/supabase-js";
import "@/i18n";
import { ACCOUNT_REQUEST_TIMEOUT_MS, changePassword } from "@/services/accountSecurity";

type FakeClient = { options: { auth: Record<string, unknown> }; auth: Record<string, jest.Mock> };
const made = (jest.requireMock("@supabase/supabase-js") as { __made: FakeClient[] }).__made;
const main = made[0]; // modül yüklenirken kurulan açık oturum istemcisi
const FRESH = { access_token: "taze-erisim", refresh_token: "taze-yenileme" };
const wrong = () => new AuthApiError("Invalid login credentials", 400, "invalid_credentials");
const offline = () => new AuthRetryableFetchError("Load failed", 0); // Safari'nin ağ hatası metni

let signIn: jest.Mock;
let verifier: () => FakeClient;

beforeEach(() => {
  made.length = 1;
  for (const f of Object.values(main.auth)) f.mockReset();
  main.auth.updateUser.mockResolvedValue({ error: null });
  main.auth.setSession.mockResolvedValue({ error: null });
  signIn = jest.fn().mockResolvedValue({ data: { session: FRESH }, error: null });
  const push = made.push.bind(made);
  made.push = (c: FakeClient) => { c.auth.signInWithPassword = signIn; return push(c); };
  verifier = () => made[1];
});

const change = () => changePassword("a@b.co", "Eski1234", "Yeni1234");

it("#Z1: yazıldığı gibi reddedilen mevcut şifre boşluksuz denenir; kabul edilen hâl gönderilir, yeni şifre kesilmez", async () => {
  signIn.mockResolvedValueOnce({ data: { session: null }, error: wrong() });
  expect(await changePassword("a@b.co", " Eski1234", "Yeni 1234 ")).toEqual({ ok: true });
  expect(signIn.mock.calls.map(([a]) => a.password)).toEqual([" Eski1234", "Eski1234"]);
  expect(main.auth.updateUser).toHaveBeenCalledWith({ password: "Yeni 1234 ", current_password: "Eski1234" });
  signIn.mockClear();
  expect(await changePassword("a@b.co", "Eski1234 ", "Yeni1234")).toEqual({ ok: true }); // şifrenin kendisi boşlukla bitiyor
  expect(signIn).toHaveBeenCalledTimes(1);
  expect(main.auth.updateUser).toHaveBeenLastCalledWith({ password: "Yeni1234", current_password: "Eski1234 " });
});

it("mevcut şifre tek kullanımlık istemcide sınanır, yenisini açık oturum yazar, sınama oturumu kapanır", async () => {
  expect(await change()).toEqual({ ok: true });
  expect(signIn).toHaveBeenCalledTimes(1);
  expect(signIn).toHaveBeenCalledWith({ email: "a@b.co", password: "Eski1234" });
  expect(main.auth.updateUser).toHaveBeenCalledWith({ password: "Yeni1234", current_password: "Eski1234" });
  expect(verifier().auth.updateUser).not.toHaveBeenCalled(); // yoksa bu cihazın ve başlatıcının oturumu düşerdi
  expect(main.auth.signOut).not.toHaveBeenCalled();
  expect(verifier().auth.signOut).toHaveBeenCalledWith({ scope: "local" });
});

it("sınama istemcisi hiçbir yere yazmaz: kalıcı değil, yenilemez, anahtarı açık oturumunkinden ayrı", async () => {
  await change();
  expect(verifier().options.auth).toEqual({ persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: "pemf-sifre-denetimi" });
});

it("mevcut şifre yanlış → yeni şifre HİÇ gönderilmez, hata o kutuya yazılır", async () => {
  signIn.mockResolvedValue({ data: { session: null }, error: wrong() });
  expect(await change()).toEqual({ ok: false, field: "current", error: i18n.t("hesap.sifre.hata.mevcutHatali") });
  expect(main.auth.updateUser).not.toHaveBeenCalled();
});

it.each([
  ["internet yok", offline(), "giris.hata.sunucuyaUlasilamadi"],
  ["sunucu yanıt vermiyor", new AuthRetryableFetchError("{}", 503), "giris.hata.sunucuYanitVermiyor"],
  ["hız sınırı", new AuthApiError("Request rate limit reached", 429, "over_request_rate_limit"), "giris.hata.cokFazlaDeneme"],
  ["tanınmayan hata ham İngilizce yazılmaz", new AuthApiError("Database error querying schema", 500, "unexpected_failure"), "hesap.sifre.hata.degismedi"],
  ["iletisiz hata", {}, "hesap.sifre.hata.degismedi"],
] as const)("sınama yapılamadı (%s): nedeni yazar, şifre değişmez", async (_ad, error, key) => {
  signIn.mockResolvedValue({ data: { session: null }, error });
  expect(await change()).toEqual({ ok: false, error: i18n.t(key) });
  expect(main.auth.updateUser).not.toHaveBeenCalled();
});

it("istemci hata FIRLATIRSA da ağ hatası sayılır", async () => {
  signIn.mockRejectedValueOnce(new TypeError("Network request failed"));
  expect(await change()).toEqual({ ok: false, error: i18n.t("giris.hata.sunucuyaUlasilamadi") });
  signIn.mockRejectedValueOnce("duz metin");
  expect(await change()).toEqual({ ok: false, error: i18n.t("giris.hata.sunucuyaUlasilamadi") });
});

it.each([
  ["same_password", "hesap.sifre.hata.ayniSifre"],
  ["weak_password", "hesap.sifre.hata.zayif"],
] as const)("sunucu yeni şifreyi reddetti (%s) → yeni şifre kutusuna yazılır", async (code, key) => {
  main.auth.updateUser.mockResolvedValue({ error: new AuthApiError("rejected", 422, code) });
  expect(await change()).toEqual({ ok: false, field: "next", error: i18n.t(key) });
});

it("başka ret: eski şifrenin geçerli olduğu yazılır", async () => {
  main.auth.updateUser.mockResolvedValue({ error: new AuthApiError("boom", 500, "unexpected_failure") });
  expect(await change()).toEqual({ ok: false, error: i18n.t("hesap.sifre.hata.degismedi") });
});

describe("açık oturum yetmiyor", () => {
  it.each([
    ["internetsiz açılmış (istemcide oturum yok)", new AuthSessionMissingError()],
    ["sunucu yeni giriş istiyor", new AuthApiError("Password update requires reauthentication", 401, "reauthentication_needed")],
    ["oturum sunucuda silinmiş", new AuthApiError("Session from session_id claim in JWT does not exist", 403, "session_not_found")],
  ])("%s: az önce şifreyle açılan oturum bu cihazın oturumu olur, değişiklik yinelenir", async (_ad, error) => {
    main.auth.updateUser.mockResolvedValueOnce({ error }).mockResolvedValueOnce({ error: null });
    expect(await change()).toEqual({ ok: true });
    expect(main.auth.setSession).toHaveBeenCalledWith(FRESH);
    expect(main.auth.updateUser).toHaveBeenCalledTimes(2);
    expect(verifier().auth.signOut).not.toHaveBeenCalled(); // artık bu cihazın oturumu
  });

  it("oturum kurulamazsa ikinci deneme yapılmaz, sınama oturumu kapanır", async () => {
    main.auth.updateUser.mockResolvedValue({ error: new AuthSessionMissingError() });
    main.auth.setSession.mockResolvedValue({ error: offline() });
    expect(await change()).toEqual({ ok: false, error: i18n.t("giris.hata.oturumYok") });
    expect(main.auth.updateUser).toHaveBeenCalledTimes(1);
    expect(verifier().auth.signOut).toHaveBeenCalled();
  });
});

describe("değiştirme isteğinin yanıtı gelmedi: sonuç yeni şifre denenerek öğrenilir", () => {
  beforeEach(() => { main.auth.updateUser.mockResolvedValue({ error: offline() }); });

  it("yeni şifre geçiyor → değişmiş", async () => {
    expect(await change()).toEqual({ ok: true });
    expect(signIn).toHaveBeenLastCalledWith({ email: "a@b.co", password: "Yeni1234" });
  });

  it("yeni şifre geçmiyor → değişmemiş", async () => {
    signIn.mockResolvedValueOnce({ data: { session: FRESH }, error: null }).mockResolvedValueOnce({ data: { session: null }, error: wrong() });
    expect(await change()).toEqual({ ok: false, error: i18n.t("hesap.sifre.hata.degismedi") });
  });

  it.each([["ağ hâlâ yok", offline()], ["iletisiz hata", {}]])("%s → 'değişmiş olabilir'", async (_ad, error) => {
    signIn.mockResolvedValueOnce({ data: { session: FRESH }, error: null }).mockResolvedValueOnce({ data: { session: null }, error });
    expect(await change()).toEqual({ ok: false, error: i18n.t("hesap.sifre.hata.belirsiz") });
  });
});

it("yanıt hiç gelmezse süre dolunca bırakılır (düğme sonsuza dek dönmez)", async () => {
  jest.useFakeTimers();
  try {
    signIn.mockReturnValue(new Promise(() => {}));
    const r = change();
    await jest.advanceTimersByTimeAsync(ACCOUNT_REQUEST_TIMEOUT_MS);
    expect(await r).toEqual({ ok: false, error: i18n.t("giris.hata.sunucuyaUlasilamadi") });
  } finally {
    jest.useRealTimers();
  }
});
