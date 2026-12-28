// Author: mertaygn, cglrgrkn
/**
 * DA-58 (sahip Y771 (4)): telefon, cihaz ekranındaki eşleştirme karekodunu kamerayla okur. YALNIZ telefon uygulaması (tarayıcı klinik ağında
 * kamera açamaz). İzin reddi kalıcı kutu + ayarlar düğmesi (`IzinKutusu`); elle kod girme her durumda altta durur.
 */
import { useRef, useState } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import { ScanLine, X } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/Button";
import { IzinKutusu, useIzinRed } from "@/components/domain/IzinKutusu";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";
import { readPairingQr } from "@/utils/pairingQr";

export function PairingQrScanner({ open, onOpenChange, onCode, disabled }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Geçerli bir PEMF Vet karekodu okundu — açılış başına BİR kez (kamera aynı kareyi saniyede onlarca kez bildirir). */
  onCode: (code: string) => void;
  disabled: boolean;
}) {
  const s = useDesignStyles(createStyles);
  const { t } = useTranslation();
  const [permission, requestPermission] = useCameraPermissions();
  const denied = useIzinRed();
  const [foreign, setForeign] = useState(false);
  const done = useRef(false);
  if (Platform.OS === "web") return null;

  const start = async () => {
    if (!permission?.granted && !(await requestPermission()).granted) {
      denied.reddet("kamera");
      return;
    }
    denied.kapat();
    setForeign(false);
    done.current = false;
    onOpenChange(true);
  };
  const scanned = (text: string) => {
    if (done.current) return;
    const code = readPairingQr(text);
    setForeign(!code);
    if (!code) return;
    done.current = true;
    onOpenChange(false);
    onCode(code);
  };

  if (!open) {
    return (
      <>
        <Button label={t("ayarlar.eslestirmeRehberi.karekodOkut")} block onPress={() => void start()} disabled={disabled} icon={<ScanLine />} />
        <IzinKutusu tur={denied.red} onKapat={denied.kapat} />
      </>
    );
  }
  return (
    <View style={s.box}>
      <CameraView style={s.camera} facing="back" barcodeScannerSettings={{ barcodeTypes: ["qr"] }} onBarcodeScanned={(e) => scanned(e.data)}
        testID="eslesme-karekod-kamera" />
      <Text style={s.hint} accessibilityLiveRegion="polite" testID="eslesme-karekod-yonerge">
        {foreign ? t("ayarlar.eslestirmeRehberi.karekodYabanci") : t("ayarlar.eslestirmeRehberi.karekodTutun")}
      </Text>
      <Button label={t("ayarlar.eslestirmeRehberi.karekodKapat")} variant="secondary" size="lg" block onPress={() => onOpenChange(false)} icon={<X />} />
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    box: { gap: d.space.sm },
    camera: { height: d.control.min * 5, borderRadius: radius.control, overflow: "hidden" },
    hint: { color: colors.text, fontSize: d.type.body },
  });
