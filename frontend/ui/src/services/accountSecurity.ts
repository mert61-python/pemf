// Author: mertaygn, cglrgrkn
/**
 * accountSecurity — şifre değiştirme (2.4.5 #39) ve hesap silme (Y808).
 *
 * MEVCUT ŞİFRE GERÇEKTEN SINANIR: Supabase'in `updateUser`ı açık oturuma güvenir, eski şifreyi sormaz → açık bırakılmış bilgisayarda herkes
 * şifreyi değiştirebilirdi. Şifre önce tek kullanımlık istemcide denenir (`createVerifierClient`).
 * YENİ ŞİFREYİ AÇIK OTURUM YAZAR: Supabase şifre değişince, değiştiren oturum DIŞINDAKİ bütün oturumları kapatır. Sınama oturumuyla
 * yazılsaydı bu bilgisayarın ve başlatıcının oturumu düşerdi.
 * HESAP SİLME sunucudaki `delete_my_account()` işleviyle yapılır (`infra/supabase/account_delete.sql`): tek işlem, yarım silmez. İşlev
 * canlıda yoksa "şu an yapılamıyor" denir. Sunucu son 5 dakikada şifreyle giriş ister → sınama oturumuyla çağrılır.
 * YANIT GELMEZSE sonuç bilinmez: yeni şifre denenerek öğrenilir, o da olmazsa kullanıcıya "değişmiş olabilir" denir (uydurma "değişmedi" yok).
 */
import i18n from "i18next";
import { FIRMA } from "@/config/company";
import { forgetOfflineSignIn } from "@/services/desktopSession";
import { AuthRetryableFetchError, isAuthRetryableFetchError } from "@supabase/supabase-js";
import { createVerifierClient, isWrongCredentials, mapError, supabaseAuth, tryPasswordForms } from "@/services/supabaseAuth";

/** Supabase istemcisinin kendi zaman aşımı yoktur; yarı açık ağda düğme sonsuza dek dönmesin. */
export const ACCOUNT_REQUEST_TIMEOUT_MS = 20_000;

type Failure = { code?: string; status?: number; message?: string };

/** Fırlatılan hata ve zaman aşımı da `{ error }` olarak döner. */
async function attempt<T extends { error: Failure | null }>(call: () => PromiseLike<T>): Promise<T | { error: Failure }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<{ error: Failure }>((resolve) => {
    timer = setTimeout(() => resolve({ error: new AuthRetryableFetchError("timeout", 0) }), ACCOUNT_REQUEST_TIMEOUT_MS);
  });
  try {
    return await Promise.race([call(), late]);
  } catch (e) {
    return { error: new AuthRetryableFetchError(String((e as Error)?.message ?? e), 0) };
  } finally {
    clearTimeout(timer);
  }
}

/** Yanıt gelmedi (ağ yok, sunucu cevap vermiyor): istek sunucuda işlenmiş OLABİLİR. */
const unanswered = (error: Failure): boolean => isAuthRetryableFetchError(error);

function failureText(error: Failure, fallback: string): string {
  if (unanswered(error)) return error.status ? i18n.t("giris.hata.sunucuYanitVermiyor") : i18n.t("giris.hata.sunucuyaUlasilamadi");
  return mapError(error.message ?? "", fallback);
}

/** `field`: hata hangi kutunun altına yazılır; yoksa düğmenin üstüne. */
export type PasswordChange = { ok: true } | { ok: false; field?: "current" | "next"; error: string };

/** Yeni şifre yazıldığı gibi kaydedilir: baştaki / sondaki boşluğu form reddeder (`authApi.hasEdgeSpace`), burada sessizce kesilmez. */
export async function changePassword(email: string, currentPassword: string, next: string): Promise<PasswordChange> {
  const verifier = createVerifierClient();
  const tryPassword = (password: string) => attempt(() => verifier.auth.signInWithPassword({ email, password }));
  let current = currentPassword;
  const save = () => attempt(() => supabaseAuth.auth.updateUser({ password: next, current_password: current }));
  // Başlatıcının internetsiz açma kaydı eski şifreyle kalmasın (#40).
  const changed = (): PasswordChange => { void forgetOfflineSignIn(email); return { ok: true }; };
  let keepSession = false;
  try {
    const { result: signIn, accepted } = await tryPasswordForms(currentPassword, tryPassword);
    current = accepted;
    if (signIn.error) {
      return isWrongCredentials(signIn.error.message ?? "")
        ? { ok: false, field: "current", error: i18n.t("hesap.sifre.hata.mevcutHatali") }
        : { ok: false, error: failureText(signIn.error, i18n.t("hesap.sifre.hata.degismedi")) };
    }
    let { error } = await save();
    // İnternetsiz açılışta istemcinin oturumu yoktur; bazı sunucu ayarları da eski oturumla şifre değiştirtmez. Az önce şifreyle açılan
    // oturum bu cihazın oturumu olur (AuthContext başlatıcıya da yazar) ve değişiklik onunla yapılır.
    if (error?.code === "reauthentication_needed" || error?.code === "session_not_found" || (error as Error | null)?.name === "AuthSessionMissingError") {
      const fresh = signIn.data.session;
      const adopted = await attempt(() => supabaseAuth.auth.setSession({ access_token: fresh.access_token, refresh_token: fresh.refresh_token }));
      if (!adopted.error) {
        keepSession = true;
        ({ error } = await save());
      }
    }
    if (!error) return changed();
    if (unanswered(error)) {
      const check = await tryPassword(next);
      if (!check.error) return changed();
      return { ok: false, error: isWrongCredentials(check.error.message ?? "") ? i18n.t("hesap.sifre.hata.degismedi") : i18n.t("hesap.sifre.hata.belirsiz") };
    }
    if (error.code === "same_password") return { ok: false, field: "next", error: i18n.t("hesap.sifre.hata.ayniSifre") };
    if (error.code === "weak_password") return { ok: false, field: "next", error: i18n.t("hesap.sifre.hata.zayif") };
    return { ok: false, error: failureText(error, i18n.t("hesap.sifre.hata.degismedi")) };
  } finally {
    // Sınama oturumu sunucuda açık kalmasın (beklenmez).
    if (!keepSession) void attempt(() => verifier.auth.signOut({ scope: "local" }));
  }
}

