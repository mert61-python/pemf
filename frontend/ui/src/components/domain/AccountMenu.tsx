// Author: mertaygn, cglrgrkn
/**
 * E-POSTA HESAPLARI — çoklu hesap menüsü (CH1 · Y151 / S-SG.6, sahip 2026-10-14: "ikisi de şimdi").
 *
 * Bu cihazda AÇIK e-posta hesapları (etkin işaretli) · başka hesaba tek dokunuşla geçiş · "Hesap ekle" · birden çok hesapta hesap başına "Çıkış" ·
 * "Tüm hesaplardan çık" (tek hesapta "Çıkış yap"). Profil çipi menüsünden ve "Hekim Değiştir (bu cihaz)" penceresindeki bağlantıdan açılır.
 *
 * ⚠️ HESAP ≠ HEKİM (metin bunu ayırır): hesap = giriş yapılan E-POSTA (jeton, abonelik, AI geçmişi); hekim = bu cihazı paylaşan, PIN'le
 * seçilen kişi ("Hekim Değiştir (bu cihaz)"). Hesap geçişi hekim kilidini ATLATMAZ: çok kullanıcılı cihazda geçmeden ÖNCE seçili hekim
 * kilitlenir (sunucuda da), yeni hesapta yeniden seçilir.
 * ⚠️ HASTA GÜVENLİĞİ: seans sürerken / bobinler çalışırken / donanım belirsizken geçiş, ekleme ve ETKİN hesaptan çıkış KAPALI ve
 * nedeni yazılı (`hesapGecisiEngeli`, teardown koruması ile AYNI koşullar — A-59 / Y55). ACİL DURDUR bu pencerede de erişilebilir
 * (`ModalEmergencyStop`, ortak kartta).
 * "Tüm hesaplardan çık" kabuğun MEVCUT teardown korumalı çıkışını çağırır (yeni akış yok).
 */
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Check, LogOut, Mail, User, UserPlus } from "lucide-react-native";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { List, ListRow } from "@/components/ui/ListRow";
import { ModalActions, ScrollableModalCard } from "@/components/ui/ScrollableModalCard";
import { useAuth } from "@/context/AuthContext";
import { useLiveData } from "@/context/LiveDataContext";
import { terimler, type Kip } from "@/components/domain/OperatorSwitcher";
import { useOperatorOptional } from "@/context/OperatorContext";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import { platformConfirm } from "@/services/apiClient";
import { epostaAnahtari } from "@/services/accountBox";
import { hesapGecisiEngeli, onaySonrasiEngel } from "@/services/accountHop";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";
import { useTranslation } from "react-i18next";

/** GK6 YENİ-B1: satıra sığmayan adres @'ten sonra bölünür (genişliksiz boşluk); ekran okuyucu etiketi adresi olduğu gibi okur. */
const emailTitle = (email: string) => email.replace("@", "@\u200B");

