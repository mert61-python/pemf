/**
 * "Dil / Language" kartı (Ayarlar · Y161) — bayrak (`I18N_EN_ACIK`) KAPALIYKEN HİÇ ÇİZİLMEZ (Ayarlar onu `dilSecimiGorunur()` ile
 * koşullar; Türkçe görünüm göç boyunca aynen kalır).
 *
 * Seçim bu cihazda saklanır (`dilSec` → AsyncStorage `pemf.dil`), hesaptan / profilden bağımsızdır; değişince bütün ekranlar yeniden
 * çizilir (yeniden başlatma yok). Masaüstünde (backend bu makinede) seçim ayrıca sunucuya bildirilir → launcher ve istek dışı
 * üretimler (zamanlanmış bildirim, arka plan PDF) aynı dili kullanır. Bildirim düşerse arayüz dili yine değişir (sessiz değil:
 * yalnız yerel kayıt düşerse kullanıcıya eylem söyleyen ileti gösterilir).
 * Dil adları kendi dillerinde yazılır ("Türkçe" / "English") — okuyamadığı dilde kalan kullanıcı da bulsun.
 */
import { useTranslation } from "react-i18next";
import { Check } from "lucide-react-native";
import { InfoLine } from "@/components/ui/InfoLine";
import { List, ListRow } from "@/components/ui/ListRow";
import { Panel } from "@/components/ui/Panel";
import { Tabs } from "@/components/ui/Tabs";
import { useDesign } from "@/hooks/useDesign";
import { colors } from "@/theme/tokens";
import { dilSec, type Dil } from "@/i18n";
import { apiPost } from "@/services/apiClient";
import { backendBuMakinede } from "@/services/backendKonumu";
import { useToast } from "@/components/ui/ToastProvider";

/** Dil seçiminin TEK yolu (Y184: Ayarlar kartı + giriş / karşılama ekranlarının `DilSecici`'si AYNI kaydı kullanır). */
export function useDilSecimi(): { etkin: Dil; sec: (d: Dil) => Promise<void> } {
  const { i18n } = useTranslation();
  const { showToast } = useToast();
  const etkin: Dil = i18n.language === "en" ? "en" : "tr";

  const sec = async (d: Dil) => {
    const { dil, kaydedildi } = await dilSec(d);
    // DA-36: bu işlev, basıldığı çizimin dilinden kalma `t`yi taşır → ileti AZ ÖNCE seçilen dilde o an okunur.
    if (!kaydedildi) showToast(i18n.t("ayarlar.dil.kayitHatasi"), "error");
    if (backendBuMakinede()) {
      await apiPost("/settings/arayuz-dili", { dil }, null, { silent: true });
    }
  };
  return { etkin, sec };
}

export function DilSecimKarti() {
  const { t } = useTranslation();
  const d = useDesign();
  const { etkin, sec } = useDilSecimi();
  const diller: { key: Dil; label: string; testID: string }[] = [
    { key: "tr", label: t("ayarlar.dil.secenekTr"), testID: "dil-secenek-tr" },
    { key: "en", label: t("ayarlar.dil.secenekEn"), testID: "dil-secenek-en" },
  ];
  if (!d.phone) {
    return (
      <Panel title={t("ayarlar.dil.baslik")}>
        <Tabs items={diller} value={etkin} onChange={(x) => void sec(x)} />
        <InfoLine text={t("ayarlar.dil.aciklama")} />
      </Panel>
    );
  }
  // Telefonda kendi sayfasında: seçenek başına bir satır, seçili olan işaretli (tasarım s. 150). Sayfanın adı üst çubukta.
  return (
    <>
      <Panel flush>
        <List>
          {diller.map(({ key, label, testID }) => (
            <ListRow key={key} title={label} selected={etkin === key} meta={etkin === key ? <Check color={colors.accent} size={d.control.icon} /> : undefined}
              onPress={() => void sec(key)} testID={testID} />
          ))}
        </List>
      </Panel>
      <InfoLine text={t("ayarlar.dil.aciklama")} />
    </>
  );
}
