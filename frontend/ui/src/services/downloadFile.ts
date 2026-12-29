// Author: mertaygn, cglrgrkn
/**
 * dosyaIndir — kimlikli dosya indirme/dışa aktarma (geçmiş raporları).
 *
 * ⚠️ EKRANDAN ÇIKARILDI (2026-09-11): mantık artık üç gerçek dala sahip (yerel backend /
 * tarayıcı blob / native paylaşım) ve her dalın kendi sessiz-başarısızlık riski var.
 * Ekran dosyasının içinde kaldığı sürece test edilemiyordu — arıza da tam bu yüzden
 * sahada bulundu.
 */
import { Alert, Platform } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";

// GÜVENLİK (YÜKSEK fix): Raporu X-API-Key HEADER'ı ile indir → cihaz MASTER token'ı URL'de
// (tarayıcı geçmişi / sunucu & Cloudflare tünel erişim-logları / PDF disk-cache) SIZMASIN. Eski
// `withToken` token'ı ?token= olarak URL'e koyuyordu (Linking header gönderemediği için). Şimdi:
// Web → fetch+blob+<a> indir; Native → FileSystem.downloadAsync+header → paylaş menüsü. Token hep header'da.
import { backendBuMakinede } from "@/services/backendPlace";
import { authHeaders } from "@/services/apiClient";
import { guvensizBaglantiBildir, isCleartextAllowed } from "@/services/plainHttpGate";
import { indirmeTanitimdaMi } from "@/services/tourGateway";
import { clearReportCacheOnReturn, reportCacheDir } from "@/services/reportCache";
import { startJob } from "@/services/toastBridge";
import { uygulamaIciOnay } from "@/services/okBridge";
import i18n from "i18next";
import { canOpenFiles, openFile } from "../../modules/file-opener";

export { backendBuMakinede };

type Toast = (m: string, t?: "success" | "error" | "info") => void;

/** Dosya adında kullanılamayan (ya da `file://` adresini bozan) her karakter "_" olur; harfler — Türkçe harfler dahil — kalır. */
const safeFileName = (name: string): string => name.replace(/[\\/:*?"<>|%#\s]/g, "_");

/** BG21: adı sunucu verir ("PEMF_Rapor_Şeker_2026-12-28.pdf"); Türkçe harfli ad `filename*=utf-8''…` ile gelir. Başlık yoksa çağıranın adı. */
function serverFileName(disposition: string | null | undefined, fallback: string): string {
  const encoded = /filename\*=utf-8''([^;]+)/i.exec(disposition ?? "")?.[1];
  const plain = /filename="?([^";]+)"?/i.exec(disposition ?? "")?.[1];
  try {
    return safeFileName(encoded ? decodeURIComponent(encoded) : plain ?? fallback);
  } catch {
    return safeFileName(fallback);
  }
}

/** BG88: sunucunun yazdığı neden ("Diskte yer yok …") varsa o, yoksa durum kodlu genel ileti gösterilir. */
async function failureReason(body: () => Promise<unknown>, otherwise: string): Promise<string> {
  try {
    const reply = (await body()) as { detail?: unknown } | null;
    if (typeof reply?.detail === "string" && reply.detail) return reply.detail;
  } catch {
    // gövde okunamadı → genel ileti
  }
  return otherwise;
}

/** BG92: aynı dosya inerken ya da ineli bir saniye olmamışken gelen ikinci basış ikinci dosyayı istemez (çift dokunuş iki PDF bırakıyordu). */
const REPEAT_PRESS_MS = 1000;
/**
 * H4-B.3: takılan indirme o dosyanın düğmesini sayfa yenilenene dek kilitliyordu. Sunucunun yanıtı için, sonra dosyanın gelmesi için ayrı ayrı bu
 * kadar beklenir. Yalnız tarayıcı `fetch`i: telefonda indirme kütüphanesinin kendi süre sınırı vardır.
 */
const WAIT_LIMIT_MS = 120_000;
const downloads = new Map<string, number>();

