/**
 * I18N-P1 · site-12a-sayfa — ana sayfa, özellikler, destek, 404, ekran görüntüleri galerisi, başlatıcı maketi, kök hata ekranı ve
 * `index.html` başlığı/açıklaması. GERÇEK bileşenler (sunucu tarafı çizim), gerçek katalog.
 * Türkçe (bayrak kapalı) göç öncesiyle BAYT BAYT aynı metin (altın tablo = eski kaynak dizgileri); bayrak açık + İngilizce seçilince
 * her satırın İngilizcesi görünür ve Türkçesi KALMAZ. WS1 (Y767 "kabin önde") metinleri TR DEĞİŞTİ: altın tablo yeni onaylı metinlerdir. Her çift, ilgili çeviri kaldırılırsa / Türkçe değer bozulursa KIRMIZI olur.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import INDEX_HTML from '../../../index.html?raw'

;(globalThis as { __PEMF_I18N_KATI__?: boolean }).__PEMF_I18N_KATI__ = true
const depo = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => (depo.has(k) ? depo.get(k)! : null),
  setItem: (k: string, v: string) => void depo.set(k, String(v)),
  removeItem: (k: string) => void depo.delete(k),
})
const meta = {
  content: '',
  setAttribute(ad: string, deger: string) {
    if (ad === 'content') this.content = deger
  },
}
const belge = {
  documentElement: { lang: '' },
  title: '',
  querySelector: (s: string) => (s === 'meta[name="description"]' ? meta : null),
}
vi.stubGlobal('document', belge)

const i18nMod = await import('../index')
const dilMod = await import('../lang')
const { createElement } = await import('react')
const { renderToString } = await import('react-dom/server')
const { MemoryRouter } = await import('react-router-dom')
const Home = (await import('../../pages/Home')).default
const Features = (await import('../../pages/Features')).default
const Support = (await import('../../pages/Support')).default
const NotFound = (await import('../../pages/NotFound')).default
const AppScreenshots = (await import('../../components/AppScreenshots')).default
const LauncherMock = (await import('../../components/LauncherMock')).default
const { ErrorBoundary } = await import('../../components/ErrorBoundary')
const { AuthProvider } = await import('../../context/AuthContext')
const { AuthModalProvider } = await import('../../context/AuthModal')
const { COMPANY, PATCH } = await import('../../config')

const temizle = (h: string) => h.replace(/<!-- -->/g, '')
const ciz = (bilesen: unknown) =>
  renderToString(createElement(MemoryRouter, null, createElement(AuthProvider, null, createElement(AuthModalProvider, null, createElement(bilesen as never)))))
const cizHata = () => {
  const eb = new ErrorBoundary({ children: null })
  eb.state = { hasError: true }
  return renderToString(eb.render() as never)
}

/**
 * Çizilen HTML'in metin düğümleri (React'in `<!-- -->` ayracıyla ayrılmış HAM düğümleri) + öznitelik değerleri. Eşleşme TAM düğüm eşitliğidir: "Ekranlarla tanıyın!" (bozuk değer), alt metne
 * gömülü başlık ya da çıplak anahtar adı sızması YAKALANIR. `~` önekli dizgi (öznitelik içi parça) alt dizgi olarak aranır.
 */
const dugumler = (h: string): Set<string> => {
  const s = new Set<string>(h.split(/<[^>]*>/))
  for (const m of h.matchAll(/="([^"]*)"/g)) s.add(m[1])
  return s
}
const var_ = (h: string, d: Set<string>, s: string) => (s.startsWith('~') ? temizle(h).includes(s.slice(1)) : d.has(s))

