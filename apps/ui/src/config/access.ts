// Author: mertaygn, cglrgrkn
import { RouteKey } from "@/types/domain";
import { UserMode } from "@/context/UserModeContext";

/**
 * Profil → erişilebilir rotalar (TEK KAYNAK). Hem PemfApp (render gating) hem AppShell (nav filtre)
 * bunu kullanır → iki yerin sürüklenmesi (drift) engellenir = medikal-güvenlik: yanlış profile
 * cihaz/tedavi ekranı SIZMAZ. Değişiklik yalnız burada yapılır.
 *
 * - pet_owner   : basit AI teşhis + ana ekran (cihaz/klinik yok).
 * - veterinarian: tam klinik — kontrol/tedavi, sensör, hasta, geçmiş, KPI, simülatör, AI (kedi modelleri).
 * - researcher  : Araştırma Modu — AI (6 araştırma modeli) + hasta/örnek kaydı + geçmiş. CİHAZ YOK
 *                 (kontrol/sensör/KPI/simülatör YOK — bilinçli izolasyon).
 *
 * SAHİP KARARI 2026-08-06 — DEĞİŞTİ: yukarıdaki "researcher = CİHAZ YOK" izolasyonu BİLEREK
 * kaldırıldı. Araştırma profiline control (tedavi kontrolü), sensors, kpi (raporlar) ve simulator
 * eklendi → cihaz erişimi artık veteriner ile AYNI. Eski gerekçe tarihsel kayıt olarak bırakıldı
 * (neyin, ne zaman, neden değiştiğini görebilmek için).
 * SONUÇ (bilinerek kabul edildi): araştırma profili ControlScreen üzerinden AI Pro / AI-Auto
 * otonom tedavi sekmelerine de erişir. ACİL DURDUR (GlobalEmergencyStop) AppShell'de
 * profil-BAĞIMSIZ render edildiği için her rotada erişilebilir kalır — bu invaryant bozulmamalı.
 *
 * B4 Geçmiş KABUĞU (istem 136 G5b-1a): eski "history" (Seans Geçmişi) + "ai_history" (AI Analiz Geçmişi) TEK rota "gecmis"; içindeki
 * sekmeler aşağıdaki `GECMIS_SEKMELERI`'nden (TEK KAYNAK burada).
 */
export const ROUTE_ACCESS: Record<Exclude<UserMode, null>, RouteKey[]> = {
  // SAHİP KARARI 2026-08-08: pet_owner'a "patients" EKLENDİ. AI analizi artık hasta seçimi
  // ZORUNLU (PatientGate) ve sonuçlar hasta geçmişine yazılıyor → ev sahibinin de kendi
  // hayvanlarını yönetebileceği bir ekrana ihtiyacı var. Cihaz/tedavi rotaları (control,
  // sensors, kpi, simulator) BİLİNÇLİ OLARAK KAPALI kalıyor — izolasyonun asıl amacı oydu.
  // ⚠️ SAHİP KARARI 2026-09-12: pet_owner'dan "dashboard" KALDIRILDI.
  // "evcil hayvan modunda ana ekran tabına gerek yok."
  // GEREKÇE (ölçüldü): Ana Ekran bir CİHAZ panosudur — bağlantı rozetleri, aktif seans kartı,
  // bobin durumları, ACİL DURDUR. Ev sahibi profilinde cihaz rotalarının hepsi zaten kapalı
  // (control/sensors/kpi/simulator), yani o panonun gösterdiği hiçbir şey bu profilde YOK.
  // Ev sahibi için ilk ekran artık "Akıllı Teşhis" — uygulamayı açma sebebinin kendisi.
  pet_owner:    ["ai", "patients", "gecmis", "settings"],
  veterinarian: ["dashboard", "control", "patients", "sensors", "gecmis", "kpi", "simulator", "ai", "settings"],
  // 2026-08-06: vet ile AYNI sıra ve AYNI küme (bkz. yukarıdaki sahip kararı). pet_owner'ın
  // izolasyonu DEĞİŞMEDİ — karar yalnız araştırma profilini kapsıyor.
  researcher:   ["dashboard", "control", "patients", "sensors", "gecmis", "kpi", "simulator", "ai", "settings"],
};

