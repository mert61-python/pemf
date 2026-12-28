// Author: mertaygn, cglrgrkn
/**
 * NotificationCenter — Python notification_panel.py'nin React karşılığı.
 * WebSocket üzerinden gelen bildirimleri listeler.
 */
import { StyleSheet, Text, View, TouchableOpacity, ScrollView, Animated } from "react-native";
import { useRef, useEffect } from "react";
import { colors, spacing, typography, rf, rs, touch } from "@/theme/tokens";
import { useLiveData } from "@/context/LiveDataContext";
import { platformConfirm } from "@/services/apiClient";
import type { AppNotification, NotificationLevel } from "@/types/domain";
import { GenisletilebilirMetin } from "@/components/ui/GenisletilebilirMetin";
import { useTranslation } from "react-i18next";
import { etkinBicimYereli } from "@/i18n/dil";

const LEVEL_CONFIG: Record<NotificationLevel, { color: string; bg: string; icon: string }> = {
  success: { color: "#22c55e", bg: "#052e16", icon: "✅" },
  warning: { color: "#f59e0b", bg: "#451a03", icon: "⚠️" },
  error:   { color: "#ef4444", bg: "#450a0a", icon: "❌" },
  info:    { color: "#60a5fa", bg: "#0c1a2e", icon: "ℹ️" },
};

interface Props {
  maxVisible?: number;
  compact?: boolean;
}

/** DA-42 (INC-A-53 DV-2): liste kısaltılırken okunmamış hata dışarıda kalmaz; sıra (en yeni üstte) değişmez. */
function gorunecekler(hepsi: AppNotification[], enFazla: number): AppNotification[] {
  const oncelikli = [...hepsi.filter((n) => n.level === "error" && !n.read), ...hepsi];
  const secilen = new Set([...new Set(oncelikli)].slice(0, enFazla));
  return hepsi.filter((n) => secilen.has(n));
}

export function NotificationCenter({ maxVisible = 20, compact = false }: Props) {
  const { t } = useTranslation();
  const { snapshot, unreadCount, markAllRead, clearNotifications } = useLiveData();
  const notifications = gorunecekler(snapshot.notifications ?? [], maxVisible);

  // DÜŞÜK fix: "Temizle" tüm bildirim geçmişini geri-DÖNÜLEMEZ siler (yanlış-dokunuşla tıbbi uyarı geçmişi
  // kaybolur) → onay iste.
  const handleClear = async () => {
    if (await platformConfirm(t("kabuk.bildirim.temizleBaslik"), t("kabuk.bildirim.temizleGovde"), t("ortak.temizle"), { tehlikeli: true })) {
      clearNotifications();
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <Text style={styles.title}>{t("kabuk.bildirim.merkezBaslik")}</Text>
          {unreadCount > 0 && (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{unreadCount > 99 ? "99+" : unreadCount}</Text>
            </View>
          )}
        </View>
        <View style={styles.headerActions}>
          {unreadCount > 0 && (
            <TouchableOpacity style={styles.actionBtn} onPress={markAllRead}>
              <Text style={styles.actionBtnText}>{t("kabuk.bildirim.okunduIsaretle")}</Text>
            </TouchableOpacity>
          )}
          {notifications.length > 0 && (
            <TouchableOpacity style={styles.actionBtn} onPress={handleClear}>
              <Text style={[styles.actionBtnText, { color: "#ef4444" }]}>{t("ortak.temizle")}</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {notifications.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyIcon}>🔕</Text>
          <Text style={styles.emptyText}>{t("kabuk.bildirim.yok")}</Text>
        </View>
      ) : (
        // [S4 adım 3] KOMPAKT kipte ScrollView YOK. Dashboard kartındaki bu liste, kabuğun
        // ScrollView'ı içinde iç içe kaydırıcıydı: Android'de `nestedScrollEnabled` olmadığı için
        // HİÇ kaydırılamıyor (120 px'e sığmayan bildirimlere ulaşılamıyordu), iOS'ta ise sayfa
        // kaydırmasını takıyordu. Tam listeye üst bardaki zil ikonundan (maxVisible 20) ulaşılır.
        // Modal içindeki TAM kipte kaydırıcı kalır ve artık nestedScrollEnabled taşır.
        compact ? (
          <View style={styles.listCompact}>
            {notifications.map((n, idx) => (
              <NotificationItem key={`${n.id ?? "n"}-${(n as { timestamp?: string }).timestamp ?? idx}`} notification={n} compact />
            ))}
          </View>
        ) : (
          <ScrollView style={styles.list} showsVerticalScrollIndicator={false} nestedScrollEnabled>
            {notifications.map((n, idx) => (
              // ORTA fix: n.id backend sayacı — benzersiz garanti DEĞİL (backend restart→1'e döner çakışma / id
              // yoksa undefined). timestamp+idx ile stabil bileşik key → yanlış-satır render/animasyon önlenir.
              <NotificationItem key={`${n.id ?? "n"}-${(n as { timestamp?: string }).timestamp ?? idx}`} notification={n} compact={compact} />
            ))}
          </ScrollView>
        )
      )}
    </View>
  );
}

function NotificationItem({ notification: n, compact }: { notification: AppNotification; compact: boolean }) {
  const { i18n } = useTranslation();
  const cfg = LEVEL_CONFIG[n.level] ?? LEVEL_CONFIG.info;
  // I18N-P1: sunucu bildirimi iki dilli gelir (`mesajlar`); seçili dilin metni, yoksa (eski sunucu) Türkçe `message`.
  const metin = n.mesajlar?.[i18n.language === "en" ? "en" : "tr"] || n.message;
  const fadeAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(fadeAnim, {
      toValue: 1,
      duration: 300,
      useNativeDriver: true,
    }).start();
    return () => fadeAnim.stopAnimation(); // DÜŞÜK fix: unmount'ta animasyonu durdur (sızıntı önle)
  }, [fadeAnim]);

  return (
    <Animated.View style={[styles.item, { backgroundColor: cfg.bg, borderLeftColor: cfg.color, opacity: fadeAnim }]}>
      <Text style={styles.itemIcon}>{cfg.icon}</Text>
      <View style={styles.itemBody}>
        {/* ⚠️ SAHİP BİLDİRİMİ (2026-09-12): "bildirim sığmayınca üç noktadan sonrasını
            kullanıcı hiçbir şekilde okuyamıyor, bildirimin üzerine tıklayınca tamamının
            açılması lazım aslında."
            Bildirim metinleri EYLEM söyler (ör. "…Kartı güncel firmware ile yeniden
            programlayın (CubeIDE: Project → Clean → Build → Run)"). Tam da o eylem cümlesi
            üç noktanın ARKASINDA kalıyordu — yani uyarı, ne yapılacağını söyleyemiyordu. */}
        <GenisletilebilirMetin
          // INC-A-11: sıkışık kipte (Ana Ekran) de iki satır — tek satır uzun bildirimi baştan kesiyordu (tamamı yine dokununca açılır).
          satir={compact ? 2 : 3}
          style={StyleSheet.flatten([styles.itemMsg, compact && styles.itemMsgCompact])}
          kapStili={styles.itemMsgKap}
          testID="bildirim-metni"
        >
          {metin}
        </GenisletilebilirMetin>
        {!compact && (
          <Text style={styles.itemTime}>{formatTime(n.timestamp)}</Text>
        )}
      </View>
    </Animated.View>
  );
}