type Cift = [tr: string, en: string]
const SHOTS: Cift[] = [
  ['Profil Seçimi', 'Profile Selection'],
  ['Evcil Hayvan Sahibi · Veteriner · Araştırma', 'Pet Owner · Veterinarian · Research'],
  ['Kedi ön değerlendirmesi', 'Cat preliminary assessment'],
  ['Fotoğraf, miyavlama ve belirtiler', 'Photo, meowing and symptoms'],
  ['Yapay zekâ ile ön değerlendirme', 'AI preliminary assessment'],
  ['Görüntü, ses ve sinyal modelleri', 'Image, audio and signal models'],
  ['Süren seans', 'Running session'],
  ['Kalan süre ve ACİL DURDUR', 'Remaining time and EMERGENCY STOP'],
  ['Cihaz Kontrolü', 'Device Control'],
  ['7 bobin, frekans ve süre ayarı', '7 coils, frequency and duration settings'],
  ['Canlı İzleme Paneli', 'Live Monitoring Panel'],
  ['Seans ve sensör ölçümleri', 'Session and sensor measurements'],
  ['Hasta Veritabanı', 'Patient Database'],
  ['Klinik içi hasta ve seans kaydı', 'In-clinic patient and session records'],
  ['Geçmiş', 'History'],
  ['Biten seanslar ve analizler', 'Finished sessions and analyses'],
]
const GALERI: Cift[] = [
  ['Telefon, kabinin kumandası', 'The phone is the cabin’s remote control'],
  ['Telefonu, bilgisayardaki karekodu okutarak bir kez eşlersiniz; kodu elle de yazabilirsiniz. Seansı telefondan izler, ayarlar ve durdurursunuz; klinikteki bilgisayar açık olmalıdır.', 'You pair the phone once by scanning the QR code on the computer; you can also type the code. You watch, set and stop the session from the phone; the computer in the clinic must be on.'],
  ['Telefon uygulamasından ekran görüntüleri', 'Screenshots from the phone app'],
  ['Önceki', 'Previous'],
  ['Sonraki', 'Next'],
  ['← kaydırın →', '← swipe →'],
  ['PEMF Vet — Profil Seçimi', 'PEMF Vet — Profile Selection'],
  ...SHOTS,
]
const MAKET: Cift[] = [
  ['Hazır!', 'Ready!'],
  ['PEMF Vet kuruldu', 'PEMF Vet is installed'],
  ['Evcil Hayvan Sahibi', 'Pet Owner'],
  ['Araştırma Modu', 'Research Mode'],
  ['Veteriner Hekim', 'Veterinarian'],
  ['Başlat', 'Start'],
  ['Profilleri değiştir', 'Change profiles'],
  ['Ayarlar', 'Settings'],
  ['Destek', 'Support'],
]
const HOME: Cift[] = [
  ['Kabinin içini görerek seans yapın', 'See inside the cabin while the session runs'],
  ['PEMF Vet, hayvanlar için yedi bobinli manyetik alan (PEMF) kabinini çalıştıran bilgisayar programıdır. Seansı siz başlatırsınız; program süreyi sayar, alanı gösterir, sonucu hastanın kartına yazar.', 'PEMF Vet is the computer program that runs a seven-coil magnetic field (PEMF) cabin for animals. You start the session; the program counts the time, shows the field and writes the result to the patient’s card.'],
  ['PEMF Vet’i İndir', 'Download PEMF Vet'],
  ['Kabinim yok, ne yapabilirim?', 'I have no cabin. What can I do?'],
  ['Yedi bobinli kabinin çizimi: iki bobin tabanın altında, iki bobin tavanın üstünde, birer bobin arkada, sağda ve solda. İçinde bir kedi oturuyor.', 'Drawing of the seven-coil cabin: two coils under the floor, two above the ceiling, and one each at the back, right and left. A cat is sitting inside.'],
  ['Kabininiz var mı?', 'Do you have a cabin?'],
  ['Var: seans ve deney yaparsınız', 'Yes: you run sessions and experiments'],
  ['Yok: yine de deneyebilirsiniz', 'No: you can still try the program'],
  ['Veteriner hekim', 'Veterinarian'],
  ['Hastayı seçer, frekansı ve süreyi görür, seansı başlatırsınız. Biten seans hastanın geçmişine yazılır.', 'You choose the patient, see the frequency and the duration, and start the session. A finished session is written to the patient’s history.'],
  ['Hastalar ekranı: örnek hastaların listesi; yanda Pamuk’un kartı ve son seansları', 'Patients screen: the list of example patients, with Pamuk’s card and recent sessions beside it'],
  ['Araştırmacı', 'Researcher'],
  ['Fantomu kabine koyar, programın önerisini onaylayıp deneyi başlatırsınız. Petri deneyinin ayarlarını şimdilik elle girersiniz. Böbrek RNA, tomografi ve patoloji analizleri kabin istemez.', 'You put the phantom in the cabin, approve the program’s suggestion and start the experiment. For now you enter the settings of a well plate experiment by hand. Kidney RNA, tomography and pathology analyses do not need the cabin.'],
  ['Araştırma ana ekranı: yeni deney kartı ve son deneyler', 'Research home screen: the new experiment card and recent experiments'],
  ['Evcil hayvan sahibi', 'Pet owner'],
  ['Kedinizin yüz fotoğrafındaki ağrı işaretlerine baktırır, miyavlamasını kaydedersiniz. Sonuç ön değerlendirmedir, teşhis değildir; kararı veteriner hekiminiz verir. Şimdilik yalnız kediler için.', 'You let the program look for signs of pain in a photo of your cat’s face and record its meowing. The result is a preliminary assessment, not a diagnosis; your veterinarian makes the decision. For cats only for now.'],
  ['Kedi ön değerlendirme ekranı: yüz, miyavlama ve belirti seçenekleri, altında dosya seçme düğmesi', 'Cat preliminary assessment screen: face, meow and symptom options, with the button for choosing a file below'],
  ['Yalnız bakmak isteyen', 'Just looking'],
  ['Gösterim kipi bir seansı örnek verilerle baştan sona oynatır. Gerçek cihaz çalışmaz, kayıt yazılmaz.', 'Demo mode plays a session from start to finish with example data. No real device runs and no record is written.'],
  ['Gösterim kipi: ekranı adım adım anlatan açıklama balonu', 'Demo mode: a bubble that explains the screen step by step'],
  ['Seans sürerken ekranda ne görürsünüz?', 'What do you see while a session runs?'],
  ['Bilgisayardaki seans telefonda da görünür. Telefon, klinikteki bilgisayar açıkken ona bağlanır.', 'The session on the computer is also visible on the phone. The phone connects to the computer in the clinic while that computer is on.'],
  ['Bilgisayar ekranı: Pamuk için süren seans, geçen ve kalan süre, Durdur ve ACİL DURDUR düğmeleri', 'Computer screen: a running session for Pamuk with elapsed and remaining time, and the Stop and EMERGENCY STOP buttons'],
  ['Telefon ekranı: aynı seansın kalan süresi ve ACİL DURDUR düğmesi', 'Phone screen: the remaining time of the same session and the EMERGENCY STOP button'],
  ['Kalan süre', 'Remaining time'],
  ['Seans, ayarladığınız süre dolunca kendiliğinden biter.', 'The session ends on its own when the duration you set is up.'],
  ['ACİL DURDUR', 'EMERGENCY STOP'],
  ['Seans sürerken her ekranda durur. Bir dokunuş yedi bobinin hepsini durdurur.', 'It stays on every screen while a session runs. One tap stops all seven coils.'],
  ['Bobinlerin durumu', 'State of the coils'],
  ['Kabin çiziminde çalışan bobin sarı yanar, bağlı olmayan kesik çizgili görünür.', 'On the cabin drawing a running coil lights up yellow and a disconnected one is dashed.'],
  ['Kurulum üç adım', 'Three steps to install'],
  ['Kurmadan önce bilin', 'Know before you install'],
  ['Kabin', 'Cabin'],
  ['Ücret', 'Price'],
  ['Test aşamasında bütün profiller ücretsizdir.', 'During the test phase all profiles are free.'],
  ['Bilgisayar', 'Computer'],
  ['8 GB RAM (yapay zekâ modelleri için 16 GB önerilir)', '8 GB RAM (16 GB recommended for AI models)'],
  ['4–12 GB boş disk — kesin boyut seçtiğiniz profil sayısına göre değişir', '4–12 GB free disk space — the exact size depends on the number of profiles you select'],
  ['Telefon', 'Phone'],
  ['Yakında', 'Coming soon'],
  ['İnternet', 'Internet'],
  ['Kurulum ve güncelleme için gerekir. Seans internetsiz de çalışır.', 'Needed for installation and updates. Sessions also run without internet.'],
  ['Kayıtlar', 'Records'],
  ['Hasta kayıtları kendi bilgisayarınızda şifreli durur.', 'Patient records stay encrypted on your own computer.'],
  ['Seans için yedi bobinli PEMF kabini gerekir; kabin bilgisayara USB kablosuyla bağlanır. Kabini sormak için ', 'Sessions need the seven-coil PEMF cabin; the cabin connects to the computer with a USB cable. To ask about the cabin, '],
  ['bize yazın', 'write to us'],
  ['~subject=PEMF%20kabini%20hakk%C4%B1nda', '~subject=About%20the%20PEMF%20cabin'],
  ['Test aşamasında ücretsiz, kart istenmez. ', 'Free during the test phase, no card required. '],
  ['Windows 10 / 11 ve Android.', 'Windows 10 / 11 and Android.'],
]
const OZELLIKLER: Cift[] = [
  ['Programın içinde neler var?', 'What is inside the program?'],
  ['Seanstan hasta kaydına, kedi ön değerlendirmesinden fantom deneyine kadar her şey tek uygulamada. Görüntüler programın kendisinden alındı; hayvan adları örnektir.', 'From sessions to patient records, from cat preliminary assessment to phantom experiments, everything is in one app. The images were taken from the program itself; the animal names are examples.'],
  ['Kısaca', 'At a glance'],
  ['Ekran ekran', 'Screen by screen'],
  ['Seansı siz ayarlar, siz başlatırsınız', 'You set up the session and you start it'],
  ['Frekansı, süreyi ve bobinleri elle girin ya da literatürden hazır bir ayar seçin. Süre dolunca seans kendiliğinden biter; ACİL DURDUR yedi bobini birden durdurur.', 'Enter the frequency, duration and coils by hand or choose a preset from the literature. The session ends on its own when the time is up; EMERGENCY STOP stops all seven coils at once.'],
  ['Seans ekranı, Manuel sekmesi: frekans, süre ve yedi bobin için ayarlar', 'Session screen, Manual tab: settings for frequency, duration and seven coils'],
  ['Sık kullandığınız ayarı kaydedin', 'Save the setting you use often'],
  ['Ayara bir ad verin, sonraki seansta yeniden yükleyin. Yüklemek seansı başlatmaz: değerleri görür, Başlat’a siz basarsınız.', 'Give the setting a name and load it again for the next session. Loading does not start the session: you see the values and press Start yourself.'],
  ['Kayıtlı ayarlar listesi: her ayarın yanında Yükle düğmesi; sağda şimdiki ayarı kaydetme kutusu', 'List of saved settings, each with a Load button; on the right, the box for saving the current setting'],
  ['Program kendini anlatır', 'The program explains itself'],
  ['Her ekranın kısa bir tanıtımı vardır; soru işaretine basınca yeniden açılır. Gösterim kipi bir seansı örnek verilerle baştan sona oynatır: gerçek cihaz çalışmaz, kayıt yazılmaz. Tek profil kurduysanız Gösterim kipi Ayarlar’dadır.', 'Every screen has a short tour; press the question mark to open it again. Demo mode plays a session from start to finish with example data: no real device runs and no record is written. If you installed a single profile, Demo mode is in Settings.'],
  ['Her hayvanın kartı ve geçmişi', 'A card and a history for every animal'],
  ['Biten seans ve analiz hayvanın geçmişine yazılır. Kayıtlar bilgisayarınızda şifreli durur.', 'A finished session or analysis is written to the animal’s history. Records stay encrypted on your computer.'],
  ['Geçmiş ekranı: biten seansların tarihi, süresi ve sonucu', 'History screen: date, duration and result of finished sessions'],
  ['Kediler için yapay zekâ ile ön değerlendirme', 'AI preliminary assessment for cats'],
  ['Yüz fotoğrafındaki ağrı işaretlerine bakar, miyavlamayı dinler, gördüğünüz belirtilerden olası durumları sıralar. Sonuç ön değerlendirmedir, teşhis değildir; kararı veteriner hekim verir.', 'It looks for signs of pain in a photo of the face, listens to the meowing and lists possible conditions from the symptoms you see. The result is a preliminary assessment, not a diagnosis; the veterinarian makes the decision.'],
  ['AI Pro: program önerir, siz onaylarsınız', 'AI Pro: the program suggests, you approve'],
  ['Kabin kamerası kedinin ve seçtiğiniz organın yerini bulur, program bobinler için bir öneri hazırlar. Siz onaylamadan hiçbir bobin çalışmaz. Kedi kabinden çıkarsa bobinler durur; siz “Sürdür”e basmadan yeniden çalışmaz. Yalnız kediler için ve Veteriner Hekim profilindedir. Sanal kartla denendi; gerçek kart ve gerçek hayvanla henüz denenmedi.', 'The cabin camera finds the cat and the organ you choose, and the program prepares a suggestion for the coils. No coil runs until you approve it. If the cat leaves the cabin, the coils stop and do not run again until you press “Resume”. It is only for cats and only in the Veterinarian profile. Tested with a simulated board; not yet tested with a real board or a real animal.'],
  ['Seans ekranı, AI Pro sekmesi: hedef organ, frekans ve AI Pro Başlat düğmesi', 'Session screen, AI Pro tab: target organ, frequency and the Start AI Pro button'],
  ['Fantom ve petri deneyleri', 'Phantom and well plate experiments'],
  ['Fantomu kabine koyarsınız; kamera tümörü bulur, program bir öneri hazırlar, siz onaylayınca deney başlar. Petri plakasında kuyuları da bulur; petri deneyinin ayarlarını şimdilik elle girersiniz. Böbrek RNA, tomografi ve patoloji analizleri kabin istemez.', 'You put the phantom in the cabin; the camera finds the tumor, the program prepares a suggestion, and the experiment starts when you approve it. It also finds the wells on a well plate; for now you enter the settings of a well plate experiment by hand. Kidney RNA, tomography and pathology analyses do not need the cabin.'],
  ['Tek pencereden yönetim', 'Manage everything from a single window'],
  ['Cihaz durumu, anlık ölçümler, seans başlatma ve güncellemeler tek ekranda. Uygulama ve yapay zekâ modelleri kendiliğinden güncel kalır.', 'Device status, live measurements, starting sessions and updates on a single screen. The app and the AI models stay up to date on their own.'],
  ['Kabininiz olmasa da kurup bakabilirsiniz', 'You can install it and look around even without a cabin'],
  ['Gösterim kipi örnek bir seansı oynatır; kurulum ve güncellemeler otomatiktir.', 'Demo mode plays an example session; installation and updates are automatic.'],
  ['PEMF Vet’i İndir', 'Download PEMF Vet'],
  [`Son güncelleme · v${PATCH.version}`, `Latest update · v${PATCH.version}`],
  ['Seans için yedi bobinli PEMF kabini gerekir; kabin bilgisayara USB kablosuyla bağlanır. Kabini sormak için ', 'Sessions need the seven-coil PEMF cabin; the cabin connects to the computer with a USB cable. To ask about the cabin, '],
  ['bize yazın', 'write to us'],
  ['~subject=PEMF%20kabini%20hakk%C4%B1nda', '~subject=About%20the%20PEMF%20cabin'],
]
const DESTEK: Cift[] = [
  ['Sık sorulan sorular', 'Frequently asked questions'],
  ['Kabin, kurulum, seans ve üyelik hakkında en çok merak edilenler.', 'The most common questions about the cabin, installation, sessions and membership.'],
  ['Başlamadan önce', 'Before you start'],
  ['Seans', 'Session'],
  ['Üyelik', 'Membership'],
  ['Hâlâ yardıma mı ihtiyacınız var?', 'Still need help?'],
  // D6.31 (B-7.15): yanıt süresi plan karşılaştırmasının en uzun süresine (Başlangıç "2 iş günü") indirildi — TR DEĞİŞTİ
  ['Kurulum, abonelik ya da kliniğinize özel çözümler için bize yazın; en geç iki iş günü içinde dönüş yapıyoruz.', 'Write to us for installation, subscription or clinic-specific solutions; we reply within two business days at the latest.'],
  ['PEMF Vet’i İndir', 'Download PEMF Vet'],
  ['Hafta içi 09:00–18:00 arası ulaşabilirsiniz; e-postalara en geç iki iş günü içinde dönüyoruz.', 'You can reach us on weekdays between 09:00 and 18:00; we reply to emails within two business days at the latest.'],
]
const BULUNAMADI: Cift[] = [
  ['Sayfa yok', 'No such page'],
  ['Sayfa bulunamadı', 'Page not found'],
  ['Aradığınız sayfa taşınmış veya hiç var olmamış olabilir. Aşağıdaki bağlantılardan devam edebilirsiniz.', 'The page you are looking for may have been moved or may never have existed. You can continue from the links below.'],
  ['Ana sayfaya dön', 'Back to the home page'],
]
const HATA: Cift[] = [
  ['Bir şeyler ters gitti', 'Something went wrong'],
  ['Sayfa yüklenirken beklenmeyen bir hata oluştu. Sayfayı yenilemeyi deneyin; sorun sürerse ', 'An unexpected error occurred while loading the page. Try reloading the page; if the problem continues, write to '],
  ['~</a> adresine yazın.', '~</a>.'],
  ['~subject=Site%20hatas%C4%B1', '~subject=Site%20error'],
  ['Sayfayı yenile', 'Reload the page'],
  ['Ana sayfaya dön', 'Back to the home page'],
]
/** Aynı Türkçe dizgi, başka (henüz göçmemiş) kaynaktan da çizilir: config.ts LAUNCHER_STEPS başlığı (site-12c-config göçünde bu satır SİLİNİR). */
const BASKA_KAYNAK_12C = new Set<string>(['PEMF Vet’i indirin'])
const SAYFALAR: [ad: string, ciz: () => string, ciftler: Cift[]][] = [
  ['AppScreenshots', () => ciz(AppScreenshots), GALERI],
  ['LauncherMock', () => ciz(LauncherMock), MAKET],
  ['Home', () => ciz(Home), HOME],
  ['Features', () => ciz(Features), OZELLIKLER],
  ['Support', () => ciz(Support), DESTEK],
  ['NotFound', () => ciz(NotFound), BULUNAMADI],
  ['ErrorBoundary', () => cizHata(), HATA],
]