export async function downloadFileWithAuth(
  url: string,
  filename: string,
  toast?: Toast,
  /** UX-051: bilgisayarda dosya Raporlar klasörüne yazılınca çağıranın KENDİ bildirimi (varsayılan ileti seans geçmişindeki klasör satırının
   * yolunu söyler — INC-D-49: "Geçmiş › Seanslar'da «Dışa aktar ▾» …"; ev sahibi profilinde seanslar sekmesi yok). Verilmezse varsayılan ileti. */
  secenek?: { kaydedildi?: (ad: string) => void },
): Promise<void> {
  // INC-A-58 (1): tanıtımda rapor istenmez (gerçek geçmişin dosyası örnek ekrandan inmesin) ve olmayan dosya için "kaydedildi" DENMEZ.
  if (indirmeTanitimdaMi(url)) {
    toast?.(i18n.t("ogretici.gecit.raporYok"), "info");
    return;
  }
  // D3.39 (B-6.1): rapor indirmesi de düz-HTTP kapısından — üç dal da (masaüstü / tarayıcı / native) X-API-Key + hasta raporu taşır.
  // Genel bir http adresine istek GÖNDERİLMEZ; kullanıcıya bir kez söylenir.
  if (!isCleartextAllowed(url)) {
    guvensizBaglantiBildir(url);
    return;
  }
  // ⚠️ D2-3.2 (2-D incelemesi): başlıklar apiClient'in TEK kaynağından — X-API-Key + (güvenli tabanda) operatör jetonu. Eskiden
  // yalnız X-API-Key gidiyordu; S-D.1 (O-A3.7) sonrası kayıtlı operatörlü klinikte PIN'le seçilmiş hekimin "Tümünü Excel/CSV İndir"i
  // jetonsuz sayılıp 428 alıyordu ("İndirilemedi (428)."). Kapı: screens/__tests__/AllCsvOperatorToken.D2_3_2.web.test.tsx
  const headers: Record<string, string> = authHeaders();
  const blockedUntil = downloads.get(url) ?? 0;
  if (Date.now() < blockedUntil) {
    // Dosya yeni indiyse "başlatıldı" iletisi zaten ekrandadır; iniyorsa basışın neden bir şey yapmadığı söylenir.
    if (blockedUntil === Infinity) toast?.(i18n.t("seans.indir.suruyor"), "info");
    return;
  }
  downloads.set(url, Infinity);
  // GK6 YENİ-8: bu dosyanın önceki denemesinden kalan hata kapanır; yoksa "kaydedildi" iletisi onun altında yutulur.
  const show: Toast = startJob(`download:${url}`, (m, tur) => toast?.(m, tur));
  let done = false;
  const wait = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const restartWait = () => {
    clearTimeout(timer);
    timer = setTimeout(() => wait.abort(), WAIT_LIMIT_MS);
  };
  const request = async (address: string): Promise<Response> => {
    restartWait();
    const res = await fetch(address, { headers, signal: wait.signal });
    restartWait();
    return res;
  };
  try {
    done = await (Platform.OS === "web" ? downloadOnWeb(url, filename, request, show, secenek?.kaydedildi) : downloadOnPhone(url, filename, headers, show));
  } catch {
    const dakika = WAIT_LIMIT_MS / 60_000;
    if (!wait.signal.aborted) show(i18n.t("seans.indir.hata"), "error");
    // Bilgisayarda dosyayı sunucu yazar: beklemek bırakılsa da rapor sonradan klasöre düşebilir (H4 üçüncü tur, not a).
    else show(backendBuMakinede() ? i18n.t("seans.indir.sureDolduRaporlar", { dakika }) : i18n.t("seans.indir.sureDoldu", { dakika }), "error");
  } finally {
    clearTimeout(timer);
    // Başarısız indirme hemen yeniden denenebilir.
    if (done) downloads.set(url, Date.now() + REPEAT_PRESS_MS);
    else downloads.delete(url);
  }
}

/** Dosya kullanıcıya ulaştıysa `true`. */
async function downloadOnWeb(
  url: string,
  filename: string,
  request: (address: string) => Promise<Response>,
  toast: Toast,
  saved: ((ad: string) => void) | undefined,
): Promise<boolean> {
  // ── MASAÜSTÜ YOLU: dosyayı backend diske yazsın, biz yolunu söyleyelim ──────────
  if (backendBuMakinede()) {
    const ayirac = url.includes("?") ? "&" : "?";
    const res = await request(`${url}${ayirac}kaydet=1`);
    if (!res.ok) {
      toast(await failureReason(() => res.json(), i18n.t("seans.indir.kaydedilemediDurum", { status: res.status })), "error");
      return false;
    }
    const g = await res.json().catch((e: unknown) => {
      if ((e as Error).name === "AbortError") throw e; // süre doldu, sunucu "beklenmeyen yanıt" vermiş sayılmaz
      return null;
    });
    if (g?.status === "success" && g?.yol) {
      // Y342: backend artık masaüstüne DEĞİL `~/PEMF Vet/Raporlar`a yazar (OneDrive dışı) — bildirim klasörü ve açma yolunu söyler.
      if (saved) saved(String(g.ad ?? safeFileName(filename)));
      else toast(i18n.t("seans.indir.raporlaraKaydedildi", { ad: g.ad }), "success");
      return true;
    }
    if (g?.status === "bos") { toast(g.mesaj || i18n.t("seans.gecmis.disaAktarilacakYok"), "info"); return false; }
    // ⚠️ SESSİZ DÜŞME YOK: sunucu beklenmedik bir şey döndürdüyse operatöre SÖYLE.
    toast(i18n.t("seans.indir.sunucuBeklenmeyen"), "error");
    return false;
  }
  const res = await request(url);
  if (!res.ok) {
    toast(await failureReason(() => res.json(), i18n.t("seans.indir.indirilemediDurum", { status: res.status })), "error");
    return false;
  }
  // ⚠️ "Veri bulunamadi" 200 + text/plain olarak dönüyor: eskiden bu da dosya olarak
  // indiriliyordu (içinde o metin yazan bir .csv). Kayıt yoksa TOAST göster, dosya ÜRETME.
  const tur = res.headers.get("content-type") || "";
  if (tur.startsWith("text/plain")) {
    toast((await res.text()).slice(0, 200) || i18n.t("seans.gecmis.disaAktarilacakYok"), "info");
    return false;
  }
  const safeName = serverFileName(res.headers.get("content-disposition"), filename);
  const blob = await res.blob();
  const objUrl = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = objUrl; a.download = safeName;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(objUrl), 10000);
  // ⚠️ Başarı bildirimi ŞART: tarayıcı indirme çubuğu gizliyse (ya da bir kabuk
  // `<a download>`i yutuyorsa) operatörün elinde HİÇBİR ipucu kalmıyordu.
  toast(i18n.t("seans.indir.baslatildi", { safeName }), "success");
  return true;
}

