// Author: mertaygn, cglrgrkn
import {
  createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode,
} from 'react'
import type { ParseKeys } from 'i18next'
import { useAuth } from './AuthContext'
import { Close } from '../components/Icons'
import { newPasswordProblem, SIFRE_KURALI } from '../lib/authErrors'
import { COMPANY } from '../config'
import { useTranslation } from 'react-i18next'

/** Modalın hangi akış için açıldığı — yalnız alt başlık metnini değiştirir.
 *  Opsiyonel: mevcut `requireAuth(cb)` çağrıları (ödeme, hesap düğmesi) aynen çalışır. */
export type AuthReason = 'checkout' | 'download' | 'account' | 'forgot'

/** Modalın açılış sekmesi. Masaüstü uygulaması "Hesap oluştur"dan `/register`a yönlendirir;
 *  o sayfa modalı doğrudan KAYIT sekmesinde açar (2026-09-07 saha bildirimi: bu yol 404'tü). */
export type AuthMode = 'login' | 'signup'

type ModalCtx = { requireAuth: (onAuthed?: () => void, reason?: AuthReason, mode?: AuthMode) => void }
const Ctx = createContext<ModalCtx | undefined>(undefined)

export function AuthModalProvider({ children }: { children: ReactNode }) {
  const { session, ready } = useAuth()
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState<AuthReason>('checkout')
  const [initialMode, setInitialMode] = useState<AuthMode>('login')
  const pendingRef = useRef<(() => void) | null>(null)

  const requireAuth = useCallback((onAuthed?: () => void, r: AuthReason = 'checkout', m: AuthMode = 'login') => {
    pendingRef.current = onAuthed ?? null
    setReason(r)
    setInitialMode(m)
    setOpen(true)
  }, [])

  // Giriş başarılı olur olmaz bekleyen işlemi (ör. checkout / indirme) çalıştır + kapat.
  // İndirme kapısı buna dayanır: kullanıcı giriş bitince düğmeye İKİNCİ KEZ basmaz.
  useEffect(() => {
    if (open && session) {
      const cb = pendingRef.current
      pendingRef.current = null
      setOpen(false)
      cb?.()
    }
  }, [open, session])

  return (
    <Ctx.Provider value={{ requireAuth }}>
      {children}
      {open && (
        <AuthModal
          ready={ready}
          reason={reason}
          initialMode={initialMode}
          onClose={() => {
            // Kullanıcı modalı KAPATTIYSA bekleyen işi de düşür: aksi halde daha sonra
            // (ör. hesap düğmesinden) giriş yapınca vazgeçtiği indirme kendiliğinden başlardı.
            pendingRef.current = null
            setOpen(false)
          }}
        />
      )}
    </Ctx.Provider>
  )
}

export function useAuthModal(): ModalCtx {
  const c = useContext(Ctx)
  if (!c) throw new Error('useAuthModal must be used within AuthModalProvider')
  return c
}

// Hesap tipleri — profile göre form alanları + (ileride) abonelik/erişim eşlemesi.
// `title` / `sub` katalog ANAHTARIDIR (modül düzeyi sabit; gösterimde `t(tur.title)` ile çevrilir).
type AccountType = 'individual' | 'veterinarian' | 'researcher'
const ACCOUNT_TYPES: { id: AccountType; title: ParseKeys; sub: ParseKeys; icon: string }[] = [
  { id: 'individual', title: 'baslatici.profil.ev', sub: 'hesap.tur.bireyselAlt', icon: '🐾' },
  { id: 'veterinarian', title: 'hesap.tur.veteriner', sub: 'hesap.tur.klinikAlt', icon: '🩺' },
  { id: 'researcher', title: 'hesap.tur.arastirmaci', sub: 'hesap.tur.kurumAlt', icon: '🔬' },
]

const FIELD =
  'w-full rounded-lg border border-border bg-bg-soft px-3.5 py-2.5 text-sm outline-none focus:border-primary/60'