const indexBaslik = /<title>([^<]*)<\/title>/.exec(INDEX_HTML)![1]
const indexAciklama = /name="description"\s+content="([^"]*)"/.exec(INDEX_HTML)![1]

afterEach(async () => {
  dilMod.__bayrakTestiAyarla(null)
  await i18nMod.dilSec('tr')
})

describe('site-12a-sayfa', () => {
  for (const [ad, cizici, ciftler] of SAYFALAR) {
    it(`${ad} · Türkçe (bayrak kapalı): göç öncesiyle aynı metin`, () => {
      const h = cizici()
      const d = dugumler(h)
      for (const [tr] of ciftler) expect(var_(h, d, tr), `${ad}: ${tr}`).toBe(true)
    })

    it(`${ad} · bayrak AÇIK + İngilizce: her satır İngilizce, Türkçe kalmaz`, async () => {
      dilMod.__bayrakTestiAyarla(true)
      await i18nMod.dilSec('en')
      const h = cizici()
      const d = dugumler(h)
      for (const [tr, en] of ciftler) {
        expect(var_(h, d, en), `${ad} EN: ${en}`).toBe(true)
        // Aynı satırın Türkçesi KALMAMALI (başka kaynaktan çizilenler hariç)
        if (BASKA_KAYNAK_12C.has(tr)) continue
        expect(var_(h, d, tr), `${ad} TR kaldı: ${tr}`).toBe(false)
      }
    })
  }

  it('ErrorBoundary · e-posta bağlantısı iki dilde de yerinde ve adresi gösterir', async () => {
    for (const dil of ['tr', 'en'] as const) {
      dilMod.__bayrakTestiAyarla(dil === 'en')
      await i18nMod.dilSec(dil)
      const h = cizHata()
      expect(h).toContain(`href="mailto:${COMPANY.email}?subject=`)
      expect(h).toContain(`>${COMPANY.email}</a>`)
    }
  })

  it('index.html başlığı ve açıklaması: Türkçe değer statik dosyayla BAYT BAYT aynı; İngilizce seçilince çalışma anında değişir', async () => {
    // modül yüklenirken (bayrak kapalı, tr) yazıldı
    expect(belge.title).toBe(indexBaslik)
    expect(meta.content).toBe(indexAciklama)
    dilMod.__bayrakTestiAyarla(true)
    await i18nMod.dilSec('en')
    expect(belge.title).toBe('PEMF Vet — Veterinary PEMF Therapy Software')
    expect(belge.title).not.toMatch(/[çğıöşüÇĞİÖŞÜ]/)
    expect(meta.content).toMatch(/^PEMF Vet: the computer program that runs a seven-coil/)
    expect(meta.content).not.toMatch(/[çğıöşüÇĞİÖŞÜ]/)
    await i18nMod.dilSec('tr')
    expect(belge.title).toBe(indexBaslik)
    expect(meta.content).toBe(indexAciklama)
  })
})
