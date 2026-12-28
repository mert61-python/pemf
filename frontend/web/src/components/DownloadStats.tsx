// Author: mertaygn, cglrgrkn
import { useEffect, useState } from 'react'
import { fetchUsageStats, type UsageStats } from '../lib/usageStats'
import { useTranslation } from 'react-i18next'
import { sayi } from '../lib/cash'

/**
 * KULLANIM SAYACI (2026-08-13) — eskiden İNDİRME sayacıydı.
 *
 * ⚠️ NEDEN DEĞİŞTİ: GitHub `download_count` "kaç kişi" DEĞİL "kaç indirme"dir. Client her
 * sürümde kendini güncellerken kurulum dosyasını YENİDEN indirir → kurulu her cihaz, yeni
 * kullanıcı olmadan sayacı artırıyordu; buna kendi doğrulama indirmelerimiz de ekleniyordu.
 * Sayı bu yüzden gerçeğin üstündeydi ve dipnotta "benzersiz kullanıcı sayısı değildir" diye
 * itiraf ediliyordu. Artık kaynak Supabase `usage_counts()` RPC'si: doğrulanmış hesap sayısı.
 *
 * ⚠️ İKİ SAYI FARKLI ŞEYİ ÖLÇER, TOPLANMAZ: bir klinikte iki makine varsa "kurulu cihaz" 2,
 * aynı kişi iki makinede çalışıyorsa "kullanıcı" 1'dir. Bu yüzden tek bir "toplam" verilmez.
 *
 * Veri çekilemezse (RPC deploy edilmemiş / ağ) SAYI HİÇ gösterilmez (yeri boş kalır) — eski ya da uydurma bir
 * sayı göstermek, hiç göstermemekten daha kötüdür.
 */
export function DownloadStats() {
  const { t } = useTranslation()
  const [s, setS] = useState<UsageStats | null>(null)

  useEffect(() => {
    const ac = new AbortController()
    fetchUsageStats(ac.signal)
      .then(setS)
      .catch(/* istanbul ignore next -- SAVUNMA: fetchUsageStats REDDETMEZ (her hatayı içeride yakalayıp null döner) */ () => setS(null))
    return () => ac.abort()
  }, [])

  /* SAYI GEÇ GELİR (WS1 / Y767 madde 4): kap HER ZAMAN çizilir ve yüksekliği sabittir → sayı gelince altındaki bölüm yer
     DEĞİŞTİRMEZ (ölçülen kayma 0,163 idi). Sayı hiç gelmezse kap BOŞ kalır: metin yok, kenarlık yok — uydurma ya da eski sayı da yok. */
  return (
    <div data-testid="kullanim-sayaci" className="mt-10 min-h-40 sm:min-h-28">
      {s && s.accounts > 0 && (
        <>
          <dl className="flex flex-wrap items-baseline gap-x-10 gap-y-2">
            <Stat label={t('indirme.istatistik.kayitliKullanici')} value={s.accounts} />
            {/* ⚠️ "Kurulu cihaz TOPLAMI" BİLEREK GÖSTERİLMİYOR (2026-08-13, ölçümle):
                `get_unique_device_id()` kimliği veri kökündeki `device_id.txt`te saklar; kök silinince
                (kaldırma / yeniden kurulum) `uuid.getnode()` bu makinelerde kararsız olduğu için YENİ
                kimlik üretilir ve ESKİ satır tabloda kalır. Ölçüldü: toplam 20 / aktif 14 — aradaki 6
                satır tek bir makinenin yeniden kurulumlarıydı. Yani toplam, "kaç klinik" sorusuna
                ŞİŞMİŞ cevap verir. Son 30 günde heartbeat gönderen cihaz sayısı ise bayat satırları
                kendiliğinden eler ve gerçekten kullanımda olanı gösterir. */}
            {s.devicesActive > 0 && <Stat label={t('indirme.istatistik.aktifCihaz')} value={s.devicesActive} />}
          </dl>
          <p className="mt-2 max-w-xl text-sm text-muted">{t('indirme.istatistik.aciklama')}</p>
        </>
      )}
    </div>
  )
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-baseline gap-2.5">
      <dt className="text-muted">{label}</dt>
      <dd className="font-baslik text-3xl font-bold tabular-nums">{sayi(value)}</dd>
    </div>
  )
}
