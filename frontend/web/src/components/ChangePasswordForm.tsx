// Author: mertaygn, cglrgrkn
/** Hesap sayfasındaki şifre değiştirme formu (2.4.5 #39). Mevcut şifre sunucuda gerçekten sınanır (`lib/accountSecurity`). */
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { changePassword } from '../lib/accountSecurity'
import { SIFRE_KURALI, sifreGecerliMi } from '../lib/authErrors'
import PasswordInput from './PasswordInput'

type Field = 'current' | 'next' | 'repeat'
const EMPTY: Record<Field, string> = { current: '', next: '', repeat: '' }

export default function ChangePasswordForm({ email }: { email: string }) {
  const { t } = useTranslation()
  const [values, setValues] = useState(EMPTY)
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({})
  const [failure, setFailure] = useState('')
  const [done, setDone] = useState(false)
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)
  /** Enter tuşu pasif düğmeyi atlayabilir; ikinci istek gitmesin. */
  const sending = useRef(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (sending.current) return
    const missing: Partial<Record<Field, string>> = {}
    if (!values.current) missing.current = t('hesap.sifre.hata.mevcutYaz')
    if (!sifreGecerliMi(values.next)) missing.next = t('hesap.hata.sifreZayif', { aciklama: SIFRE_KURALI.aciklama })
    else if (values.next === values.current) missing.next = t('hesap.hata.sifreAyni')
    if (values.repeat !== values.next) missing.repeat = t('hesap.hata.sifrelerEslesmiyor')
    setErrors(missing)
    setFailure('')
    setDone(false)
    if (Object.keys(missing).length > 0) return
    sending.current = true
    setBusy(true)
    const r = await changePassword(email, values.current, values.next)
    sending.current = false
    setBusy(false)
    if (r.ok) {
      setValues(EMPTY)
      setVisible(false)
      setDone(true)
    } else if (r.field) setErrors({ [r.field]: r.error })
    else setFailure(r.error ?? '')
  }

  const field = (name: Field, label: string) => (
    <PasswordInput
      testId={`sifre-${name}`} label={label} value={values[name]} error={errors[name]} visible={visible} disabled={busy}
      autoComplete={name === 'current' ? 'current-password' : 'new-password'}
      // Program giriş ekranı baştaki / sondaki boşluğu atar: yeni şifrede boşluk kalırsa program o şifreyi hiç kabul etmezdi.
      onChange={(v) => { setValues((o) => ({ ...o, [name]: name === 'current' ? v : v.trim() })); setErrors({}); setFailure(''); setDone(false) }}
    />
  )

  return (
    <form onSubmit={submit} noValidate className="card mt-8 space-y-4 p-6" data-testid="sifre-formu">
      <h2 className="text-2xl">{t('hesap.sifre.baslik')}</h2>
      {field('current', t('hesap.sifre.mevcut'))}
      {field('next', t('hesap.sifirla.yeniSifre'))}
      <p className="text-base text-muted">{SIFRE_KURALI.aciklama}</p>
      {field('repeat', t('hesap.sifirla.yeniSifreTekrar'))}
      <label className="tap flex items-center gap-2 text-base">
        <input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} className="h-5 w-5" />
        {t('hesap.sifre.goster')}
      </label>
      <p className="text-base text-muted">{t('hesap.sifre.digerCihazlar')}</p>
      {failure && <p role="alert" className="text-base text-danger">{failure}</p>}
      {done && <p role="status" className="text-base text-success">{t('hesap.sifre.degisti')}</p>}
      <button type="submit" disabled={busy} className="btn-primary w-full disabled:opacity-60">
        {busy ? t('hesap.bekleyin') : t('hesap.sifre.baslik')}
      </button>
    </form>
  )
}
