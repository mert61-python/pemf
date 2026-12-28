// Author: mertaygn, cglrgrkn
/**
 * GatewayStatusPanel — Python gateway_status_widget.py'nin React karşılığı.
 * Mosquitto broker, MQTT, Network, Bridge durumunu gösterir.
 */
import { Image, Platform, StyleSheet, Text, View, TouchableOpacity } from "react-native";
import { useState, useEffect, useCallback } from "react";
import { colors, spacing, typography, rf, rs, radius, touch } from "@/theme/tokens";
import { useLiveData } from "@/context/LiveDataContext";
import { apiGet } from "@/services/apiClient";
import type { ConnectionState } from "@/types/domain";
import { espEtkinMi } from "@/services/bobinGorunurlugu";
import { useTranslation } from "react-i18next";

interface GatewayInfo {
  mqttConnected: boolean;
  brokerRunning: boolean;
  bridgeConnected: boolean;
  networkOnline: boolean;
  hotspotActive: boolean;
  gatewayState?: ConnectionState;
  /** T-e (yalnız-ek): ağ izleme servisi yok / henüz ölçmedi → İnternet satırı "Bilinmiyor". Eski backend göndermez. */
  internetBilinmiyor?: boolean;
  /** T-e (yalnız-ek): ESP alt sistemi bilinçli kapalı mı (`PEMF_ESP_ENABLED`). Eski backend göndermez. */
  espEtkin?: boolean;
  /** HU-242.1 · Y538 (yalnız-ek): cihaz başına hotspot SSID / parolası — YALNIZ cihazın kendi ekranına (LAN / tünel / eski backend: yok). */
  hotspotSsid?: string | null;
  hotspotParola?: string | null;
  /** R4-A.1 (yalnız-ek): hotspot önceki parolasıyla açık, cihaza özel parola henüz üretilmedi — YALNIZ cihazın kendi ekranında true. */
  hotspotParolaBekliyor?: boolean;
  /** R4b-F.1 (a) (yalnız-ek): açık erişim noktası PEMF'in değil (kullanıcının kendi adıyla açtığı) → adı. YALNIZ cihazın kendi ekranında. */
  hotspotYabanciSsid?: string | null;
  /** R4b-F.1 (b) (yalnız-ek): bu kurulumda PEMF Wi-Fi açmıyor (PEMF_HOTSPOT=0) ve bir erişim noktası açık. YALNIZ cihazın kendi ekranında. */
  hotspotPemfAcmiyor?: boolean;
  /** DS-09 (yalnız-ek): açık Wi-Fi PEMF'in değil — telefona da gelir, ağın adı OLMADAN (ad yalnız cihazın kendi ekranında). */
  hotspotYabanciAcik?: boolean;
  /** Y782 (yalnız-ek): ağ kapalıyken açılış sürüyor mu; 100 sn aşılınca `hala_aciliyor` (hata DEĞİL). */
  hotspotAcilis?: "aciliyor" | "hala_aciliyor" | null;
}

/** Satır durumu: bağlantı yokken bayat değeri yeşil göstermemek için "unknown" eklendi. */
type RowState = ConnectionState | "unknown" | "aciliyor" | "hala_aciliyor";