function formatTime(iso: string): string {
  try {
    const d = new Date(iso);
    // Y295: biçim etkin dilde (en-GB de 24 saat — "2:05 PM" değil).
    return d.toLocaleTimeString(etkinBicimYereli(), { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  } catch {
    /* istanbul ignore next -- SAVUNMA: toLocaleTimeString geçerli seçeneklerle fırlatmaz */
    return iso;
  }
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: "#0a0f1e",
    borderRadius: 14,
    padding: spacing.md,
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: "#1e293b",
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: spacing.xs,
  },
  headerLeft: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  title: { color: colors.text, fontWeight: "700", fontSize: typography.body },
  badge: {
    backgroundColor: "#ef4444",
    borderRadius: 10,
    minWidth: rs(20),
    height: rs(20),
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 5,
  },
  badgeText: { color: "#fff", fontSize: rf(11), fontWeight: "800" },
  headerActions: { flexDirection: "row", gap: spacing.sm },
  // [S3 adım 7] "Temizle"/"Tümünü okundu say" dokunma alanı 20 px'ti; taban 44 px.
  actionBtn: { minHeight: touch.min, justifyContent: "center", paddingHorizontal: spacing.sm },
  actionBtnText: { color: colors.primary, fontSize: touch.linkFont, fontWeight: "600" },

  list: { maxHeight: rs(240) },
  // Kompakt liste artık kaydırılmıyor → maxHeight kırpardı. Öge sayısı çağıranda sınırlı (maxVisible).
  listCompact: { gap: 0 },

  item: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: 8,
    borderLeftWidth: 3,
    marginBottom: spacing.xs,
  },
  itemIcon: { fontSize: rf(14), marginTop: 1 },
  itemBody: { flex: 1, gap: 2 },
  // INC-A-11 → INC-A-18: genişlet / daralt düğmesinin KABI en az dokunma hedefi (≥ 44 px; 37 idi) — satır sınırlı metne minHeight verilmez
  // (web'de line-clamp + minHeight kırpılan 3. satırın üstünü gösterebiliyordu).
  itemMsg: { color: colors.text, fontSize: typography.small, lineHeight: rf(18) },
  itemMsgKap: { minHeight: touch.min, justifyContent: "center" },
  itemMsgCompact: { fontSize: rf(12) },
  itemTime: { color: colors.textMuted, fontSize: rf(11) },

  empty: { alignItems: "center", paddingVertical: spacing.xl, gap: spacing.xs },
  emptyIcon: { fontSize: rf(28) },
  emptyText: { color: colors.textMuted, fontSize: typography.small },
});
