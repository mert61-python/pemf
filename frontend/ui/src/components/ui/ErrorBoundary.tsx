// Author: mertaygn, cglrgrkn
import React from "react";
import { View, Text, StyleSheet, ScrollView } from "react-native";
import { ChevronDown, ChevronRight, RefreshCw, TriangleAlert } from "lucide-react-native";
import { withTranslation, type WithTranslation } from "react-i18next";
import { Button } from "@/components/ui/Button";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";
import { apiPost } from "@/services/apiClient";
import { isScreenLoadError, resetLazyScreens } from "@/utils/lazyScreen";

interface State {
  hasError: boolean;
  error?: Error;
  detailOpen?: boolean;
}

// YÜKSEK fix — GLOBAL (React-DIŞI) hata ağı: ErrorBoundary yalnız RENDER-fazı hatalarını yakalar.
// Event-handler / setTimeout / promise içindeki uncaught throw sınırı ATLAR → tıbbi cihazda tedavi
// sırasında tüm app çökebilir + /client/error raporu GİTMEZDİ. Aşağıdaki handler bunları da yakalayıp
// aynı sink'e best-effort raporlar. Modül yüklenirken BİR KEZ kurulur (aşağıdaki tek çağrı; KP-3 · Y242: yeniden kurulumu engelleyen
// bayrak ÖLÜYDÜ — işlev başka yerden çağrılmıyor); native'de mevcut RN handler'ı KORUNUR.
// #93 (KVKK): hata mesajı/stack'i düz-metin kalıcı /client/error jsonl'ine yazılıyor → hasta PII
// (e-posta/telefon/TC) sızabilir. Rapordan ÖNCE bilinen PII kalıplarını maskele + kırp.
function _redactPII(s: string): string {
  return String(s || "")
    .replace(/[\w.+-]+@[\w.-]+\.\w{2,}/g, "[email]")   // e-posta
    .replace(/\b\d{10,}\b/g, "[num]")                   // TC/telefon/uzun sayı
    .slice(0, 2000);
}
function reportGlobalError(message: string, stack: string) {
  try {
    const route = typeof window !== "undefined" ? (window.location?.hash || window.location?.pathname || "") : "";
    apiPost("/client/error", { message: _redactPII(message), stack: _redactPII(stack), route: `[global] ${route}` }, null, { silent: true }).catch(() => {});
  } catch { /* raporlama best-effort — asla akışı bozma */ }
}
function installGlobalErrorHandler() {
  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("error", (e: any) => reportGlobalError(e?.message || "window.onerror", e?.error?.stack || ""));
    window.addEventListener("unhandledrejection", (e: any) => reportGlobalError("unhandledrejection: " + String(e?.reason?.message ?? e?.reason ?? ""), e?.reason?.stack || ""));
  }
  const g: any = typeof global !== "undefined" ? global : undefined;
  if (g?.ErrorUtils?.getGlobalHandler && g?.ErrorUtils?.setGlobalHandler) {
    const prev = g.ErrorUtils.getGlobalHandler();
    g.ErrorUtils.setGlobalHandler((error: any, isFatal?: boolean) => {
      // AP-18 (13-11 istemci günlüğü: her açılışta bir sahte "[FATAL] Requiring unknown module N"): Metro web'de `React.lazy` ekran parçası
      // ilk denemede eşzamanlı aranır; parça henüz yüklü değilse korumalı yükleyici hatayı buraya "fatal" verir, aşağıdaki önceki işleyici
      // yeniden fırlatınca Metro parçayı eşzamansız yükler ve ekran açılır. Gerçekten yüklenemeyen parça ErrorBoundary'de AYRICA kaydedilir
      // → bu tek ileti "non-fatal · chunk-load" sınıflanır (günlük KODU — FATAL / non-fatal gibi; arayüz metni değil, K2); önceki işleyiciye AYNEN (ölümcül) iletilir — davranış değişmez.
      const ileti = String(error?.message ?? error ?? "");
      const parcaYukleme = /^Requiring unknown module "\d+"/.test(ileti);
      const sinif = parcaYukleme ? "non-fatal · chunk-load" : isFatal ? "FATAL" : "non-fatal";
      reportGlobalError(`[${sinif}] ${ileti}`, String(error?.stack || ""));
      if (typeof prev === "function") prev(error, isFatal); // orijinal RN handler (red-box/crash raporu) korunur
    });
  }
}
installGlobalErrorHandler();

/** Uygulama genelinde React hata sınırı — bir ekran çökse bile beyaz-ekran yerine
 *  kurtarılabilir bir hata kartı gösterir (tıbbi cihazda donup kalma önlenir). */