/** `mode` profili `route`'a erişebilir mi (null profil → hayır). */
export function canAccess(mode: UserMode, route: RouteKey): boolean {
  return mode != null && ROUTE_ACCESS[mode].includes(route);
}

/** Geçmiş ekranının sekmeleri (B4): `seanslar` = cihaz seans kayıtları · `yapayZeka` = yapay zekâ analiz geçmişi. */
export type GecmisSekmesi = "seanslar" | "yapayZeka";

/**
 * Profil → Geçmiş sekmeleri (sıra = çizim sırası; ilk sekme açılışta seçili). ⚠️ EV SAHİBİNE SEANS SIZMAZ: eski rota tablosunda
 * pet_owner "history"e erişemiyordu (cihaz / tedavi rotaları kapalı — yukarıdaki 2026-08-08 kararı); rota birleşince aynı izolasyon
 * SEKME düzeyinde burada sürer. Kural: `seanslar` yalnız cihaz (seans) rotasına erişen profilde — kapı `access.test.ts`.
 */
export const GECMIS_SEKMELERI: Record<Exclude<UserMode, null>, GecmisSekmesi[]> = {
  pet_owner: ["yapayZeka"],
  veterinarian: ["seanslar", "yapayZeka"],
  researcher: ["seanslar", "yapayZeka"],
};

/** `mode` profilinin Geçmiş sekmeleri (Geçmiş'e erişemeyen ya da null profil → hiç). */
export function gecmisSekmeleri(mode: UserMode): GecmisSekmesi[] {
  return mode != null && canAccess(mode, "gecmis") ? GECMIS_SEKMELERI[mode] : [];
}

/**
 * Profilin AÇILIŞ rotası — erişebildiği İLK rota.
 *
 * ⚠️ NEDEN TÜRETİLİYOR, NEDEN SABİT "dashboard" DEĞİL: `dashboard` artık her profilde YOK
 * (pet_owner'dan kaldırıldı). Sabit bir açılış rotası, erişemediği bir rotaya düşen ve
 * `canAccess` yedeğiyle yine oraya geri gönderilen bir profil üretirdi — yani BOŞ EKRAN.
 * Liste sırası bilinçlidir: her profilin ilk rotası, o profilin uygulamayı açma sebebidir.
 */
export function varsayilanRota(mode: UserMode): RouteKey {
  if (mode == null) return "settings";
  return ROUTE_ACCESS[mode][0] ?? "settings";
}