export function AccountMenu({
  visible,
  onClose,
  onTumundenCik,
  kip,
}: {
  visible: boolean;
  onClose: () => void;
  /** Kabuğun teardown korumalı çıkışı (AppShell `handleLogout`) — TÜM hesaplardan çıkar. */
  onTumundenCik: () => void;
  /** Etkin profil — yalnız açıklama metni. BG45: hayvan sahibine jeton, abonelik, PIN anlatılmaz; araştırmada düğmenin adı "Araştırmacı Değiştir". */
  kip?: Kip | null;
}) {
  const { t } = useTranslation();
  const { baslik, cogul } = terimler(t)[kip ?? "veterinarian"];
  const { session, hesaplar, hesabaGec, hesaptanCik, hesapEkle } = useAuth();
  const { gercekSnapshot, snapshot, donanimBelirsiz } = useLiveData();
  const op = useOperatorOptional();
  const [mesgul, setMesgul] = useState(false);
  const [cikilan, setCikilan] = useState<string | null>(null);
  const [hata, setHata] = useState("");
  const s = useDesignStyles(createStyles);
  // P3-9: kişi değiştirme düğmesinin YERİ söylenir; üst çubuktaki düğme seçili kişinin adını taşır, sabit bir adı yoktur. Kural kabukta (`cipBaslikta`):
  // düğme yalnız telefonda ve tek kullanıcılı kurulumda profil menüsünün satırıdır, orada adıyla durur.
  const inProfileMenu = useDesign().phone && !(op && (op.active || op.multiUser || op.kimlikDbOkunamiyor));

  // INC-A-74 (4): öğretici tanıtımında ekrandaki kart ÖRNEKTİR — engeli gerçek kart belirler (`useTeardownGuard` ile aynı).
  const engel = hesapGecisiEngeli(gercekSnapshot ?? snapshot, donanimBelirsiz);
  const liste = hesaplar && hesaplar.length > 0 ? hesaplar : session?.email ? [session.email] : [];
  const etkinMi = (e: string) => epostaAnahtari(e) === epostaAnahtari(session?.email);
  // Geçiş hekim kilidini ATLATMAZ: çok kullanıcılı cihazda seçili hekim kilitlenir (jeton sunucuda da iptal — D2.E14).
  const hekimiKilitle = () => {
    if (op?.multiUser && op.active) op.lock();
  };

  const kapat = () => {
    setHata("");
    onClose();
  };

  const gec = async (eposta: string) => {
    if (engel || mesgul || !hesabaGec) return;
    setMesgul(true);
    setHata("");
    hekimiKilitle();
    const r = await hesabaGec(eposta);
    setMesgul(false);
    if (r.ok) kapat();
    else setHata(r.hata || t("hesap.menu.degistirilemedi"));
  };

  const cik = async (eposta: string) => {
    if (mesgul || !hesaptanCik) return;
    const etkin = etkinMi(eposta);
    /* istanbul ignore if -- ULASILAMAZ: etkin hesabın Çıkış düğmesi aynı koşulla pasif */
    if (etkin && engel) return; // etkin hesaptan çıkış = geçiş / söküm → seans sürerken kapalı
    const ok = await platformConfirm(
      t("hesap.menu.cikisBaslik"),
      etkin
        ? t("hesap.menu.cikisGovdeGecer", { eposta })
        : t("hesap.menu.cikisGovdeBaska", { eposta, etkin: session?.email ?? "" }),
      t("kabuk.cikis.etiket"),
    );
    if (!ok) return;
    setMesgul(true);
    setCikilan(eposta);
    setHata("");
    if (etkin) {
      // S-SGI.6: onay penceresi açıkken seans başladıysa etkin hesaptan çıkış (= söküm / geçiş) İPTAL — taze durum backend'den.
      const sonra = await onaySonrasiEngel();
      if (sonra) {
        setMesgul(false);
        setCikilan(null);
        setHata(sonra);
        return;
      }
      hekimiKilitle();
    }
    const r = await hesaptanCik(eposta);
    setMesgul(false);
    setCikilan(null);
    if (!r.ok) setHata(r.hata || t("hesap.menu.cikilamadi"));
  };

  const ekle = async () => {
    if (engel || mesgul || !hesapEkle) return;
    hekimiKilitle();
    kapat();
    await hesapEkle();
  };

  const birdenCok = liste.length > 1;
  const cikisEtiketi = birdenCok ? t("kabuk.cikis.tumHesaplar") : t("kabuk.cikis.etiket");
  return (
    <ScrollableModalCard
      visible={visible}
      onRequestClose={kapat}
      onBackdropPress={kapat}
      title={t("hesap.menu.epostaHesaplariBuCihaz")}
      icon={<Mail />}
      testID="hesap-menusu"
      footer={(
        <ModalActions>
          <Button variant="dangerOutline" size="lg" label={cikisEtiketi} onPress={() => { kapat(); onTumundenCik(); }} />
          <Button variant="secondary" size="lg" label={t("ortak.kapat")} onPress={kapat} />
          <Button size="lg" icon={<UserPlus />} label={t("hesap.menu.hesapEkle")} onPress={() => void ekle()} disabled={!!engel || mesgul} />
        </ModalActions>
      )}
    >
      <Text style={s.quiet} testID="hesap-menusu-aciklama">{kip === "pet_owner"
        ? t("hesap.menu.aciklamaEvSahibi")
        : inProfileMenu ? t("hesap.menu.aciklamaTelefon", { cogul, dugme: t("hesap.operator.baslikDegistir", { baslik }) }) : t("hesap.menu.aciklama", { cogul })}</Text>
      {engel ? <Text style={s.warn} accessibilityRole="alert" testID="hesap-menusu-engel">{engel}</Text> : null}
      <View style={s.list}>
        <List>
          {liste.map((e) => {
            const etkin = etkinMi(e);
            return (
              <View key={e} testID={`hesap-satiri-${e}`}>
                <ListRow
                  title={emailTitle(e)}
                  longTitle
                  icon={<User />}
                  selected={etkin}
                  disabled={etkin || !!engel || mesgul}
                  onPress={() => void gec(e)}
                  accessibilityLabel={etkin ? t("hesap.menu.etkinHesapEtiketi", { e }) : t("hesap.menu.hesabaGecEtiketi", { e })}
                  meta={etkin ? <Badge tone="good" icon={<Check />} label={t("hesap.menu.etkin")} /> : <Text style={s.quiet}>{t("hesap.menu.gec")}</Text>}
                  // 2.4.5 #48: tek hesapta satırdaki "Çıkış" ile alttaki "Çıkış yap" aynı işti; alttaki kalır (o seansı da durdurur).
                  trailing={birdenCok ? (
                    <Button variant="secondary" icon={<LogOut />} label={cikilan === e ? t("kabuk.cikis.cikiliyor") : t("ortak.cikis")} loading={cikilan === e}
                      accessibilityLabel={cikilan === e ? t("kabuk.cikis.cikiliyor") : t("hesap.menu.hesaptanCikEtiketi", { e })}
                      onPress={() => void cik(e)} disabled={mesgul || (etkin && !!engel)} />
                  ) : undefined}
                />
              </View>
            );
          })}
        </List>
      </View>
      {hata ? <Text style={s.error} accessibilityRole="alert" testID="hesap-menusu-hata">{hata}</Text> : null}
    </ScrollableModalCard>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    quiet: { color: colors.textSecondary, fontSize: d.type.small },
    warn: { color: colors.warn, fontSize: d.type.body },
    error: { color: colors.dangerText, fontSize: d.type.body },
    // Satırlar pencerenin yazısıyla aynı sol kenardan başlar.
    list: { marginHorizontal: -d.layout.pad },
  });
