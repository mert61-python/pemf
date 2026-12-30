// Author: mertaygn, cglrgrkn
/**
 * Sitede şifre değiştirme (2.4.5 #39) — programdaki `frontend/ui/src/services/accountSecurity.ts` ile AYNI kurallar:
 *  - mevcut şifre tek kullanımlık istemcide gerçekten sınanır (Supabase `updateUser` eski şifreyi sormaz),
 *  - yeni şifreyi AÇIK oturum yazar (Supabase şifre değişince, değiştiren oturum dışındakileri kapatır),
 *  - yanıt gelmezse sonuç yeni şifre denenerek öğrenilir; uydurma "değişmedi" yazılmaz.
 */
import { AuthRetryableFetchError, isAuthRetryableFetchError } from '@supabase/supabase-js'
import i18n from '../i18n'
import { createVerifierClient, supabase } from './supabase'

/** Supabase istemcisinin kendi zaman aşımı yoktur; yarı açık ağda düğme sonsuza dek beklemesin. */
export const ACCOUNT_REQUEST_TIMEOUT_MS = 20_000

type Failure = { code?: string; name?: string; status?: number; message?: string } | null | undefined

/** Fırlatılan hata ve zaman aşımı da `{ error }` olarak döner. */
async function attempt<T extends { error: Failure }>(call: () => PromiseLike<T>): Promise<T | { error: Failure }> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<{ error: Failure }>((resolve) => {
    timer = setTimeout(() => resolve({ error: new AuthRetryableFetchError('timeout', 0) }), ACCOUNT_REQUEST_TIMEOUT_MS)
  })
  try {
    return await Promise.race([call(), late])
  } catch (e) {
    return { error: new AuthRetryableFetchError(String(e), 0) }
  } finally {
    clearTimeout(timer)
  }
}

const wrongPassword = (error: Failure) => error?.code === 'invalid_credentials' || /invalid login|invalid credentials/i.test(error?.message ?? '')

function failureText(error: Failure): string {
  if (isAuthRetryableFetchError(error)) return i18n.t('hesap.hata.sunucuyaUlasilamadi')
  if (error?.status === 429) return i18n.t('hesap.hata.cokFazlaDeneme')
  return i18n.t('hesap.sifre.hata.degismedi')
}

export type PasswordChange = {
  ok: boolean
  /** Hata hangi kutunun altına yazılır; yoksa düğmenin üstüne. */
  field?: 'current' | 'next'
  error?: string
}

export async function changePassword(email: string, current: string, next: string): Promise<PasswordChange> {
  const verifier = createVerifierClient()
  const tryPassword = (password: string) => attempt(() => verifier.auth.signInWithPassword({ email, password }))
  const save = () => attempt(() => supabase.auth.updateUser({ password: next, current_password: current }))
  let keepSession = false
  try {
    const signIn = await tryPassword(current)
    if (signIn.error) {
      return wrongPassword(signIn.error)
        ? { ok: false, field: 'current', error: i18n.t('hesap.sifre.hata.mevcutHatali') }
        : { ok: false, error: failureText(signIn.error) }
    }
    let { error } = await save()
    // Bazı sunucu ayarları eski oturumla şifre değiştirtmez: az önce şifreyle açılan oturum sayfanın oturumu olur, değişiklik onunla yapılır.
    const fresh = 'data' in signIn ? signIn.data.session : null
    if (fresh && (error?.code === 'reauthentication_needed' || error?.code === 'session_not_found' || error?.name === 'AuthSessionMissingError')) {
      const adopted = await attempt(() => supabase.auth.setSession({ access_token: fresh.access_token, refresh_token: fresh.refresh_token }))
      if (!adopted.error) {
        keepSession = true
        ;({ error } = await save())
      }
    }
    if (!error) return { ok: true }
    if (isAuthRetryableFetchError(error)) {
      const check = await tryPassword(next)
      if (!check.error) return { ok: true }
      return { ok: false, error: wrongPassword(check.error) ? i18n.t('hesap.sifre.hata.degismedi') : i18n.t('hesap.sifre.hata.belirsiz') }
    }
    if (error.code === 'same_password') return { ok: false, field: 'next', error: i18n.t('hesap.hata.sifreAyni') }
    if (error.code === 'weak_password') return { ok: false, field: 'next', error: i18n.t('hesap.sifre.hata.zayif') }
    return { ok: false, error: failureText(error) }
  } finally {
    // Sınama oturumu sunucuda açık kalmasın (beklenmez).
    if (!keepSession) void attempt(() => verifier.auth.signOut({ scope: 'local' }))
  }
}
