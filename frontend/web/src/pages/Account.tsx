// Author: mertaygn, cglrgrkn
/** /hesap — «Hesabım» sayfası (2.4.5 #39): şifre değiştirme. Girişsiz açılırsa giriş penceresi önerilir, giriş bitince sayfa dolar. */
import { useTranslation } from 'react-i18next'
import ChangePasswordForm from '../components/ChangePasswordForm'
import { useAuth } from '../context/AuthContext'
import { useAuthModal } from '../context/AuthModal'

export default function Account() {
  const { t } = useTranslation()
  const { email, loading } = useAuth()
  const { requireAuth } = useAuthModal()
  return (
    <section className="mx-auto max-w-xl px-5 py-20">
      <h1 className="text-4xl">{t('hesap.hesabim')}</h1>
      {loading ? (
        <p className="mt-3 text-muted">{t('hesap.bekleyin')}</p>
      ) : email ? (
        <>
          <p className="mt-3 break-words text-muted">{t('hesap.sayfa.girisli', { eposta: email })}</p>
          {/* `key`: başka hesaba geçilince yarım kalan form öteki hesaba taşınmaz. */}
          <ChangePasswordForm key={email} email={email} />
        </>
      ) : (
        <>
          <p className="mt-3 text-muted">{t('hesap.sayfa.girisGerekli')}</p>
          <button type="button" onClick={() => requireAuth(undefined, 'account')} className="btn-primary mt-6">{t('hesap.girisYap')}</button>
        </>
      )}
    </section>
  )
}
