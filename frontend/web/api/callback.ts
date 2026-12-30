// Author: mertaygn, cglrgrkn
/* GET/POST /api/callback — iyzico ödeme sonrası buraya yönlendirir (token). Aboneliği retrieve ile
   AUTHORITATIVE çeker → Supabase subscriptions'a yazar → kullanıcıyı sonuç sayfasına redirect eder.
   user_id: YALNIZ retrieve.conversationId (initialize'da set edildi) — D3.21: `?uid` tek başına KABUL EDİLMEZ. */
import type { VercelRequest, VercelResponse } from './_types/vercel.js'
import { upsertSubscription, mapIyzicoStatus, jetonDonemYenile, JETON_HAKLARI } from './_lib/util.js'
import { subRetrieveByToken, planMeta, abonelikVerisi, donemSonu } from './_lib/iyzico.js'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const body = (req.body ?? {}) as Record<string, string>
  const token = String(body.token || (req.query?.token as string) || '')
  const uidQuery = String((req.query?.uid as string) || '')

  if (!token) return res.redirect(302, '/pricing?checkout=error')

  try {
    const r = await subRetrieveByToken(token)
    // IDOR: `?uid=` KİMLİKSİZ bir sorgu parametresidir ve eskiden conversationId boşsa doğrudan
    // user_id olarak GÜVENİLİYORDU. Geçerli bir iyzico token'ı ele geçiren biri, aboneliği
    // istediği kullanıcıya yazdırabilir; `subscriptions.user_id` PRIMARY KEY olduğundan bu,
    // kurbanın satırını EZER (Pro+ → düşük tier "downgrade" saldırısı). Otorite iyzico'dan
    // dönen conversationId'dir; uid yalnız onunla BİREBİR eşleşirse yedek olarak kabul edilir.
    const conversationId = String(r.conversationId ?? '')
    if (uidQuery && conversationId && uidQuery !== conversationId) {
      console.error('callback: uid/conversationId uyuşmuyor — istek reddedildi', { conversationId })
      return res.redirect(302, '/pricing?checkout=error')
    }
    // D3.21 (B-7.7): fail-closed — iyzico yanıtında conversationId YOKSA `?uid` (kimliksiz sorgu parametresi) tek başına KABUL
    // EDİLMEZ; eskiden `conversationId || uidQuery` yedeği aboneliği istenen kullanıcının satırına yazdırıyordu (FREE_MODE'da uykuda).
    if (!conversationId) {
      console.error('callback: iyzico yanıtında conversationId yok — kullanıcı belirlenemedi, yazılmadı')
      return res.redirect(302, '/pricing?checkout=error')
    }
    const userId = conversationId
    // TA T1: iyzico v2 checkout sonucu abonelik alanlarını `data` içinde taşır (conversationId üst düzeyde) — bkz. abonelikVerisi.
    const a = abonelikVerisi(r)
    const meta = planMeta(String(a.pricingPlanReferenceCode ?? ''))
    const subRef = String(a.referenceCode ?? '')
    const custRef = String(a.customerReferenceCode ?? '')
    const status = mapIyzicoStatus(String(a.subscriptionStatus ?? ''))

    if (userId && meta && subRef && (status === 'active' || status === 'trialing')) {
      const donem = donemSonu(a)
      await upsertSubscription({
        user_id: userId,
        tier: meta.tier,
        status,
        addons: meta.research ? ['research'] : [],
        stripe_subscription_id: subRef, // iyzico subscriptionReferenceCode (sütun yeniden kullanıldı)
        stripe_customer_id: custRef, // iyzico customerReferenceCode
        // TA T1 (Y292-1): ödenmiş dönemin sonu — iptal / gecikmede erişim bu ana dek sürer. Bilinemezse alan YAZILMAZ.
        ...(donem ? { current_period_end: donem } : {}),
        updated_at: new Date().toISOString(),
      })
      // TOKEN-SYSTEM Adım 3 (2026-08-22): jeton hakkı plandan gelir. ⚠️ Yükleme PATLARSA
      // ABONELİK YAZIMI GERİ ALINMAZ ve kullanıcı yine success görür: parasını ödemiştir;
      // hakkı olmadan bırakmak yerine hata loglanır, destek elle yükler. `kullandikca` gibi
      // aylık hakkı olmayan planlarda çağrı hiç yapılmaz (JETON_HAKLARI'nda yoktur).
      try {
        const hak = JETON_HAKLARI[meta.tier]
        /* istanbul ignore else -- SAVUNMA: JETON_HAKLARI planMeta'nın verebileceği her katmanı (pro / pro_plus) karşılar */
        if (hak) await jetonDonemYenile(userId, hak)
      } catch (e) {
        console.error('callback: jeton yüklenemedi (abonelik YAZILDI — elle yükleme gerekir)', {
          userId,
          tier: meta.tier,
          e,
        })
      }
      return res.redirect(302, '/download?checkout=success')
    }
    // GÖZLEMLENEBİLİRLİK: ödeme alınmış ama alan eşlemesi tutmamış olabilir (plan referans kodu
    // env'de tanımsız, conversationId boş, status beklenmedik). Eskiden sessizce 'incomplete'e
    // yönlendiriliyordu → para tahsil edilmiş kullanıcı hakkı olmadan kalıyor ve GERİYE DÖNÜK
    // teşhis için hiçbir iz bulunmuyordu. Sırları değil, yalnız eşleme alanlarını logla.
    console.error('callback: abonelik yazılamadı', {
      hasUserId: !!userId,
      planRef: String(r.pricingPlanReferenceCode ?? ''),
      planResolved: !!meta,
      subRef,
      status,
    })
    return res.redirect(302, '/pricing?checkout=incomplete')
  } catch (e) {
    console.error('callback error', e)
    return res.redirect(302, '/pricing?checkout=error')
  }
}
