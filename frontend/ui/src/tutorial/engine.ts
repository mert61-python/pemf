// Author: mertaygn, cglrgrkn
/**
 * SHP-23 (1) (A:G8.1) — ÖĞRETİCİ MOTORU (saf indirgeyici). Senaryo `DENETIM\ZINCIR\ux\ogretici.md` §2 ortak adım davranışı:
 *  - beklenen dokunuş: vurgulanan GERÇEK öğe (`hedef` = o öğenin testID'si) — dokununca öğe kendi işini tanıtım verisiyle yapar, sonraki adım;
 *  - yanlış yere dokunuş: hiçbir şey olmaz, "Şuraya dokunun ↑"; 3. yanlışta [Benim yerime yap];
 *  - [‹ Geri] (ilk adımda yok) · [Atla] (bölümü bitirir) · [Tanıtımdan çık]; Enter = sonraki, Esc = çık, Android geri = ‹ Geri;
 *  - DIL-3 (Y565): her bölüm dizisinin başında İLK açılışta bir kez dil sorusu ("?" ile yeniden oynatmada SORULMAZ).
 * Bölüm (V1–V7 / VT1–VT4 A:G8.2; araştırma + ev sahibi + Gösterim B:G8.3) yalnız VERİ: `Bolum` — motor bölümden bağımsız.
 */
import type { UserMode } from "@/context/UserModeContext";
import type { OrnekAraclari } from "@/tutorial/exampleTools";
import type { OrnekTuru } from "@/tutorial/ExampleAlert";
import type { TanitimDurumu } from "@/tutorial/tourCard";
import type { RouteKey } from "@/types/domain";

/** Adımın nasıl ilerlediği: öğeye dokunma (`hedef`) ya da balon düğmesi (İleri / Anladım / Bitir). */
export type Beklenen = "hedef" | "ileri" | "anladim";

/**
 * Vurgulanan GERÇEK öğe: testID ya da — testID'si olmayan öğede — erişilebilir ADI (ekran okuyucu etiketi, yoksa yazısı; `kap` verilirse o
 * testID'li kabın içinde). Ad ürünle AYNI katalog anahtarından gelir → düğmenin adı değişince hedef de değişir (kapı: bolumler testi).
 * `kapsayan`: verilen öğelerin HEPSİNİ içeren en küçük kutu (tek öğede hemen üstündeki kutu) — kendi testID'si / adı olmayan satır ve kartlar için.
 * `ilk`: sıradakilerden ekranda OLAN ilki — yeri düzene göre değişen öğe için (`sections/historyMenu.ts`).
 */
export type Hedef = string | { ad: () => string; kap?: string } | { kapsayan: Hedef[] } | { ilk: Hedef[] };

export interface Adim {
  /** Kalıcı kimlik (kaldığı yer bununla değil sırayla tutulur; kimlik kapı testleri içindir). */
  id: string;
  /** Adımın ekranı — motor bu rotaya gezinir (null = olduğu yerde). */
  ekran: RouteKey | null;
  /** Vurgulanan GERÇEK öğe (kalıcı kapı: o ekranda VAR). null = vurgu yok (yalnız balon). */
  hedef: Hedef | null;
  /** Balonun SÖZ ETTİĞİ öteki öğeler (INC-A-69 (3)): vurgulanmaz ama karartmanın altında da kalmaz. Yalnız anılan, basılınca bölümden çıkaran
   *  düğme buraya YAZILMAZ. Kapı: `bolumler.G82.hedefler` → METNIN_OGELERI. */
  goster?: Hedef[];
  /** Balon metni — bölüm dosyası DEĞİŞMEZ anahtarla çağırır (`() => i18n.t("ogreticiVeteriner.v1.a1")`; K-3: dinamik anahtar YOK, profil başına
   *  AYRI ad alanı). Çizim anında çağrılır → dil değişince yeni dilde. */
  metin: () => string;
  beklenen: Beklenen;
  /** Dokunuş adımı GERÇEKTEN oldu mu — örnek kartın durumundan (ör. seans başladı). Tanımlıysa öğeye dokunmak tek başına ilerletmez: arada
   *  onay penceresi olabilir. Adıma girerken zaten doğruysa ([‹ Geri] ile dönüş) [İleri] görünür. */
  tamam?: (tanitim: TanitimDurumu) => boolean;
  /** Dokunuşun örnek kart üstündeki karşılığı — [Benim yerime yap] ve dokunuşun dinlenemediği telefonda [İleri] bunu yapar;
   *  kaldığı yerden sürdürürken önceki adımların `yap`ı yeniden uygulanır (örnek kart o adıma gelinmiş hâle gelir). */
  yap?: (a: OrnekAraclari) => void;
  /** Hedef metin kutusuysa ve kullanıcı BOŞ bıraktıysa [İleri] bu örnek metni yazar (web) — zorunlu alan boş kalıp sonraki "Kaydet" adımı takılmasın. */
  yaz?: () => string;
  /** Bu adımın öğesi, aynı bölümün ŞU adımının açtığı form / sekme / pencerede (o adımın kimliği). Yarıda bırakılan bölüm sürdürülürken form
   *  kapalıdır → oradan başlanır (INC-A-69 (4)). Kapı: `bolumler.G82.hedefler` → SURDURME. */
  acan?: string;
  /** Balonun içinde «ÖRNEK» kartı (Y709: ACİL DURDUR kilidi, teyitsiz durdurma ve yapay zekâ sonucu SAHTELENMEZ, yalnız gösterilir). */
  ornek?: OrnekTuru;
  /** YALNIZ Gösterim kipi (INC-A-64 (2)): adımın profili — motor o profile geçer. Normal bölümde profil değişince tanıtım kapanır. */
  profil?: Exclude<UserMode, null>;
}