export function GatewayStatusPanel() {
  const { t } = useTranslation();
  const { snapshot, wsConnected } = useLiveData();
  const [gwInfo, setGwInfo] = useState<GatewayInfo>({
    mqttConnected: false,
    brokerRunning: false,
    bridgeConnected: false,
    networkOnline: false,
    hotspotActive: false,
  });
  // T-e (Tezgâh-2 #8): hiç başarılı yoklama yoksa (uç yok / servis yok) değerler BAŞLANGIÇ varsayılanıdır, ölçüm değil.
  const [gwAlindi, setGwAlindi] = useState(false);

  const refresh = useCallback(async () => {
    // exhaustive-deps + hata-dayanıklılık: fallback null → başarısız poll SON İYİ değeri korur
    // (eskiden yakalanan ilk gwInfo'ya set ediyordu = hatada başlangıca sıfırlama). refresh stable kalır.
    const data = await apiGet<GatewayInfo | null>("/gateway/status", null, { silent: true });
    if (data) {
      setGwInfo(data);
      setGwAlindi(true);
    }
  }, []);

  useEffect(() => {
    refresh();
    const id = setInterval(refresh, 8000);
    return () => clearInterval(id);
  }, [refresh]);

  // YANLIŞ GÜVENCE: aşağıdaki satırların hepsi BAYAT snapshot'tan/son başarılı poll'den okunuyor.
  // WS koptuğunda bunlar son bilinen (genelde yeşil "Aktif") değerde donuyordu → operatör sistemi
  // sağlıklı sanıyordu. SystemInfoPanel'de bu koruma (#69) vardı, burada YOKTU. Bağlantı yokken
  // hiçbir alt-bileşen durumu "online" gösterilmez, "Bilinmiyor"a düşer.
  const stale = !wsConnected;
  const gated = (s: ConnectionState | undefined, dflt: ConnectionState): RowState =>
    stale ? "unknown" : (s ?? dflt);
  // Y230 (BE 3 · sahip): ESP KAPALIYKEN "Sistem Bağlantısı" (MQTT) ve "Cihaz Köprüsü" satırları HİÇ çizilmez (T-e'nin "Devre dışı"
  // gösterimini aşar). Tek kaynak backend'in ESP-etkin bilgisi (`espEtkinMi`); ESP açıkken satırlar eski davranışla.
  const espEtkin = espEtkinMi(snapshot);
  // İnternet: bağlantı yok / hiç yoklama alınmadı / servis ölçmedi → "Bilinmiyor" (eskiden "Kapalı" kırmızı — ölçülmemiş).
  const internetDurumu: RowState =
    stale || !gwAlindi || gwInfo.internetBilinmiyor ? "unknown" : gwInfo.networkOnline ? "online" : "offline";

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.title}>{t("ayarlar.sistemDurumu.baslik")}</Text>
        <TouchableOpacity
          onPress={refresh}
          style={styles.refreshBtn}
          accessibilityRole="button"
          accessibilityLabel={t("ayarlar.sistemDurumu.yenileEtiketi")}
        >
          <Text style={styles.refreshText}>↻</Text>
        </TouchableOpacity>
      </View>

      <GatewayRow label={t("ayarlar.sistemDurumu.uygulamaBaglantisi")} state={wsConnected ? "online" : "offline"} />
      {espEtkin && <GatewayRow label={t("ayarlar.sistemDurumu.sistemBaglantisi")} state={gated(snapshot.mqtt, "offline")} />}
      {espEtkin && (
        <GatewayRow
          label={t("ayarlar.sistemDurumu.cihazKoprusu")}
          state={gated(snapshot.gateway, "offline")}
          devreDisiMetni={t("ayarlar.sistemDurumu.devreDisi")}
          testID="sistem-durumu-kopru"
        />
      )}
      <GatewayRow label={t("ayarlar.sistemDurumu.donanimSurucusu")} state={gated(snapshot.stm, "warning")} />
      {/* gwInfo ayrı bir poll'den gelir; başarısız poll SON İYİ değeri korur (bilinçli) → bağlantı
          yokken o değeri de "Bilinmiyor" olarak göster, yeşil "Aktif" bırakma. */}
      <GatewayRow label={t("ayarlar.sistemDurumu.internetBaglantisi")} state={internetDurumu} testID="sistem-durumu-internet" />
      {/* ⚠️ KABLOSUZ BAĞLANTI (2026-08-10). `hotspotActive` zaten çekiliyordu ama HİÇ
          GÖSTERİLMİYORDU — yani PEMF-Gateway kapalıyken 6-8 numaralı bobinler sessizce
          bağlanamıyor, operatör sebebini hiçbir yerden göremiyordu. Backend hotspot'u açılışta
          otomatik başlatır (backend_service._start_hotspot_safe); bu satır sonucu görünür kılar.
          Y231 (BE 3b): adı ne olduğunu söyler — "Cihaz Wi-Fi'si (PEMF-Gateway)" (telefonların bağlandığı PC hotspot'u). */}
      {/* INC-E-8 (G4a-3): satır aşağıdaki metinle TUTARLI — açık AP başka adla (yabancı) → "Uyarı"; bu kurulumda PEMF açmıyor →
          "Devre dışı"; eskiden ikisinde de yeşil "Aktif" kalıyordu. */}
      <GatewayRow
        label={t("ayarlar.sistemDurumu.kablosuzBaglanti")}
        state={
          stale
            ? "unknown"
            : !gwInfo.hotspotActive
              ? (gwInfo.hotspotAcilis ?? "offline")
              : gwInfo.hotspotYabanciSsid
                ? "warning"
                : gwInfo.hotspotPemfAcmiyor
                  ? "devre_disi"
                  : gwInfo.hotspotYabanciAcik
                    ? "warning"
                    : "online"
        }
        devreDisiMetni={t("ayarlar.sistemDurumu.devreDisi")}
        testID="sistem-durumu-kablosuz"
      />
      {/* HU-242.1 (Y538): parola artık CİHAZ BAŞINA (kurulumda üretilir) — sunucu yalnız cihazın kendi ekranına gönderir; yoksa (LAN /
          tünel / eski backend) çizilmez. SHP-4 (sahip 21-12): parola SÜREKLİ yazılı durmaz — "Telefonu bu Wi-Fi'ye bağla" düğmesi; basınca
          karekod + elle yazmak için okunur parola. Hotspot kapalıyken düğme yok (bağlanılacak ağ yok). */}
      {/* R4b-F.1: hotspot'u PEMF açmadıysa "kapatıp yeniden açın" (R4-A.1) sonuç vermez → nedeni ve DOĞRU yolu yaz. Sunucu alanları
          karşılıklı dışlar; sıra yine de güvenli olandan: (a) başka adla açık AP → (b) PEMF açmıyor → parola → bekliyor. */}
      {!stale && !gwInfo.hotspotActive && gwInfo.hotspotAcilis === "hala_aciliyor" ? (
        <Text style={styles.hotspotParola} testID="sistem-durumu-hotspot-hala-aciliyor">
          {t("ayarlar.sistemDurumu.hotspotHalaAciliyor")}
        </Text>
      ) : null}
      {gwInfo.hotspotYabanciSsid ? (
        <Text style={styles.hotspotParola} testID="sistem-durumu-hotspot-yabanci">
          {t("ayarlar.sistemDurumu.hotspotYabanci", { ssid: gwInfo.hotspotYabanciSsid })}
        </Text>
      ) : gwInfo.hotspotPemfAcmiyor ? (
        <Text style={styles.hotspotParola} testID="sistem-durumu-hotspot-pemf-acmiyor">
          {t("ayarlar.sistemDurumu.hotspotPemfAcmiyor")}
        </Text>
      ) : gwInfo.hotspotYabanciAcik ? (
        // DS-09: telefona ağın adı gelmez; eskiden satır burada yeşil "Aktif" kalıyordu.
        <Text style={styles.hotspotParola} testID="sistem-durumu-hotspot-yabanci-adsiz">
          {t("ayarlar.sistemDurumu.hotspotYabanciAdsiz")}
        </Text>
      ) : gwInfo.hotspotParola ? (
        gwInfo.hotspotActive ? <WifiBaglaKutusu ssid={gwInfo.hotspotSsid || "PEMF-Gateway"} parola={gwInfo.hotspotParola} /> : null
      ) : gwInfo.hotspotParolaBekliyor ? (
        // R4-A.1: güncellemede hotspot önceki parolasıyla açık kaldıysa parola satırı yerine neden + yapılacak
        <Text style={styles.hotspotParola} testID="sistem-durumu-hotspot-parola-bekliyor">
          {t("ayarlar.sistemDurumu.hotspotParolaBekliyor")}
        </Text>
      ) : Platform.OS !== "web" && wsConnected ? (
        // SHP-4: telefon uygulaması cihaza ZATEN bağlı (aynı Wi-Fi, klinik ağı ya da tünel) → Wi-Fi'ye ayrıca bağlanmak gerekmez.
        <Text style={styles.hotspotParola} testID="sistem-durumu-wifi-telefon-bagli">
          {t("ayarlar.sistemDurumu.wifiTelefonBagli")}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * SHP-4: "Telefonu bu Wi-Fi'ye bağla" — basılınca karekod (telefonun kamerasıyla okutulur, parola yazılmaz; uç yalnız cihazın kendi ekranına
 * açık) + elle yazmak için okunur parola. Parola basılmadan GÖRÜNMEZ. GEÇ GELEN VERİ: kutu açıkken parola / ad değişirse (2.4.2 parolasının
 * göçü) karekod YENİDEN alınır; aynı değerle gelen yoklama yeniden istemez.
 */
function WifiBaglaKutusu({ ssid, parola }: { ssid: string; parola: string }) {
  const { t } = useTranslation();
  const [acik, setAcik] = useState(false);
  // undefined = alınıyor · null = alınamadı (eski backend / hata) · dizge = data URI
  const [karekod, setKarekod] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    if (!acik) return;
    let gecersiz = false;
    setKarekod(undefined);
    apiGet<{ karekod?: string } | null>("/gateway/hotspot-karekod", null, { silent: true }).then((d) => {
      if (!gecersiz) setKarekod(d?.karekod ?? null);
    });
    return () => {
      gecersiz = true;
    };
  }, [acik, ssid, parola]);

  return (
    <View style={styles.wifiKutu}>
      <TouchableOpacity
        onPress={() => setAcik((a) => !a)}
        style={styles.wifiDugme}
        accessibilityRole="button"
        accessibilityState={{ expanded: acik }}
        testID="sistem-durumu-wifi-bagla"
      >
        <Text style={styles.wifiDugmeMetni}>{acik ? t("ayarlar.sistemDurumu.wifiGizle") : t("ayarlar.sistemDurumu.wifiBagla")}</Text>
      </TouchableOpacity>
      {acik && (
        <View style={styles.wifiIcerik}>
          {/* INC-E-10: "bu karekodu okutun" yönergesi YALNIZ karekod varken (eskiden yüklenirken / alınamadığında da çiziliyordu). */}
          {karekod ? (
            <>
              <Text style={styles.hotspotParola} testID="sistem-durumu-wifi-karekod-yonerge">
                {t("ayarlar.sistemDurumu.wifiKarekodYonerge")}
              </Text>
              <Image
                source={{ uri: karekod }}
                style={styles.karekod}
                resizeMode="contain"
                accessibilityLabel={t("ayarlar.sistemDurumu.wifiKarekodEtiketi")}
                testID="sistem-durumu-wifi-karekod"
              />
            </>
          ) : karekod === null ? (
            <Text style={styles.hotspotParola} testID="sistem-durumu-wifi-karekod-yok">
              {t("ayarlar.sistemDurumu.wifiKarekodYok")}
            </Text>
          ) : null}
          <Text style={styles.hotspotParola} selectable testID="sistem-durumu-hotspot-parola">
            {t("ayarlar.sistemDurumu.hotspotParola", { ssid, parola })}
          </Text>
        </View>
      )}
    </View>
  );
}