/** Silmeye engel: süren abonelik (kart çekilmeye devam ederdi) ya da ödenmemiş kullanım. */
type DeletionBlock = "subscription" | "debt";
export type DeletionInfo = { state: "ready"; credits: number } | { state: DeletionBlock | "unavailable" | "offline" };

/** İşlev sunucuda yok (canlıya alınmamış ya da geri alınmış). */
const missingOnServer = (error: Failure | null): boolean => error?.code === "PGRST202";

/** Pencere açılırken sorulur: silinebilir mi, kaç jeton yanacak. Kesin denetimi `delete_my_account` yeniden yapar. */
export async function readDeletionInfo(): Promise<DeletionInfo> {
  const r = await attempt(() => supabaseAuth.rpc("account_delete_info"));
  if (missingOnServer(r.error)) return { state: "unavailable" };
  // Sunucu yanıtladı ama bu oturuma söylemedi (internetsiz açılmış, süresi dolmuş): şifre adımı yeni oturum açar, engel orada çıkar.
  if (r.error?.code) return { state: "ready", credits: 0 };
  if (r.error) return { state: "offline" };
  const info = r.data as { block?: string; credits?: number } | null;
  if (info?.block === "subscription" || info?.block === "debt") return { state: info.block };
  return { state: "ready", credits: info?.credits ?? 0 };
}

/** Silinemiyorsa nedeni ve ne yapılacağı. */
export function deletionStateText(state: Exclude<DeletionInfo["state"], "ready">): string {
  if (state === "subscription") return i18n.t("hesap.sil.hata.abonelik");
  if (state === "debt") return i18n.t("hesap.sil.hata.borc", { eposta: FIRMA.eposta });
  if (state === "offline") return i18n.t("hesap.sil.hata.internet");
  return i18n.t("hesap.sil.hata.yapilamiyor", { eposta: FIRMA.eposta });
}

/** `onPassword`: hata şifre kutusunun altına yazılır; yoksa düğmenin üstüne. Nedeni yoksa kullanıcı vazgeçmiştir (`mayProceed` hayır dedi). */
export type AccountDeletion = { deleted: true } | { deleted: false; onPassword: true; error: string } | { deleted: false; onPassword?: undefined; error?: string };

/** `mayProceed`: şifre doğrulandıktan SONRA, silmeden önce sorulur (süren seans durdurulur); hayır derse hiçbir şey silinmez. */
export async function deleteAccount(email: string, password: string, mayProceed: () => Promise<boolean>): Promise<AccountDeletion> {
  const verifier = createVerifierClient();
  let deleted = false;
  try {
    const { result: signIn } = await tryPasswordForms(password, (p) => attempt(() => verifier.auth.signInWithPassword({ email, password: p })));
    if (signIn.error) {
      return isWrongCredentials(signIn.error.message ?? "")
        ? { deleted: false, onPassword: true, error: i18n.t("hesap.sil.hata.sifreHatali") }
        : { deleted: false, error: failureText(signIn.error, i18n.t("hesap.sil.hata.silinemedi")) };
    }
    if (!(await mayProceed())) return { deleted: false };
    const remove = () => attempt(() => verifier.rpc("delete_my_account"));
    let r = await remove();
    // Veritabanının verdiği her yanıtta kod vardır; kodsuz hata = yanıt gelmedi. İkinci çağrı zararsızdır: hesap silinmişse yine "deleted" der.
    if (r.error && !r.error.code) r = await remove();
    if (missingOnServer(r.error)) return { deleted: false, error: deletionStateText("unavailable") };
    if (r.error) return { deleted: false, error: r.error.code ? i18n.t("hesap.sil.hata.silinemedi") : i18n.t("hesap.sil.hata.belirsiz") };
    const status = r.data as { status?: string } | null;
    if (status?.status === "deleted") {
      deleted = true;
      return { deleted: true };
    }
    if (status?.status === "subscription" || status?.status === "debt") return { deleted: false, error: deletionStateText(status.status) };
    if (status?.status === "reauth") return { deleted: false, onPassword: true, error: i18n.t("hesap.sil.hata.sureDoldu") };
    return { deleted: false, error: i18n.t("hesap.sil.hata.silinemedi") };
  } finally {
    if (!deleted) void attempt(() => verifier.auth.signOut({ scope: "local" }));
  }
}