export type Cihaz = "masaustu" | "telefon";

export interface Bolum {
  id: string;
  /** Bölümün başlığı — "Tanıtımlar" listesinde (değişmez anahtarla çağrılır; K-3). */
  baslik: () => string;
  /** Hangi ekranların başlığındaki "?" bu bölümü oynatır. */
  ekranlar: RouteKey[];
  /** Bu kurulumda oynatılabilir mi (ör. yalnız cihazın kendi ekranında olan bölüm). Liste her çizimde yeniden sorar; yoksa her yerde. */
  kosul?: () => boolean;
  /** Başlangıç sahnesi: tanıtım açılır açılmaz (ör. örnek seans sürüyor olsun). */
  hazirla?: (a: OrnekAraclari) => void;
  adimlar: Adim[];
}

export interface MotorDurumu {
  bolum: Bolum | null;
  adim: number;
  yanlis: number;
  /** DIL-3: dil sorusu bekleniyor (bölümün ilk adımından ÖNCE). */
  dilSorusu: boolean;
  /** Son bölüm nasıl bitti (kayıt için): "bitti" (son adım) · "atlandi" · "cikildi" · null (sürüyor / hiç başlamadı). */
  son: "bitti" | "atlandi" | "cikildi" | null;
  /** Çıkışta kaldığı adım (kaldığı yerden sürer). */
  kaldigiAdim: number;
}

export type Eylem =
  | { tur: "basla"; bolum: Bolum; dilSor: boolean; adim?: number }
  | { tur: "dilSecildi" }
  | { tur: "ileri" }
  | { tur: "geri" }
  | { tur: "atla" }
  | { tur: "cik" }
  | { tur: "yanlis" }
  | { tur: "hedefDokundu"; hedef: Hedef | null }
  | { tur: "sifirla" };

/** 3. yanlış dokunuşta balona [Benim yerime yap] gelir. */
export const BENIM_YERIME_ESIGI = 3;

export const BOS_MOTOR: MotorDurumu = { bolum: null, adim: 0, yanlis: 0, dilSorusu: false, son: null, kaldigiAdim: 0 };

function bitir(d: MotorDurumu, son: "bitti" | "atlandi" | "cikildi"): MotorDurumu {
  return { ...BOS_MOTOR, son, kaldigiAdim: son === "cikildi" ? d.adim : 0 };
}

export function motor(d: MotorDurumu, e: Eylem): MotorDurumu {
  if (e.tur === "basla") {
    const son = e.bolum.adimlar.length - 1;
    const adim = Math.min(Math.max(0, e.adim ?? 0), Math.max(0, son));
    return { ...BOS_MOTOR, bolum: e.bolum, adim, dilSorusu: e.dilSor };
  }
  if (e.tur === "sifirla") return BOS_MOTOR;
  if (!d.bolum) return d;
  if (e.tur === "cik") return bitir(d, "cikildi");
  if (e.tur === "atla") return bitir(d, "atlandi");
  if (d.dilSorusu) return e.tur === "dilSecildi" ? { ...d, dilSorusu: false } : d;
  const adim = d.bolum.adimlar[d.adim];
  const sonraki = (): MotorDurumu =>
    d.adim >= d.bolum!.adimlar.length - 1 ? bitir(d, "bitti") : { ...d, adim: d.adim + 1, yanlis: 0 };
  switch (e.tur) {
    case "ileri":
      return adim.beklenen === "hedef" ? d : sonraki();
    case "hedefDokundu":
      return adim.beklenen === "hedef" && adim.hedef === e.hedef ? sonraki() : d;
    case "geri":
      return d.adim > 0 ? { ...d, adim: d.adim - 1, yanlis: 0 } : d;
    case "yanlis":
      return { ...d, yanlis: d.yanlis + 1 };
    default:
      return d;
  }
}

/** Kaldığı yerden sürdürürken gösterilecek adım: öğesini başka bir adım açıyorsa o adım (zincirleme); tanınmayan / ileriyi gösteren `acan` yok sayılır. */
export function surdurulecekAdim(b: Bolum, adim: number): number {
  const acan = b.adimlar[adim]?.acan;
  const i = acan ? b.adimlar.findIndex((a) => a.id === acan) : -1;
  return i >= 0 && i < adim ? surdurulecekAdim(b, i) : adim;
}

/** O anki adım (yoksa null). */
export function etkinAdim(d: MotorDurumu): Adim | null {
  return d.bolum && !d.dilSorusu ? d.bolum.adimlar[d.adim] ?? null : null;
}
