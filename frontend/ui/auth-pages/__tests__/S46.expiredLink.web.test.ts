/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 #46 — şifre sıfırlama sayfası, bağlantının süresi geçmişse bunu ancak iki şifre yazılıp gönderilince söylüyordu; üstelik «aynı
 * linke tekrar tıklayın» diyordu (süresi geçen bağlantı tekrar tıklanınca açılmaz). Neden sayfa AÇILINCA yazar, kutular çizilmez.
 * GERÇEK: reset.html, i18n_catalog.js ve supabase-js istemcisi (adresi o çözer); sahte olan yalnız ağ.
 */
import fs from "fs";
import path from "path";
import { createClient } from "@supabase/supabase-js";
import en from "../../src/i18n/en/authPage.json";
import tr from "../../src/i18n/tr/authPage.json";

const page = (file: string) => fs.readFileSync(path.resolve(__dirname, "..", file), "utf8");
const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const token = `${part({ alg: "HS256", typ: "JWT" })}.${part({ sub: "u1", exp: Math.floor(Date.now() / 1000) + 3600 })}.${"a".repeat(43)}`;
const RECOVERY = `#access_token=${token}&expires_in=3600&refresh_token=r&token_type=bearer&type=recovery`;
const EXPIRED = "#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired";
const el = (id: string) => document.getElementById(id)!;
const settle = () => new Promise((done) => setTimeout(done, 50));
const shown = () => ["sub", "pw", "pw2", "go"].filter((id) => getComputedStyle(el(id)).display !== "none");

async function open(hash: string, fetchUser: () => Promise<unknown>) {
  window.history.replaceState(null, "", `/reset.html${hash}`);
  Object.assign(globalThis, { fetch: jest.fn(fetchUser) });
  Object.defineProperty(window.navigator, "language", { value: "tr-TR", configurable: true });
  const doc = new DOMParser().parseFromString(page("reset.html"), "text/html");
  const script = [...doc.querySelectorAll("script")].filter((x) => !x.src).map((x) => x.textContent!)[0];
  document.documentElement.innerHTML = doc.documentElement.innerHTML;
  new Function(page("i18n_catalog.js"))();
  Object.assign(window, { supabase: { createClient } });
  new Function(script)();
  await settle();
}
const user = async () => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ id: "u1", email: "a@ornek.com" }) });

const realFetch = globalThis.fetch;
beforeEach(() => { for (const level of ["error", "warn"] as const) jest.spyOn(console, level).mockImplementation(() => undefined); });
afterEach(() => {
  Object.assign(globalThis, { fetch: realFetch });
  delete (window as unknown as Record<string, unknown>).supabase;
  jest.restoreAllMocks();
});

it.each([
  ["süresi geçmiş ya da kullanılmış bağlantı", EXPIRED, tr.reset.hata.sureDolmus],
  ["bağlantısız açılış", "", tr.reset.hata.sureDolmus],
  ["bağlantı doğru, internet yok", RECOVERY, tr.reset.hata.baglanti],
])("KRİTİK: %s → nedeni sayfa açılınca yazar, şifre kutuları ve düğme çizilmez", async (_name, hash, text) => {
  await open(hash, async () => { throw new TypeError("Failed to fetch"); });
  expect([el("msg").textContent, el("msg").className]).toEqual([text, "msg err"]);
  expect(shown()).toEqual([]);
});

it("KARŞIT: geçerli bağlantı → uyarı yok, kutular açık", async () => {
  await open(RECOVERY, user);
  expect(el("msg").textContent).toBe("");
  expect(shown()).toEqual(["sub", "pw", "pw2", "go"]);
});

it("metin işe yarayan yolu söyler: aynı bağlantıyı değil, uygulamadan yenisini", () => {
  expect(tr.reset.hata.sureDolmus).toMatch(/«Şifremi unuttum\?».*yeni bağlantı/);
  expect(en.reset.hata.sureDolmus).toMatch(/“Forgot password\?”.*new link/);
});
