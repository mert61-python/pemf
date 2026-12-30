// Author: mertaygn, cglrgrkn
/**
 * accountSecurity — şifre değiştirme (2.4.5 #39).
 *
 * MEVCUT ŞİFRE GERÇEKTEN SINANIR: Supabase'in `updateUser`ı açık oturuma güvenir, eski şifreyi sormaz → açık bırakılmış bilgisayarda herkes
 * şifreyi değiştirebilirdi. Şifre önce tek kullanımlık istemcide denenir (`createVerifierClient`).
 * YENİ ŞİFREYİ AÇIK OTURUM YAZAR: Supabase şifre değişince, değiştiren oturum DIŞINDAKİ bütün oturumları kapatır. Sınama oturumuyla
 * yazılsaydı bu bilgisayarın ve başlatıcının oturumu düşerdi.
 * YANIT GELMEZSE sonuç bilinmez: yeni şifre denenerek öğrenilir, o da olmazsa kullanıcıya "değişmiş olabilir" denir (uydurma "değişmedi" yok).
 */
import i18n from "i18next";
import { AuthRetryableFetchError, isAuthRetryableFetchError } from "@supabase/supabase-js";
import { createVerifierClient, isWrongCredentials, mapError, supabaseAuth, trimPw } from "@/services/supabaseAuth";

/** Supabase istemcisinin kendi zaman aşımı yoktur; yarı açık ağda düğme sonsuza dek dönmesin. */
export const ACCOUNT_REQUEST_TIMEOUT_MS = 20_000;

type Failure = { code?: string; status?: number; message?: string } | null | undefined;

/** Fırlatılan hata ve zaman aşımı da `{ error }` olarak döner. */
async function attempt<T extends { error: Failure }>(call: () => Promise<T>): Promise<T | { error: Failure }> {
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
  if (unanswered(error)) return i18n.t(error?.status ? "giris.hata.sunucuYanitVermiyor" : "giris.hata.sunucuyaUlasilamadi");
  return mapError(error?.message ?? "", fallback);
}

export interface PasswordChange {
  ok: boolean;
  /** Hata hangi kutunun altına yazılır; yoksa düğmenin üstüne. */
  field?: "current" | "next";
  error?: string;
}

export async function changePassword(email: string, currentPassword: string, newPassword: string): Promise<PasswordChange> {
  const current = trimPw(currentPassword);
  const next = trimPw(newPassword);
  const verifier = createVerifierClient();
  const tryPassword = (password: string) => attempt(() => verifier.auth.signInWithPassword({ email, password }));
  const save = () => attempt(() => supabaseAuth.auth.updateUser({ password: next, current_password: current }));
  let keepSession = false;
  try {
    const signIn = await tryPassword(current);
    if (signIn.error) {
      return isWrongCredentials(signIn.error.message ?? "")
        ? { ok: false, field: "current", error: i18n.t("hesap.sifre.hata.mevcutHatali") }
        : { ok: false, error: failureText(signIn.error, i18n.t("hesap.sifre.hata.degismedi")) };
    }
    let { error } = await save();
    // İnternetsiz açılışta istemcinin oturumu yoktur; bazı sunucu ayarları da eski oturumla şifre değiştirtmez. Az önce şifreyle açılan
    // oturum bu cihazın oturumu olur (AuthContext başlatıcıya da yazar) ve değişiklik onunla yapılır.
    const fresh = "data" in signIn ? signIn.data.session : null;
    if (fresh && (error?.code === "reauthentication_needed" || error?.code === "session_not_found" || (error as Error | null)?.name === "AuthSessionMissingError")) {
      const adopted = await attempt(() => supabaseAuth.auth.setSession({ access_token: fresh.access_token, refresh_token: fresh.refresh_token }));
      if (!adopted.error) {
        keepSession = true;
        ({ error } = await save());
      }
    }
    if (!error) return { ok: true };
    if (unanswered(error)) {
      const check = await tryPassword(next);
      if (!check.error) return { ok: true };
      return { ok: false, error: i18n.t(isWrongCredentials(check.error.message ?? "") ? "hesap.sifre.hata.degismedi" : "hesap.sifre.hata.belirsiz") };
    }
    if (error.code === "same_password") return { ok: false, field: "next", error: i18n.t("hesap.sifre.hata.ayniSifre") };
    if (error.code === "weak_password") return { ok: false, field: "next", error: i18n.t("hesap.sifre.hata.zayif") };
    return { ok: false, error: failureText(error, i18n.t("hesap.sifre.hata.degismedi")) };
  } finally {
    // Sınama oturumu sunucuda açık kalmasın (beklenmez).
    if (!keepSession) void attempt(() => verifier.auth.signOut({ scope: "local" }));
  }
}