// I18N: sınıf bileşeni hook kullanamaz → `withTranslation` `t`'yi prop olarak verir ve dil değişince yeniden çizer.
class ErrorBoundaryIc extends React.Component<{ children: React.ReactNode } & WithTranslation, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error("ErrorBoundary yakaladı:", error, info?.componentStack);
    // F-7: crash'i backend'e fire-and-forget raporla (client_errors.jsonl) — tıbbi cihaz crash
    // görünürlüğü; konsol kapanınca iz kalsın. Raporlama best-effort, ASLA ErrorBoundary'yi bozmaz.
    try {
      const route =
        typeof window !== "undefined" ? window.location?.hash || window.location?.pathname || "" : "";
      apiPost(
        "/client/error",
        {
          message: _redactPII(String(error?.message || error || "")),  // #93: PII maskele
          stack: _redactPII(String(info?.componentStack || error?.stack || "")),
          route,
        },
        null,
        { silent: true },
      ).catch(() => {});
    } catch {
      /* raporlama başarısız olsa da hata kartı gösterilir */
    }
  }

  reset = () => {
    resetLazyScreens(); // TG 8: yüklenemeyen ekran parçası yeniden istenir
    this.setState({ hasError: false, error: undefined, detailOpen: false });
  };

  render() {
    const { t } = this.props;
    if (this.state.hasError) {
      const loadError = isScreenLoadError(this.state.error);
      const detailOpen = this.state.detailOpen === true;
      return (
        <ErrorScreen
          title={loadError ? t("ortak.hata.programKoptu") : t("ortak.hata.beklenmeyen")}
          text={loadError ? null : t("ortak.hata.ekranGosterilemedi")}
          retryLabel={t("ortak.hata.yenidenDene")}
          onRetry={this.reset}
          detailLabel={t("ortak.hata.ayrinti")}
          detailOpen={detailOpen}
          onToggleDetail={() => this.setState({ detailOpen: !detailOpen })}
          // #93 maskelemesi yalnız BACKEND'e giden kopyaya uygulanıyordu; ekrandaki metin hamdı. Hata mesajı hasta adı/e-posta/telefon
          // içerebilir ve bu ekran ekran-görüntüsü alınıp destek kanallarına gönderiliyor. Aynı maskeyi görünen metne de uygula.
          detail={_redactPII(String(this.state.error?.message || "")) || t("ortak.hata.bilinmeyen")}
        />
      );
    }
    return this.props.children;
  }
}

export const ErrorBoundary = withTranslation()(ErrorBoundaryIc);

/** Hata ekranının görünümü: sınıf bileşeni pencereye göre ölçü okuyamadığı için ayrı işlev. */
function ErrorScreen({ title, text, retryLabel, onRetry, detailLabel, detailOpen, onToggleDetail, detail }: {
  title: string; text: string | null; retryLabel: string; onRetry: () => void; detailLabel: string; detailOpen: boolean; onToggleDetail: () => void; detail: string;
}) {
  const s = useDesignStyles(createStyles);
  const d = useDesign();
  return (
    <View style={s.container}>
      <TriangleAlert color={colors.warn} size={d.control.min} />
      <Text style={s.title}>{title}</Text>
      {text ? <Text style={s.body}>{text}</Text> : null}
      <Button label={retryLabel} icon={<RefreshCw />} onPress={onRetry} />
      {/* BG94 / TG 8: İngilizce teknik satır yalnız istenince (destek için ekran görüntüsü). */}
      <Button variant="ghost" label={detailLabel} icon={detailOpen ? <ChevronDown /> : <ChevronRight />} expanded={detailOpen} onPress={onToggleDetail} testID="hata-ayrinti" />
      {detailOpen ? (
        <ScrollView style={s.detail} contentContainerStyle={s.detailBody}>
          <Text style={s.detailText}>{detail}</Text>
        </ScrollView>
      ) : null}
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    container: { flex: 1, alignItems: "center", justifyContent: "center", gap: d.space.md, padding: d.space.xl, backgroundColor: colors.background },
    title: { color: colors.text, fontSize: d.type.section, fontWeight: "600", textAlign: "center" },
    body: { color: colors.textSecondary, fontSize: d.type.body, textAlign: "center" },
    detail: { flexGrow: 0, maxHeight: d.control.min * 4, alignSelf: "stretch", borderWidth: 1, borderColor: colors.line, borderRadius: radius.control, backgroundColor: colors.surface },
    detailBody: { padding: d.space.md },
    detailText: { color: colors.textSecondary, fontSize: d.type.small, fontFamily: "monospace" },
  });
