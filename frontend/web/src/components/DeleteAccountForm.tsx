// Author: mertaygn, cglrgrkn
/**
 * Hesap sayfasındaki silme bölümü (2.4.5, Y808). Kapalı başlar; açılınca neyin silineceği ve neyin kalacağı şifreden önce okunur.
 * Silinemeyen durumda (canlıda yok, süren abonelik, borç, internet yok) düğme kapalıdır ve nedeni üstünde yazar.
 */
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { deleteAccount, deletionStateText, readDeletionInfo, type DeletionInfo } from '../lib/accountSecurity'
import PasswordInput from './PasswordInput'

export default function DeleteAccountForm({ email, onDeleted }: { email: string; onDeleted: () => void }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [info, setInfo] = useState<DeletionInfo | null>(null)
  const [password, setPassword] = useState('')
  const [passwordError, setPasswordError] = useState('')
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  /** Enter tuşu pasif düğmeyi atlayabilir; ikinci istek gitmesin. */
  const sending = useRef(false)

  async function check() {
    setInfo(null)
    setInfo(await readDeletionInfo())
  }
  function start() {
    setOpen(true)
    void check()
  }
  function cancel() {
    setOpen(false)
    setPassword('')
    setPasswordError('')
    setFailure('')
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (sending.current || info?.state !== 'ready') return
    setFailure('')
    setPasswordError(password ? '' : t('hesap.sil.hata.sifreYaz'))
    if (!password) return
    sending.current = true
    setBusy(true)
    const r = await deleteAccount(email, password)
    if (r.deleted) return onDeleted()
    sending.current = false
    setBusy(false)
    if (r.onPassword) setPasswordError(r.error ?? '')
    else setFailure(r.error ?? '')
  }

  if (!open) {
    return (
      <section className="card mt-8 space-y-4 p-6" data-testid="hesap-sil">
        <h2 className="text-2xl">{t('hesap.sil.baslik')}</h2>
        <p className="text-base text-muted">{t('hesap.sil.aciklama')}</p>
        <button type="button" onClick={start} className="btn-ghost w-full">{t('hesap.sil.baslik')}</button>
      </section>
    )
  }
  const list = (title: string, lines: string[]) => (
    <div>
      <h3 className="text-lg">{title}</h3>
      <ul className="mt-1.5 list-disc space-y-1 pl-5 text-base text-muted">
        {lines.map((line) => <li key={line}>{line}</li>)}
      </ul>
    </div>
  )
  return (
    <form onSubmit={submit} noValidate className="card mt-8 space-y-4 p-6" data-testid="hesap-sil">
      <h2 className="text-2xl">{t('hesap.sil.baslik')}</h2>
      <p className="break-words text-base text-danger"><b>{t('hesap.sil.uyari')}</b> {t('hesap.sil.uyariMetin', { eposta: email })}</p>
      {list(t('hesap.sil.silinenler'), [
        t('hesap.sil.silinenBilgi'),
        info?.state === 'ready' && info.credits > 0 ? t('hesap.sil.silinenJeton', { sayi: info.credits }) : t('hesap.sil.silinenAbonelik'),
        t('hesap.sil.silinenOturum'),
      ])}
      {list(t('hesap.sil.kalanlar'), [t('hesap.sil.kalanKayit'), t('hesap.sil.kalanAd'), t('hesap.sil.kalanIz'), t('hesap.sil.kalanOdeme')])}
      {info === null && <p role="status" className="text-base text-muted">{t('hesap.sil.kontrol')}</p>}
      {info && info.state !== 'ready' && <p role="alert" className="text-base text-danger">{deletionStateText(info.state)}</p>}
      {info?.state === 'offline' && <button type="button" onClick={() => void check()} className="btn-ghost w-full">{t('hesap.sil.yenidenDene')}</button>}
      {info?.state === 'ready' && (
        <PasswordInput
          testId="hesap-sil-sifre" label={t('hesap.sil.sifre')} value={password} error={passwordError} disabled={busy} autoComplete="current-password"
          onChange={(v) => { setPassword(v); setPasswordError(''); setFailure('') }}
        />
      )}
      {failure && <p role="alert" className="text-base text-danger">{failure}</p>}
      {/* İki düğme eşit boydadır: silmek vazgeçmekten kolay görünmesin. */}
      <div className="grid gap-3 sm:grid-cols-2">
        <button type="button" onClick={cancel} disabled={busy} className="btn-ghost disabled:opacity-60">{t('hesap.sil.iptal')}</button>
        <button type="submit" disabled={busy || info?.state !== 'ready'} className="btn-danger disabled:opacity-60">
          {busy ? t('hesap.bekleyin') : t('hesap.sil.onayla')}
        </button>
      </div>
    </form>
  )
}
