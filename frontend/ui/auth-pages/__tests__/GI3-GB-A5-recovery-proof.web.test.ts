/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * GI3 GB-A5 (ORTA · Y292-3'ün uygulama kopyası) — `auth-pages/reset.html` (uygulamanın `redirectTo` ile GERÇEKTEN açtığı GitHub Pages sayfası)
 * şifreyi YALNIZ e-postadaki kurtarma bağlantısıyla doğrulanan kullanıcı için günceller.
 * =================================================================================================================================
 * ÖLÇÜLEN KUSUR (uç 3e4ae26d): `ready` bayrağı (PASSWORD_RECOVERY || SIGNED_IN) hiç OKUNMUYORDU; "Şifreyi Güncelle" kurtarma kanıtı aramadan
 * `updateUser` çağırıyordu ve istemci oturumu kökenin localStorage'ına KALICI yazıyordu → ortak tarayıcıda önceki (girişli / eski kurtarma)
 * oturum varken sayfayı açan herkes eski şifreyi bilmeden hesabın şifresini değiştirebiliyordu. Sitedeki düzeltmenin deseni
 * (`frontend/web/src/lib/supabase.ts` `kurtarmaKullanicisi` + `ResetPassword.tsx` gönderim denetimi):
 *  - kurtarma kanıtı = YALNIZ `PASSWORD_RECOVERY` olayındaki kullanıcı kimliği (düz SIGNED_IN / INITIAL_SESSION SAYILMAZ); SIGNED_OUT unutturur;
 *  - gönderimde oturumdaki kullanıcı HÂLÂ o kimlik olmalı; değilse `updateUser` YOK, "bağlantı süresi dolmuş" iletisi;
 *  - istemci oturumu saklamaz (`persistSession: false`); başarıdan sonra bu oturumdan yerel çıkış (`signOut({ scope: "local" })`).
 * GERÇEK: reset.html (DOM + satır içi betik), i18n_catalog.js (ÜRETİLMİŞ), katalog. Sahte (en alt kat): supabase-js istemcisi (`window.supabase`).
 */
import fs from "fs";
import path from "path";
import trKaynak from "../../src/i18n/tr/authPage.json";

const SAYFA = path.resolve(__dirname, "../reset.html");
const KATALOG_JS = path.resolve(__dirname, "../i18n_catalog.js");
const SIFRE = "YeniSifre123";
const SURE_DOLMUS = trKaynak.reset.hata.sureDolmus;

type Oturum = { user?: { id?: string } } | null;
type Dinleyici = (olay: string, oturum: Oturum) => void;

const bekle = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

/** reset.html'i jsdom'a kurar; satır içi betiği sahte supabase-js ile koşar. `oturum` = istemcinin o an bildiği oturum (getSession). */
function sayfaKur(baslangicOturumu: Oturum, updateUserHatasi: string | null = null) {
  const doc = new DOMParser().parseFromString(fs.readFileSync(SAYFA, "utf8"), "text/html");
  const satirIci = Array.from(doc.querySelectorAll("script")).filter((s) => !s.getAttribute("src")).map((s) => s.textContent || "");
  expect(satirIci).toHaveLength(1); // aparat: sayfanın tek satır içi betiği
  document.documentElement.innerHTML = doc.documentElement.innerHTML;
  Object.defineProperty(window.navigator, "language", { value: "tr-TR", configurable: true });
  new Function(fs.readFileSync(KATALOG_JS, "utf8"))();
  const dinleyiciler: Dinleyici[] = [];
  const d = { oturum: baslangicOturumu };
  const yay = (olay: string, o: Oturum) => dinleyiciler.forEach((f) => f(olay, o));
  const auth = {
    initialize: jest.fn(async () => ({ error: null })),
    onAuthStateChange: jest.fn((f: Dinleyici) => {
      dinleyiciler.push(f);
      return { data: { subscription: { unsubscribe: () => undefined } } };
    }),
    getSession: jest.fn(async () => ({ data: { session: d.oturum }, error: null })),
    updateUser: jest.fn(async (_a: { password: string }) => ({ data: {}, error: updateUserHatasi ? { message: updateUserHatasi } : null })),
    signOut: jest.fn(async (_a?: { scope?: string }) => {
      d.oturum = null;
      yay("SIGNED_OUT", null);
      return { error: null };
    }),
  };
  const createClient = jest.fn((_u: string, _k: string, _s: unknown) => ({ auth }));
  (window as unknown as Record<string, unknown>).supabase = { createClient };
  new Function(satirIci[0])();
  return { auth, createClient, yay, d };
}

async function gonder(pw = SIFRE): Promise<string> {
  (document.getElementById("pw") as HTMLInputElement).value = pw;
  (document.getElementById("pw2") as HTMLInputElement).value = pw;
  await (document.getElementById("go") as HTMLButtonElement & { onclick: () => Promise<void> }).onclick();
  await bekle();
  return document.getElementById("msg")?.textContent ?? "";
}

afterEach(() => {
  delete (window as unknown as Record<string, unknown>).supabase;
});

it("KIRMIZI (GB-A5): tarayıcıda ÖNCEKİ oturum var (SIGNED_IN / INITIAL_SESSION), kurtarma olayı YOK → updateUser ÇAĞRILMAZ", async () => {
  const onceki = { user: { id: "onceki-kullanici" } };
  const s = sayfaKur(onceki);
  s.yay("INITIAL_SESSION", onceki);
  s.yay("SIGNED_IN", onceki);
  expect(await gonder()).toBe(SURE_DOLMUS);
  expect(s.auth.updateUser).not.toHaveBeenCalled();
  expect(document.getElementById("go")).not.toBeNull(); // başarı ekranına GEÇMEDİ
});

it("bağlantısız açılış (kurtarma da oturum da YOK) → updateUser ÇAĞRILMAZ", async () => {
  const s = sayfaKur(null);
  expect(await gonder()).toBe(SURE_DOLMUS);
  expect(s.auth.updateUser).not.toHaveBeenCalled();
});

it("kurtarma bağlantısı (PASSWORD_RECOVERY) + oturum aynı kullanıcı → şifre güncellenir, başarı ekranı, sonra YEREL çıkış", async () => {
  const k = { user: { id: "u-kurtarma" } };
  const s = sayfaKur(k);
  s.yay("PASSWORD_RECOVERY", k);
  await gonder();
  expect(s.auth.updateUser).toHaveBeenCalledTimes(1);
  expect(s.auth.updateUser).toHaveBeenCalledWith({ password: SIFRE });
  expect(document.getElementById("card")?.className).toBe("card done");
  expect(document.getElementById("go")).toBeNull();
  expect(s.auth.signOut).toHaveBeenCalledTimes(1);
  expect(s.auth.signOut).toHaveBeenCalledWith({ scope: "local" }); // global DEĞİL: kullanıcının uygulamadaki oturumları düşmez
  expect(s.auth.updateUser.mock.invocationCallOrder[0]).toBeLessThan(s.auth.signOut.mock.invocationCallOrder[0]);
});

it("kurtarma kimliği u1, gönderimde oturum BAŞKA kullanıcı (u2) ya da oturum yok → updateUser yok", async () => {
  const s = sayfaKur({ user: { id: "u1" } });
  s.yay("PASSWORD_RECOVERY", { user: { id: "u1" } });
  s.d.oturum = { user: { id: "u2" } }; // arada başka sekmede başka hesapla giriş
  expect(await gonder()).toBe(SURE_DOLMUS);
  s.d.oturum = null; // oturum düştü
  expect(await gonder()).toBe(SURE_DOLMUS);
  s.d.oturum = {}; // kullanıcısız oturum nesnesi
  expect(await gonder()).toBe(SURE_DOLMUS);
  expect(s.auth.updateUser).not.toHaveBeenCalled();
});

it("SIGNED_OUT kurtarma kanıtını unutturur; oturumsuz / kimliksiz PASSWORD_RECOVERY kanıt UYDURMAZ", async () => {
  const k = { user: { id: "u1" } };
  const s = sayfaKur(k);
  s.yay("PASSWORD_RECOVERY", k);
  s.yay("SIGNED_OUT", null);
  expect(await gonder()).toBe(SURE_DOLMUS);
  s.yay("PASSWORD_RECOVERY", null);
  expect(await gonder()).toBe(SURE_DOLMUS);
  s.yay("PASSWORD_RECOVERY", { user: {} });
  expect(await gonder()).toBe(SURE_DOLMUS);
  s.yay("PASSWORD_RECOVERY", {});
  expect(await gonder()).toBe(SURE_DOLMUS);
  expect(s.auth.updateUser).not.toHaveBeenCalled();
  // ilgisiz olay (TOKEN_REFRESHED) var olan kanıtı SİLMEZ
  s.yay("PASSWORD_RECOVERY", k);
  s.yay("TOKEN_REFRESHED", k);
  await gonder();
  expect(s.auth.updateUser).toHaveBeenCalledTimes(1);
});

it("istemci oturumu SAKLAMAZ (persistSession:false); URL'den kurtarma oturumu kurulumu (implicit) korunur", () => {
  const s = sayfaKur(null);
  expect(s.createClient).toHaveBeenCalledTimes(1);
  const ayar = s.createClient.mock.calls[0][2] as { auth: Record<string, unknown> };
  expect(ayar.auth).toEqual({ detectSessionInUrl: true, flowType: "implicit", persistSession: false });
});

it("karşıt: kurtarmada updateUser hatası → çevrilmiş ileti, form kalır, çıkış YAPILMAZ (kullanıcı yeniden dener)", async () => {
  const k = { user: { id: "u1" } };
  const s = sayfaKur(k, "New password should be different from the old password.");
  s.yay("PASSWORD_RECOVERY", k);
  expect(await gonder()).toBe(trKaynak.reset.hata.ayni);
  expect(s.auth.signOut).not.toHaveBeenCalled();
  expect(document.getElementById("go")).not.toBeNull();
});

it("karşıt: şifre kuralı / eşleşme denetimi kurtarma denetiminden ÖNCE ve aynı kalır", async () => {
  const s = sayfaKur(null);
  await bekle();
  s.auth.getSession.mockClear(); // açılıştaki denetim (#46)
  expect(await gonder("kisa")).toBe(trKaynak.reset.hata.kurallar);
  (document.getElementById("pw") as HTMLInputElement).value = SIFRE;
  (document.getElementById("pw2") as HTMLInputElement).value = SIFRE + "x";
  await (document.getElementById("go") as HTMLButtonElement & { onclick: () => Promise<void> }).onclick();
  expect(document.getElementById("msg")?.textContent).toBe(trKaynak.reset.hata.eslesmiyor);
  expect(s.auth.getSession).not.toHaveBeenCalled();
});
