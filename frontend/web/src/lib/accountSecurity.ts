// Author: mertaygn, cglrgrkn
/**
 * Sitede şifre değiştirme (2.4.5 #39) ve hesap silme (Y808) — programdaki `frontend/ui/src/services/accountSecurity.ts` ile AYNI kurallar:
 *  - mevcut şifre tek kullanımlık istemcide gerçekten sınanır (Supabase `updateUser` eski şifreyi sormaz),
 *  - yeni şifreyi AÇIK oturum yazar (Supabase şifre değişince, değiştiren oturum dışındakileri kapatır),
 *  - yanıt gelmezse sonuç yeni şifre denenerek öğrenilir; uydurma "değişmedi" yazılmaz,
 *  - hesabı sunucudaki `delete_my_account()` tek işlemde siler (`infra/supabase/account_delete.sql`); işlev canlıda yoksa "şu an yapılamıyor".
 */
import { AuthRetryableFetchError, isAuthRetryableFetchError } from '@supabase/supabase-js'
import { COMPANY } from '../config'
import i18n from '../i18n'
import { tryPasswordForms, wrongPassword } from './authErrors'
import { createVerifierClient, supabase } from './supabase'

/** Supabase istemcisinin kendi zaman aşımı yoktur; yarı açık ağda düğme sonsuza dek beklemesin. */
export const ACCOUNT_REQUEST_TIMEOUT_MS = 20_000

type Failure = { code?: string; name?: string; status?: number; message?: string } | null | undefined

/** Fırlatılan hata ve zaman aşımı da `{ error }` olarak döner. */
export async function attempt<T extends { error: Failure }>(call: () => PromiseLike<T>): Promise<T | { error: NonNullable<Failure> }> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<{ error: NonNullable<Failure> }>((resolve) => {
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

function failureText(error: Failure, fallback = i18n.t('hesap.sifre.hata.degismedi')): string {
  if (isAuthRetryableFetchError(error)) return i18n.t('hesap.hata.sunucuyaUlasilamadi')
  if (error?.status === 429) return i18n.t('hesap.hata.cokFazlaDeneme')
  return fallback
}

/** `field`: hata hangi kutunun altına yazılır; yoksa düğmenin üstüne. */
export type PasswordChange = { ok: true } | { ok: false; field?: 'current' | 'next'; error: string }

export async function changePassword(email: string, currentPassword: string, next: string): Promise<PasswordChange> {
  const verifier = createVerifierClient()
  const tryPassword = (password: string) => attempt(() => verifier.auth.signInWithPassword({ email, password }))
  let current = currentPassword
  const save = () => attempt(() => supabase.auth.updateUser({ password: next, current_password: current }))
  let keepSession = false
  try {
    const { result: signIn, accepted } = await tryPasswordForms(currentPassword, tryPassword)
    current = accepted
    if (signIn.error) {
      return wrongPassword(signIn.error)
        ? { ok: false, field: 'current', error: i18n.t('hesap.sifre.hata.mevcutHatali') }
        : { ok: false, error: failureText(signIn.error) }
    }
    let { error } = await save()
    // Bazı sunucu ayarları eski oturumla şifre değiştirtmez: az önce şifreyle açılan oturum sayfanın oturumu olur, değişiklik onunla yapılır.
    if (error?.code === 'reauthentication_needed' || error?.code === 'session_not_found' || error?.name === 'AuthSessionMissingError') {
      const fresh = signIn.data.session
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

/** Silmeye engel: süren abonelik (kart çekilmeye devam ederdi) ya da ödenmemiş kullanım. */
type DeletionBlock = 'subscription' | 'debt'
export type DeletionInfo = { state: 'ready'; credits: number } | { state: DeletionBlock | 'unavailable' | 'offline' }

/** İşlev sunucuda yok (canlıya alınmamış ya da geri alınmış). */
const missingOnServer = (error: Failure) => error?.code === 'PGRST202'

/** Bölüm açılırken sorulur: silinebilir mi, kaç jeton yanacak. Kesin denetimi `delete_my_account` yeniden yapar. */
export async function readDeletionInfo(): Promise<DeletionInfo> {
  const r = await attempt(() => supabase.rpc('account_delete_info'))
  if (missingOnServer(r.error)) return { state: 'unavailable' }
  // Sunucu yanıtladı ama bu oturuma söylemedi (süresi dolmuş): şifre adımı yeni oturum açar, engel orada çıkar.
  if (r.error?.code) return { state: 'ready', credits: 0 }
  if (r.error) return { state: 'offline' }
  const info = r.data as { block?: string; credits?: number } | null
  if (info?.block === 'subscription' || info?.block === 'debt') return { state: info.block }
  return { state: 'ready', credits: info?.credits ?? 0 }
}

/** Silinemiyorsa nedeni ve ne yapılacağı. */
export function deletionStateText(state: Exclude<DeletionInfo['state'], 'ready'>): string {
  if (state === 'subscription') return i18n.t('hesap.sil.hata.abonelik')
  if (state === 'debt') return i18n.t('hesap.sil.hata.borc', { eposta: COMPANY.email })
  if (state === 'offline') return i18n.t('hesap.sil.hata.internet')
  return i18n.t('hesap.sil.hata.yapilamiyor', { eposta: COMPANY.email })
}

/** `onPassword`: hata şifre kutusunun altına yazılır; yoksa düğmenin üstüne. */
export type AccountDeletion = { deleted: true } | { deleted: false; onPassword?: boolean; error: string }

export async function deleteAccount(email: string, password: string): Promise<AccountDeletion> {
  const verifier = createVerifierClient()
  let deleted = false
  try {
    const { result: signIn } = await tryPasswordForms(password, (p) => attempt(() => verifier.auth.signInWithPassword({ email, password: p })))
    if (signIn.error) {
      return wrongPassword(signIn.error)
        ? { deleted: false, onPassword: true, error: i18n.t('hesap.sil.hata.sifreHatali') }
        : { deleted: false, error: failureText(signIn.error, i18n.t('hesap.sil.hata.silinemedi')) }
    }
    const remove = () => attempt(() => verifier.rpc('delete_my_account'))
    let r = await remove()
    // Veritabanının verdiği her yanıtta kod vardır; kodsuz hata = yanıt gelmedi. İkinci çağrı zararsızdır: hesap silinmişse yine "deleted" der.
    if (r.error && !r.error.code) r = await remove()
    if (missingOnServer(r.error)) return { deleted: false, error: deletionStateText('unavailable') }
    if (r.error) return { deleted: false, error: r.error.code ? i18n.t('hesap.sil.hata.silinemedi') : i18n.t('hesap.sil.hata.belirsiz') }
    const status = (r.data as { status?: string } | null)?.status
    if (status === 'deleted') {
      deleted = true
      return { deleted: true }
    }
    if (status === 'subscription' || status === 'debt') return { deleted: false, error: deletionStateText(status) }
    // Şifre onayı 5 dakika geçerlidir; şifre az önce sınandığı için sitede yalnız çok yavaş ağda çıkar.
    if (status === 'reauth') return { deleted: false, onPassword: true, error: i18n.t('hesap.sil.hata.sureDoldu') }
    return { deleted: false, error: i18n.t('hesap.sil.hata.silinemedi') }
  } finally {
    if (!deleted) void attempt(() => verifier.auth.signOut({ scope: 'local' }))
  }
}