function GatewayRow({
  label,
  state,
  devreDisiMetni,
  testID,
}: {
  label: string;
  state: RowState;
  /** T-e: bu satırda `devre_disi` için metin (varsayılan "Kurulu değil"); ESP bilinçli kapalıyken "Devre dışı". */
  devreDisiMetni?: string;
  testID?: string;
}) {
  const { t } = useTranslation();
  // KP-3 (Y242): `boolean` kolu ÖLÜYDÜ — tüm çağıranlar `RowState` verir (gated / internetDurumu / sabitler).
  const resolvedState: RowState = state;

  const cfg = {
    online:  { color: "#22c55e", text: t("ayarlar.sistemDurumu.aktif"),      dot: "#22c55e" },
    warning: { color: "#f59e0b", text: t("ayarlar.sistemDurumu.uyari"),      dot: "#f59e0b" },
    aciliyor: { color: "#f59e0b", text: t("ayarlar.sistemDurumu.aciliyor"), dot: "#f59e0b" },
    hala_aciliyor: { color: "#f59e0b", text: t("ayarlar.sistemDurumu.halaAciliyor"), dot: "#f59e0b" },
    offline: { color: "#ef4444", text: t("ayarlar.saklama.secenekKapali"),     dot: "#ef4444" },
    error:   { color: "#ef4444", text: t("ayarlar.sistemDurumu.hata"),       dot: "#ef4444" },
    unknown: { color: "#94a3b8", text: t("ayarlar.sistemDurumu.bilinmiyor"), dot: "#94a3b8" },
    // KURULU DEĞİL ≠ ARIZALI (ESP söküldü, 2026-09-11). Nötr gri + açık metin.
    devre_disi: { color: "#94a3b8", text: devreDisiMetni ?? t("ayarlar.sistemDurumu.kuruluDegil"), dot: "#475569" },
  }[resolvedState] ?? { color: "#475569", text: t("ayarlar.sistemDurumu.bilinmiyor"), dot: "#475569" };

  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <View style={styles.rowRight}>
        <View style={[styles.dot, { backgroundColor: cfg.dot }]} />
        <Text style={[styles.rowValue, { color: cfg.color }]} testID={testID}>
          {cfg.text}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: "#0a0f1e",
    borderRadius: 14,
    padding: spacing.md,
    gap: spacing.xs,
    borderWidth: 1,
    borderColor: "#1e293b",
  },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: spacing.xs },
  title: { color: colors.text, fontWeight: "700", fontSize: typography.body },
  // INC-A-13 (Y583 · SHP-13 h): "↻" ölçüde 31 px idi → dokunma hedefi tabanı touch.min (44 px; ölçekle küçülmez).
  refreshBtn: { minWidth: touch.min, minHeight: touch.min, alignItems: "center", justifyContent: "center" },
  refreshText: { color: colors.primary, fontSize: rf(18), fontWeight: "700" },
  row: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: rs(6),
    paddingHorizontal: spacing.sm,
    backgroundColor: "#0f172a",
    borderRadius: radius.md,
  },
  rowLabel: { flexShrink: 1, color: colors.textMuted, fontSize: typography.small },
  rowRight: { flexShrink: 0, flexDirection: "row", alignItems: "center", gap: rs(6) },
  dot: { width: rs(8), height: rs(8), borderRadius: 4 },
  rowValue: { fontSize: typography.small, fontWeight: "700" },
  hotspotParola: { color: colors.textMuted, fontSize: typography.small, paddingHorizontal: spacing.sm },
  // SHP-4: "Telefonu bu Wi-Fi'ye bağla" — dokunma hedefi touch.min (44 px); karekod beyaz zeminde (kamera okusun), sabit boyut.
  wifiKutu: { gap: spacing.xs },
  wifiDugme: {
    minHeight: touch.min,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  wifiDugmeMetni: { color: colors.primary, fontSize: typography.small, fontWeight: "700", textAlign: "center" },
  wifiIcerik: { gap: spacing.xs, alignItems: "center" },
  karekod: { width: rs(200), height: rs(200), backgroundColor: "#ffffff", borderRadius: radius.md },
});