/** DA-48: PDF önce sorulur (açmak için dosyayı başka uygulamaya göndermek gerekmesin); açamayan telefonda ve öteki türlerde doğrudan paylaşılır. */
function askOpenOrShare(name: string): Promise<"open" | "share" | "cancel"> {
  if (!canOpenFiles() || !name.toLowerCase().endsWith(".pdf")) return Promise.resolve("share");
  let share = false;
  const inApp = uygulamaIciOnay({
    baslik: i18n.t("seans.indir.hazir"), govde: name, tur: "onay",
    vazgecEtiketi: i18n.t("ortak.kapat"), onayEtiketi: i18n.t("seans.indir.ac"), ikinci: { etiket: i18n.t("seans.indir.paylas"), sec: () => { share = true; } },
  });
  if (inApp) return inApp.then((open) => (open ? "open" : share ? "share" : "cancel"));
  return new Promise((resolve) => {
    Alert.alert(i18n.t("seans.indir.hazir"), name, [
      { text: i18n.t("ortak.kapat"), style: "cancel", onPress: () => resolve("cancel") },
      { text: i18n.t("seans.indir.paylas"), onPress: () => resolve("share") },
      { text: i18n.t("seans.indir.ac"), onPress: () => resolve("open") },
    ]);
  });
}

/** Dosya kullanıcıya ulaştıysa (ya da kullanıcı pencereyi kapattıysa) `true`. */
async function downloadOnPhone(url: string, filename: string, headers: Record<string, string>, toast: Toast): Promise<boolean> {
  const dir = reportCacheDir();
  await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
  const requested = safeFileName(filename);
  const result = await FileSystem.downloadAsync(url, `${dir}${requested}`, { headers });
  const header = (name: string) => Object.entries(result.headers ?? {}).find(([k]) => k.toLowerCase() === name)?.[1];
  let uri = result.uri;
  let opened = false;
  try {
    const text = () => FileSystem.readAsStringAsync(result.uri);
    if (result.status !== 200) {
      toast(await failureReason(async () => JSON.parse(await text()), i18n.t("seans.indir.indirilemedi")), "error");
      return false;
    }
    if (header("content-type")?.startsWith("text/plain")) {
      toast((await text()).slice(0, 200) || i18n.t("seans.gecmis.disaAktarilacakYok"), "info");
      return false;
    }
    const name = serverFileName(header("content-disposition"), filename);
    if (name !== requested) {
      await FileSystem.moveAsync({ from: uri, to: `${dir}${name}` });
      uri = `${dir}${name}`;
    }
    const choice = await askOpenOrShare(name);
    if (choice === "cancel") return true;
    if (choice === "open") {
      opened = await openFile(await FileSystem.getContentUriAsync(uri), "application/pdf");
      if (opened) {
        clearReportCacheOnReturn();
        return true;
      }
      toast(i18n.t("seans.indir.acanYok"), "info");
    }
    if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri);
    else toast(i18n.t("seans.indir.indirildi", { safeName: name }), "success");
    return true;
  } finally {
    // #84 (KVKK): paylaşım/indirme SONRASI önbellekteki hasta-raporu PDF'ini SİL — aksi halde
    // hasta PII'si app cache'inde sınırsız birikir. (shareAsync resolve → share-sheet kapandı.)
    // Görüntüleyicide açılan dosya uygulamaya dönünce silinir (`reportCache`).
    if (!opened) FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
  }
}