function AuthModal({ ready, reason, initialMode = 'login', onClose }: { ready: boolean; reason: AuthReason; initialMode?: AuthMode; onClose: () => void }) {
  const { t, i18n } = useTranslation()
  const { signIn, signUp, resetPassword } = useAuth()
  const [mode, setMode] = useState<AuthMode>(initialMode)
  const [accountType, setAccountType] = useState<AccountType>('individual')
  const dialogRef = useRef<HTMLDivElement>(null)

  const [email, setEmail] = useState('')
  const [pw, setPw] = useState('')
  const [fullName, setFullName] = useState('')
  // Veteriner / klinik
  const [clinicName, setClinicName] = useState('')
  const [city, setCity] = useState('')
  const [phone, setPhone] = useState('')
  const [vetLicense, setVetLicense] = useState('')
  // Araştırmacı / kurum
  const [institution, setInstitution] = useState('')
  const [department, setDepartment] = useState('')
  const [academicTitle, setAcademicTitle] = useState('')

  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const [kapatmaOnayi, setKapatmaOnayi] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const problem = mode === 'signup' ? newPasswordProblem(pw) : null
    setMsg(null); setInfo(null); setBusy(true)
    try {
      if (mode === 'login') {
        const { error } = await signIn(email.trim(), pw)
        if (error) setMsg(error)
      } else if (problem) {
        // Kuralı SUNUCUYA bırakmak, kullanıcıya İngilizce "Password should be at least…" mesajı
        // döndürüyordu; burada Türkçe ve tam kuralı söyleyerek erken uyar.
        setMsg(problem)
      } else {
        // Rol + profil bilgilerini Supabase user_metadata'ya yaz (abonelik e-postaya bağlanır).
        const meta: Record<string, unknown> = {
          account_type: accountType,
          full_name: fullName.trim(),
        }
        if (accountType === 'veterinarian') {
          meta.clinic_name = clinicName.trim()
          meta.clinic_city = city.trim()
          meta.phone = phone.trim()
          if (vetLicense.trim()) meta.vet_license = vetLicense.trim()
        } else if (accountType === 'researcher') {
          meta.institution = institution.trim()
          meta.department = department.trim()
          if (academicTitle.trim()) meta.academic_title = academicTitle.trim()
        }
        const { error, needConfirm } = await signUp(email.trim(), pw, meta)
        if (error) setMsg(error)
        // E-posta doğrulaması açıksa kayıt oturum AÇMAZ. Bekleyen iş (indirme) pendingRef'te
        // durduğu için kullanıcı doğrulayıp AYNI modalda giriş yapınca indirme kendiliğinden
        // başlar — bunu ona söyle, yoksa "kayıt oldum ama inmedi" sanır.
        else if (needConfirm)
          setInfo(
            reason === 'download'
              ? t('hesap.bilgi.dogrulamaIndirme')
              : t('hesap.bilgi.dogrulama'),
          )
      }
    } finally {
      setBusy(false)
    }
  }

  async function handleReset() {
    if (!email.trim()) { setMsg(t('hesap.hata.epostaGirin')); return }
    setMsg(null); setInfo(null); setBusy(true)
    try {
      const { error } = await resetPassword(email.trim())
      if (error) setMsg(error)
      else setInfo(t('hesap.bilgi.sifirlamaGonderildi'))
    } finally {
      setBusy(false)
    }
  }

  /** Formda veri varsa kazara kapanmayı önle (uzun kayıt formu tek tıkla siliniyordu).
   *
   *  Metin denetimi 2026-08-20: burada tarayıcının `window.confirm` kutusu kullanılıyordu —
   *  kayıt formunun ortasında sitenin dili ve görsel kimliği tamamen kayboluyordu (aynı kural
   *  hesap menüsünde uygulanmıştı, burada atlanmıştı). Onay artık modalın İÇİNDE. */
  const requestClose = useCallback(() => {
    const dirty = [email, pw, fullName, clinicName, city, phone, vetLicense, institution, department, academicTitle]
      .some((v) => (v ?? '').trim().length > 0)
    if (dirty) { setKapatmaOnayi(true); return }
    onClose()
  }, [email, pw, fullName, clinicName, city, phone, vetLicense, institution, department, academicTitle, onClose])

  // ⚠️ DENETİM 2026-08-06 (MOBİLDE HER HARFTE KLAVYE KAPANIYORDU — sahip bildirimi):
  // Aşağıdaki efektin bağımlılığı `[requestClose]` idi. `requestClose` ise "form kirli mi"
  // bakabilmek için TÜM alanları (email, pw, fullName…) bağımlılık alır → HER TUŞ VURUŞUNDA
  // yeni kimlik → efekt yeniden kurulur → temizlikte `prevFocus.focus()`, gövdede
  // `node.focus()` çalışır ve odak input'tan diyalog kutusuna kayar. Masaüstünde "imleç
  // kaçıyor", mobilde ise klavye tamamen KAPANIYORDU (her harf için bir kez).
  // ÇÖZÜM: efekt bir KEZ kurulsun; kapatma çağrısı ref üzerinden HER ZAMAN güncel
  // `requestClose`'a gitsin (Esc yine dolu formda onay sorar — davranış aynı).
  const requestCloseRef = useRef(requestClose)
  useEffect(() => { requestCloseRef.current = requestClose }, [requestClose])

  // Esc ile kapat + odağı diyaloğa al + ODAK HAPSİ (Tab arkadaki sayfaya kaçmasın).
  useEffect(() => {
    const node = dialogRef.current
    const prevFocus = document.activeElement as HTMLElement | null
    node?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); requestCloseRef.current(); return }
      if (e.key !== 'Tab' || !node) return
      const items = node.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])',
      )
      if (items.length === 0) return
      const first = items[0], last = items[items.length - 1]
      if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
      else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      prevFocus?.focus?.()
    }
    // BOŞ bağımlılık KASITLI: efekt yalnız açılış/kapanışta çalışmalı. Buraya değişen bir
    // değer eklenirse (özellikle form state'ine bağlı bir fonksiyon) odak her tuşta sıfırlanır
    // ve mobil klavye kapanır — yukarıdaki denetim notuna bakın.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const isSignup = mode === 'signup'
  const isVet = accountType === 'veterinarian'
  const isResearch = accountType === 'researcher'

  return (
    // a11y: modal'da role/aria yoktu, Esc kapatmıyordu ve odak hapsi olmadığı için sekme tuşu
    // arkadaki sayfada geziniyordu (ekran okuyucu kullanıcısı formda olduğunu anlamıyordu).
    // Ayrıca dışa tıklama, uzun kayıt formunu UYARISIZ siliyordu → yalnız form boşken kapat.
    <div
      className="fixed inset-0 z-[100] grid place-items-start overflow-y-auto bg-black/70 p-4 sm:place-items-center"
      onMouseDown={(e) => { if (e.target === e.currentTarget) requestClose() }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-modal-title"
        tabIndex={-1}
        className="card my-auto flex max-h-[calc(100svh-2rem)] w-full max-w-md flex-col p-7"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between">
          <div>
            <h2 id="auth-modal-title" className="text-3xl">{isSignup ? t('hesap.hesapOlustur') : t('hesap.girisYap')}</h2>
            {/* Alt başlık akışa göre: indirme kapısında "aboneliğiniz tanımlanır" demek yanıltıcıydı
                (indirme ücretsiz, kart istenmiyor). */}
            <p className="mt-2 text-base leading-snug text-muted">
              {reason === 'download'
                ? t('hesap.pencere.indirmeAciklama')
                : reason === 'account' || (reason === 'forgot' && isSignup)
                  ? t('hesap.pencere.hesapAciklama')
                  : reason === 'forgot'
                    ? t('hesap.pencere.sifreAciklama')
                    : t('hesap.pencere.abonelikAciklama')}
            </p>
          </div>
          <button onClick={requestClose} className="-mt-2 -mr-2 grid h-11 w-11 shrink-0 place-items-center rounded-md text-muted hover:text-fg" aria-label={t('hesap.kapat')}>
            <Close className="h-5 w-5" />
          </button>
        </div>

        {/* Kapatma onayı MODAL İÇİNDE (eski hâli tarayıcının `confirm` kutusuydu). */}
        {kapatmaOnayi && (
          <div className="mt-4 rounded-lg border border-warning/40 bg-warning/10 p-3">
            <p className="text-sm text-warning">
              {t('hesap.pencere.kapatmaSorusu')}
            </p>
            <div className="mt-3 flex gap-2">
              <button type="button" onClick={onClose} className="btn-ghost dugme-kisa flex-1">
                {t('hesap.kapat')}
              </button>
              <button type="button" onClick={() => setKapatmaOnayi(false)} className="btn-primary dugme-kisa flex-1">
                {t('hesap.pencere.formdaKal')}
              </button>
            </div>
          </div>
        )}

        {/* Metin denetimi 2026-08-20: burada ortam değişkeni adları (VITE_SUPABASE_*) son
            kullanıcıya gösteriliyordu — klinik sahibi için hiçbir anlamı yok ve yapabileceği bir
            şey de yok. Kullanıcıya DURUMU ve ÇIKIŞ YOLUNU söyle; teknik ayrıntı konsola gider. */}
        {!ready && (
          <p className="mt-5 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning">
            {t('hesap.pencere.servisYok', { eposta: COMPANY.email })}
          </p>
        )}

        <form onSubmit={submit} className="mt-5 flex-1 space-y-3 overflow-y-auto pr-0.5">
          {/* Kayıt: hesap tipi seçimi → profile göre form alanları */}
          {isSignup && (
            <fieldset>
              <legend className="mb-2 text-base font-bold">{t('hesap.pencere.hesapTuru')}</legend>
              <div className="grid gap-2">
                {ACCOUNT_TYPES.map((tur) => {
                  const active = accountType === tur.id
                  return (
                    <button
                      type="button"
                      key={tur.id}
                      onClick={() => setAccountType(tur.id)}
                      aria-pressed={active}
                      className={`flex items-center gap-3 rounded-lg border px-3.5 py-2.5 text-left transition ${
                        active
                          ? 'border-primary/60 bg-primary/10 ring-1 ring-primary/40'
                          : 'border-border bg-bg-soft hover:border-primary/40'
                      }`}
                    >
                      <span className="text-xl leading-none">{tur.icon}</span>
                      <span className="min-w-0">
                        <span className="block text-base font-bold">{t(tur.title)}</span>
                        <span className="block text-sm text-muted">{t(tur.sub)}</span>
                      </span>
                      <span className={`ml-auto grid h-4 w-4 shrink-0 place-items-center rounded-full border ${active ? 'border-primary' : 'border-border'}`}>
                        {active && <span className="h-2 w-2 rounded-full bg-primary" />}
                      </span>
                    </button>
                  )
                })}
              </div>
            </fieldset>
          )}

          {isSignup && (
            <input
              type="text" required value={fullName} onChange={(e) => setFullName(e.target.value)}
              placeholder={t('hesap.alan.adSoyad')} autoComplete="name" className={FIELD}
            />
          )}

          <input
            type="email" required autoFocus={!isSignup} value={email} onChange={(e) => setEmail(e.target.value)}
            placeholder={isResearch ? t('hesap.alan.epostaKurumsal') : t('hesap.alan.eposta')} autoComplete="email" className={FIELD}
          />
          {/* ŞİFRE KURALI TEK KAYNAK (metin denetimi 2026-08-20): kayıt `minLength={6}` iken şifre
              yenileme ekranı "en az 8 + büyük/küçük/rakam" istiyordu → kayıtta kabul edilen şifre
              yenilemede reddediliyordu. ⚠️ Kural yalnız KAYITTA dayatılır: aynı alan girişte de
              kullanılıyor ve sahadaki eski hesaplar 6 haneli olabilir — girişte dayatmak
              kullanıcıyı kendi hesabından kilitlerdi. */}
          <input
            type="password" required
            minLength={isSignup ? SIFRE_KURALI.minUzunluk : undefined}
            value={pw} onChange={(e) => setPw(e.target.value)}
            placeholder={isSignup ? t('hesap.alan.sifreKurala', { kural: SIFRE_KURALI.aciklama.toLocaleLowerCase(i18n.language || 'tr') }) : t('hesap.alan.sifre')}
            autoComplete={isSignup ? 'new-password' : 'current-password'} className={FIELD}
          />

          {!isSignup && (
            <div className="-mt-1 text-right">
              <button type="button" onClick={handleReset} disabled={busy} className="tap text-base text-muted underline underline-offset-4 hover:text-fg disabled:opacity-60">
                {t('hesap.sifremiUnuttum')}
              </button>
            </div>
          )}

          {/* Veteriner / klinik alanları */}
          {isSignup && isVet && (
            <div className="space-y-3 rounded-lg border border-border p-3">
              <p className="text-base font-bold">{t('hesap.alan.klinikBilgileri')}</p>
              <input type="text" required value={clinicName} onChange={(e) => setClinicName(e.target.value)} placeholder={t('hesap.alan.klinikAdi')} autoComplete="organization" className={FIELD} />
              <div className="grid grid-cols-2 gap-3">
                <input type="text" required value={city} onChange={(e) => setCity(e.target.value)} placeholder={t('hesap.alan.sehir')} autoComplete="address-level2" className={FIELD} />
                <input type="tel" required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={t('hesap.alan.telefon')} autoComplete="tel" className={FIELD} />
              </div>
              <input type="text" value={vetLicense} onChange={(e) => setVetLicense(e.target.value)} placeholder={t('hesap.alan.veterinerOda')} className={FIELD} />
            </div>
          )}

          {/* Araştırmacı / kurum alanları */}
          {isSignup && isResearch && (
            <div className="space-y-3 rounded-lg border border-border p-3">
              <p className="text-base font-bold">{t('hesap.alan.kurumBilgileri')}</p>
              <input type="text" required value={institution} onChange={(e) => setInstitution(e.target.value)} placeholder={t('hesap.alan.kurumAdi')} autoComplete="organization" className={FIELD} />
              <input type="text" required value={department} onChange={(e) => setDepartment(e.target.value)} placeholder={t('hesap.alan.bolum')} className={FIELD} />
              <input type="text" value={academicTitle} onChange={(e) => setAcademicTitle(e.target.value)} placeholder={t('hesap.alan.unvan')} className={FIELD} />
            </div>
          )}

          {msg && <p className="text-base text-danger">{msg}</p>}
          {info && <p className="text-base text-primary">{info}</p>}

          <button type="submit" disabled={busy || !ready} className="btn-primary w-full disabled:opacity-60">
            {busy ? t('hesap.bekleyin') : isSignup ? t('hesap.kayitOl') : t('hesap.girisYap')}
          </button>

          {isSignup && (
            <p className="text-center text-sm leading-relaxed text-muted">
              {t('hesap.kayit.once')}{' '}
              <a href="/kvkk" target="_blank" rel="noreferrer" className="text-fg underline underline-offset-4">{t('hesap.kayit.kvkk')}</a>,{' '}
              <a href="/kullanim-sartlari" target="_blank" rel="noreferrer" className="text-fg underline underline-offset-4">{t('hesap.kayit.kullanimSartlari')}</a>{t('hesap.kayit.ve')}{' '}
              <a href="/gizlilik" target="_blank" rel="noreferrer" className="text-fg underline underline-offset-4">{t('hesap.kayit.gizlilik')}</a>{t('hesap.kayit.sonrasi')}
            </p>
          )}
        </form>

        {/* `gap-1`: `.tap` esnek kutudur, sorunun sonundaki boşluğu yutar ("Hesabınız yok mu?Kayıt olun"). */}
        <div className="mt-4 shrink-0 text-center text-base text-muted">
          {mode === 'login' ? (
            <button onClick={() => { setMode('signup'); setMsg(null); setInfo(null) }} className="tap gap-1 hover:text-fg">
              {t('hesap.hesabinizYok')}<span className="font-bold text-primary">{t('hesap.kayitOlun')}</span>
            </button>
          ) : (
            <button onClick={() => { setMode('login'); setMsg(null); setInfo(null) }} className="tap gap-1 hover:text-fg">
              {t('hesap.hesabinizVar')}<span className="font-bold text-primary">{t('hesap.girisYapin')}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
