// Author: mertaygn, cglrgrkn
/** /hesap — «Hesabım» sayfası: şifre değiştirme (2.4.5 #39) ve hesap silme (Y808). Girişsiz açılırsa giriş penceresi önerilir. */
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import ChangePasswordForm from '../components/ChangePasswordForm'
import DeleteAccountForm from '../components/DeleteAccountForm'
import { useAuth } from '../context/AuthContext'
import { useAuthModal } from '../context/AuthModal'

export default function Account() {
  const { t } = useTranslation()
  const { email, loading, signOut } = useAuth()
  const { requireAuth } = useAuthModal()
  /** Silinen hesabın adresi: çıkış bitince form gider, yerine sonuç yazar; başka hesapla girilince kaybolur. */
  const [deleted, setDeleted] = useState<string | null>(null)
  return (
    <section className="mx-auto max-w-xl px-5 py-20">
      <h1 className="text-4xl">{t('hesap.hesabim')}</h1>
      {loading ? (
        <p className="mt-3 text-muted">{t('hesap.bekleyin')}</p>
      ) : email && email !== deleted ? (
        <>
          <p className="mt-3 break-words text-muted">{t('hesap.sayfa.girisli', { eposta: email })}</p>
          {/* `key`: başka hesaba geçilince yarım kalan form öteki hesaba taşınmaz. */}
          <ChangePasswordForm key={email} email={email} />
          <DeleteAccountForm key={`sil-${email}`} email={email} onDeleted={() => { setDeleted(email); void signOut() }} />
        </>
      ) : deleted ? (
        <p role="status" className="mt-3 text-success">{t('hesap.sil.silindi')}</p>
      ) : (
        <>
          <p className="mt-3 text-muted">{t('hesap.sayfa.girisGerekli')}</p>
          <button type="button" onClick={() => requireAuth(undefined, 'account')} className="btn-primary mt-6">{t('hesap.girisYap')}</button>
        </>
      )}
    </section>
  )
}