/**
 * B5 — AYARLAR BÖLÜMLERİ (istem 136 G5b grup 5 · LİSTE-243-TAMAM B5 · E:G5b-5). Ayarlar tek uzun sayfa DEĞİL: bölüm listesi (geniş
 * ekranda solda, telefonda üstte) + SEÇİLİ tek bölüm. Profil → görünür bölümler burada (TEK KAYNAK; rotalarla aynı ilke: ekran kendi
 * kopyasını tutmaz). Sıra = çizim sırası; ilk bölüm açılışta seçili.
 * - `bildirimler`: YER — içerik D:G6b'nin (SHP-22 / BLD); içerik yokken (`bildirim: false`) listede GÖRÜNMEZ (boş bölüm gösterilmez).
 * - `dil`: İngilizce bayrağı kapalıyken görünmez (Y161 `dilSecimiGorunur`; Türkçe görünüm aynen).
 * - `yedek` (veri taşıma + saklama) ve `servis` (kurulumu yapan: self-test, PWM sıfırla, geliştirici modülleri, ikiz kamerası): UZMAN
 *   profillerde (veteriner / araştırma — SG.G3). Kabin servisi (alan kalibrasyonu paketi vb.) BURADA DEĞİL: B'nin AI Pro › Kabin
 *   kalibrasyonu kartındaki "Servis" penceresinde; Ayarlar › Servis yalnız oraya YÖNLENDİRİR (INC-E-29, Y660) — o kart yalnız araştırma
 *   AI Pro'sunda (petri / fantom) olduğu için yönlendirme satırı da yalnız orada (INC-E-34 (2), Y679; veterinerde çıkmaz yol olurdu).
 * - UX-057 (taslak `ayarlar-ideal-2`, "ev sahibi cihaz görmez"): Ev Sahibi'nde Dil · Hesabım · Hayvanlarım · Bildirimler · Hakkında —
 *   bağlantı / yedek / servis YOK (mDNS, IP, eşleştirme kodu, cihaz kimliği, eşleşmiş cihazlar, geliştirici modülleri). İLK eşleştirme ve
 *   kopuş kaybolmaz: kabuk bandı (yalnız eşleşmemiş / çevrimdışıyken) → eşleştirme rehberi (AppShell, her profilde). BAĞLIYKEN başka bir
 *   cihaza kodla geçiş yolu ev sahibinde YOK (taslak "ev sahibi cihaz görmez" — INC-E-34 (3) G5b5-D2, [SAHİBE] S-e4). `hayvanlarim` içerik
 *   değil, Hayvanlarım ekranına geçiş.
 *   ⚠️ INC-E-35 (Y682, R4a-12 MET-1 / G-1 — YÜKSEK): bu kural TELEFONDA ve TARAYICIDA. Cihazın KENDİ ekranında (`cihazEkrani`: web + backend
 *   bu makinede) ev sahibinde de `baglanti` ("Telefonlar") VAR — içinde YALNIZ eşleştirme kodu + Eşleşmiş cihazlar (Y549 (1); uzak / ağ
 *   ayarı yok). YALNIZ ev sahibi kurulu bilgisayarda (başlatıcı `?profiles=home`, profil geçişi installedModes ile kapalı) kod ve iptal yolu
 *   başka HİÇBİR yerde yok: yeni telefon eşleşemez, yabancı eşleşme kaldırılamaz (LE1); TE-8 bildirimi de oraya yönlendirir.
 * - Profil seçilmemişken (null) ortak bölümler + bağlantı (eşleştirme profil seçiminden ÖNCE gerekebilir).
 */
export type AyarBolumu = "hesap" | "baglanti" | "hayvanlarim" | "bildirimler" | "dil" | "yedek" | "hakkinda" | "servis";
export const AYAR_BOLUMU_SIRASI: Readonly<Record<"uzman" | "evSahibi" | "profilsiz", readonly AyarBolumu[]>> = {
  uzman: ["hesap", "baglanti", "bildirimler", "dil", "yedek", "hakkinda", "servis"],
  evSahibi: ["dil", "hesap", "hayvanlarim", "baglanti", "bildirimler", "hakkinda"],
  profilsiz: ["hesap", "baglanti", "bildirimler", "dil", "hakkinda"],
};

/** `mode` profilinin Ayarlar bölümleri (sırayla). `dil` / `bildirim`: o bölümün içeriği bu kurulumda var mı. `cihazEkrani`: cihazın KENDİ
 *  ekranı mı (ev sahibinde `baglanti` yalnız orada — INC-E-35). */
export function ayarBolumleri(mode: UserMode, kosul: { dil: boolean; bildirim: boolean; cihazEkrani?: boolean }): AyarBolumu[] {
  const sira = mode === "veterinarian" || mode === "researcher" ? AYAR_BOLUMU_SIRASI.uzman
    : mode === "pet_owner" ? AYAR_BOLUMU_SIRASI.evSahibi : AYAR_BOLUMU_SIRASI.profilsiz;
  return sira.filter((b) => (b === "bildirimler" ? kosul.bildirim : b === "dil" ? kosul.dil
    : b === "baglanti" && mode === "pet_owner" ? kosul.cihazEkrani === true : true));
}
