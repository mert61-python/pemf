// Author: mertaygn, cglrgrkn
/**
 * SHP-22 (D:G6a) — expo-notifications KÖPRÜSÜ: paketi İÇE ALAN TEK DOSYA (kapı `cihazBildirimi.bulutPushYok.test.ts`).
 * =============================================================================================================
 *  · YALNIZ Android'de yüklenir (tembel `require`): web'de paket `UnavailabilityError` atar / uyarı basar, iOS derlenmiyor (K-d9).
 *  · YEREL bildirim: `scheduleNotificationAsync` + `trigger: { channelId }` (hemen) ya da `timeInterval` (telefonun alarmı, BLD-9). Bulut push / jeton kaydı YOK (Y566) — push jeton
 *    API'leri bu dosyada da ÇAĞRILMAZ; kapı kaynakta yasaklar.
 *  · Üç kanal (BLD-K): Güvenlik (yüksek, sesli) · Seans (varsayılan) · Bilgi (düşük, sessiz).
 *  · HİÇBİR işlev fırlatmaz: bildirim bir KOLAYLIKTIR, ACİL DURDUR / seans akışını bozamaz (hata günlüğe, sonuç `false` / durum).
 * Bağımlılık `mod` argümanıyla verilir (test sahtesi); verilmezse Android'de paket yüklenir.
 */
import { Platform } from "react-native";
import { BILDIRIM_KANALLARI, bildirimTanimlayici, kanalKimligi, type BildirimKanali, type BildirimKarari, type BildirimHedefi, type Ceviri } from "@/services/cihazBildirimi";

/** expo-notifications'tan kullanılan dar yüzey (tip bağımlılığı paketin kendisine bağlanmaz — web derlemesi paketi görmez). */
export interface ExpoBildirimModulu {
  AndroidImportance: { HIGH: number; DEFAULT: number; LOW: number };
  setNotificationHandler: (h: unknown) => void;
  setNotificationChannelAsync: (id: string, kanal: Record<string, unknown>) => Promise<unknown>;
  scheduleNotificationAsync: (istek: Record<string, unknown>) => Promise<string>;
  cancelScheduledNotificationAsync: (identifier: string) => Promise<void>;
  dismissNotificationAsync: (identifier: string) => Promise<void>;
  getPermissionsAsync: () => Promise<{ granted?: boolean; status?: string; canAskAgain?: boolean }>;
  requestPermissionsAsync: () => Promise<{ granted?: boolean; status?: string; canAskAgain?: boolean }>;
  addNotificationResponseReceivedListener: (fn: (yanit: unknown) => void) => { remove: () => void };
}

let _yuklu: ExpoBildirimModulu | null | undefined;

/** Android'de paketi yükler (bir kez); başka platformda ya da yüklenemezse `null`. */
export function expoBildirimModulu(platform: string = Platform.OS): ExpoBildirimModulu | null {
  if (platform !== "android") return null;
  if (_yuklu === undefined) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      _yuklu = require("expo-notifications") as ExpoBildirimModulu;
    } catch {
      _yuklu = null;
    }
  }
  return _yuklu;
}

/** Yalnız test: önbelleği sıfırlar. */
export function __koprusuSifirla(): void {
  _yuklu = undefined;
}

function _onem(mod: ExpoBildirimModulu, kanal: BildirimKanali): number {
  if (kanal === "guvenlik") return mod.AndroidImportance.HIGH;
  if (kanal === "seans") return mod.AndroidImportance.DEFAULT;
  return mod.AndroidImportance.LOW;
}

/** Üç kanalı (adları kullanıcının dilinde) kurar + ön planda gösterim kuralını ayarlar. Başarı `true`. */
export async function kanallariKur(t: Ceviri, mod: ExpoBildirimModulu | null = expoBildirimModulu()): Promise<boolean> {
  if (!mod) return false;
  try {
    // Bu işleyici YALNIZ uygulama öndeyken sorulur: `bildirimKarari`yle aynı kural — önde telefona yalnız Güvenlik düşer. Alarmla
    // planlanmış haber (BLD-9) karardan SONRA, uygulama öne gelmişken çalabilir → son söz burada. Kanalı bilinmeyen haber gösterilir.
    mod.setNotificationHandler({
      handleNotification: async (n: unknown) => {
        const kanal = (n as { request?: { content?: { data?: { kanal?: unknown } } } } | undefined)?.request?.content?.data?.kanal;
        const goster = kanal !== "seans" && kanal !== "bilgi";
        return { shouldShowBanner: goster, shouldShowList: goster, shouldPlaySound: goster, shouldSetBadge: false };
      },
    });
    for (const kanal of BILDIRIM_KANALLARI) {
      await mod.setNotificationChannelAsync(kanalKimligi(kanal), {
        name: t(`bildirim.kanal.${kanal}`),
        importance: _onem(mod, kanal),
        ...(kanal === "bilgi" ? { sound: null } : {}),
        ...(kanal === "guvenlik" ? { vibrationPattern: [0, 400, 200, 400], bypassDnd: false } : {}),
      });
    }
    return true;
  } catch (e) {
    console.warn("bildirim kanalları kurulamadı (uygulama içi zil sürer)", e);
    return false;
  }
}

