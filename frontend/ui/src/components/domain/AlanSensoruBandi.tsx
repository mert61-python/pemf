// Author: mertaygn, cglrgrkn
/**
 * ALAN SENSÖRÜ BANDI (ODD B-6 · ODK-B keşfi 18-11, sahip ekranı 1–2): Y285 MLX bekçisi bir bobinin `B=` telemetrisi kesilince sensörü
 * DÜŞTÜ ilan eder (`coil_status.alanKayip`) ve zile bildirim düşer — ama SEANS sürerken operatör bunu görmüyordu (zil listesine sessizce).
 * Bant, seans / sürüş varken HER ekranda görünür; sensör yeniden bağlanınca (`alanKayip` iner) ya da sürüş bitince kendiliğinden kalkar.
 * Metin "alan sensörü (MLX)" der (kartta TEK MLX var — "Bobin 6 manyetik alan sensörü" kullanıcıya bobine ait bir parça gibi okunuyordu).
 * Bant hiçbir şeyi KAPILAMAZ (Ö.4-Y8: ACİL DURDUR her koşulda erişilebilir) ve sürüşü durdurmaz (yalnız gösterim).
 * D5.08 (kabuk bantları TEK ölçü, OYZ4): "sürüş var mı" `useDonanimCalisiyor`dan (seans ya da çalışan bobin) — bant kendi dar ölçüsünü
 * kurmaz; saf işlev ölçüyü parametre olarak alır.
 */
import { Magnet } from "lucide-react-native";
import i18n from "i18next";
import { useTranslation } from "react-i18next";

import { useLiveData } from "@/context/LiveDataContext";
import { useDonanimCalisiyor } from "@/hooks/useDonanimCalisiyor";
import { ShellBand } from "@/components/ui/ShellBand";

type BantCoil = { id?: number; alanKayip?: boolean };

/** Gösterilecek metin; bant gerekmiyorsa null. YALNIZ sürüş / seans varken (`surus` — `useDonanimCalisiyor`) ve en az bir bobinde
 *  `alanKayip === true` iken. */
export function alanSensoruBandiMetni(
  coils: BantCoil[] | null | undefined,
  surus: boolean,
): { baslik: string; aciklama: string } | null {
  const kayip = (Array.isArray(coils) ? coils : []).filter((c) => c?.alanKayip === true);
  if (!kayip.length || !surus) return null;
  const kanal = kayip.map((c) => String(c.id ?? "?")).join(", ");
  return {
    baslik: i18n.t("bant.alanSensoru.baslik"),
    aciklama: i18n.t("bant.alanSensoru.aciklama", { kanal }),
  };
}

export function AlanSensoruBandi() {
  useTranslation(); // metin çağrı anında çevrilir → dil değişince yeniden çiz
  const { snapshot } = useLiveData();
  const surus = useDonanimCalisiyor();
  const metin = alanSensoruBandiMetni(snapshot?.coils as BantCoil[] | undefined, surus);
  if (!metin) return null;
  return <ShellBand tone="warn" icon={<Magnet />} title={metin.baslik} text={metin.aciklama} testID="alan-sensoru-bandi" />;
}