export type IzinDurumu = "verildi" | "reddedildi" | "sorulmadi" | "desteklenmiyor";

function _durum(s: { granted?: boolean; status?: string; canAskAgain?: boolean } | null | undefined): IzinDurumu {
  if (s?.granted || s?.status === "granted") return "verildi";
  // INC-D-53 (PLT-5): Android ilk retten sonra bir kez daha sormaya izin verir (`canAskAgain`) → "İzin ver" düğmesi KALIR.
  if (s?.status === "denied" && s.canAskAgain !== true) return "reddedildi";
  return "sorulmadi";
}

export async function izinDurumu(mod: ExpoBildirimModulu | null = expoBildirimModulu()): Promise<IzinDurumu> {
  if (!mod) return "desteklenmiyor";
  try {
    return _durum(await mod.getPermissionsAsync());
  } catch {
    return "sorulmadi";
  }
}

/** İzni ister (Android 13+ sistem penceresi). Nedeni söyleyen kart (`BildirimIzinKarti`) çağırır — açılışta kendiliğinden SORULMAZ. */
export async function izinIste(mod: ExpoBildirimModulu | null = expoBildirimModulu()): Promise<IzinDurumu> {
  if (!mod) return "desteklenmiyor";
  try {
    return _durum(await mod.requestPermissionsAsync());
  } catch {
    return "sorulmadi";
  }
}

/**
 * Kararı yerel bildirim olarak gösterir (aynı `identifier` var olanı DEĞİŞTİRİR); `gecikmeSn` verilirse telefonun alarmıyla o kadar sonra
 * (uygulama uyusa da çalar). Gösterildi / planlandıysa `true`; fırlatmaz. INC-D-77 (6): izin yokken Android haberi SESSİZCE atar ve hata
 * dönmez → "gösterildi" sayılmaz (izin okunamazsa denenir).
 */
export async function bildirimGoster(
  k: BildirimKarari,
  mod: ExpoBildirimModulu | null = expoBildirimModulu(),
  gecikmeSn?: number,
): Promise<boolean> {
  if (!mod) return false;
  try {
    const izin = await mod.getPermissionsAsync().catch(() => null);
    if (izin && _durum(izin) !== "verildi") return false;
    await mod.scheduleNotificationAsync({
      identifier: k.identifier,
      content: { title: k.baslik, body: k.govde, data: { hedef: k.hedef, kanal: k.kanal } },
      trigger: { channelId: k.kanalId, ...(gecikmeSn ? { type: "timeInterval", seconds: gecikmeSn, repeats: false } : {}) },
    });
    return true;
  } catch (e) {
    console.warn("cihaz bildirimi gösterilemedi (zil sürer)", e);
    return false;
  }
}

/** Bekleyen alarmı iptal eder ve gösterilmiş bildirimi kaldırır (artık doğru değilse); yoksa sessiz. Fırlatmaz. */
export async function bildirimKaldir(kimlik: string, mod: ExpoBildirimModulu | null = expoBildirimModulu()): Promise<boolean> {
  if (!mod) return false;
  try {
    await mod.cancelScheduledNotificationAsync(bildirimTanimlayici(kimlik)); // ÖNCE alarm: kaldırırken çalmasın
    await mod.dismissNotificationAsync(bildirimTanimlayici(kimlik));
    return true;
  } catch (e) {
    console.warn("eski bildirim kaldırılamadı", e);
    return false;
  }
}

/** Bildirime dokunulunca hedef ekran (`kontrol` / `eslesme` / `gecmis`). Henüz ÇAĞIRANI YOK: ekran değiştirme `PemfApp`'in gezinmesini
 *  ister; o bağlanana dek dokunma yalnız uygulamayı öne getirir. Dönen işlev dinlemeyi bırakır. */
export function dokunmaDinle(
  fn: (hedef: BildirimHedefi) => void,
  mod: ExpoBildirimModulu | null = expoBildirimModulu(),
): () => void {
  if (!mod) return () => undefined;
  try {
    const abone = mod.addNotificationResponseReceivedListener((yanit) => {
      const hedef = (yanit as { notification?: { request?: { content?: { data?: { hedef?: unknown } } } } })?.notification?.request?.content
        ?.data?.hedef;
      if (hedef === "kontrol" || hedef === "eslesme" || hedef === "gecmis") fn(hedef);
    });
    return () => abone.remove();
  } catch {
    return () => undefined;
  }
}
