// Author: mertaygn, cglrgrkn
/**
 * "Eşleşmiş cihazlar" kartı — LE1 (istem 68 · sahip Y329): klinik ağında yetkili erişim YALNIZ eşleştirilmiş cihaza; eşleştirmeyi
 * iptal yolu CİHAZIN KENDİ EKRANINDA. Ayarlar onu yalnız cihazın kendi ekranında (`cihazEkrani` = web + backend bu makinede; INC-E-37 (3)) çizer; backend de liste ve
 * kaldırma uçlarını yalnız loopback'ten kabul eder (telefon kendi ya da başkasının eşleştirmesini yönetemez).
 *
 * Kaldırılan cihazın anahtarı sunucuda ANINDA geçersiz olur; o cihaz yeniden kod girmeden hasta verisine ulaşamaz. ACİL DURDUR her
 * cihazdan anahtarsız çalışmaya devam eder (metin bunu söyler — Ö.4-Y8). Liste alınamazsa sessiz kalınmaz: eylem söyleyen ileti.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Globe, Smartphone, Unlink } from "lucide-react-native";
import { Button } from "@/components/ui/Button";
import { InfoLine } from "@/components/ui/InfoLine";
import { List, ListRow } from "@/components/ui/ListRow";
import { Panel } from "@/components/ui/Panel";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";
import { apiGet, apiPost, platformConfirm } from "@/services/apiClient";
import { tanitimGecidiAcik } from "@/services/tourGateway";
import { useToast } from "@/components/ui/ToastProvider";
import { tarihSaatMetni } from "@/utils/dateFormat";
import type { UserMode } from "@/context/UserModeContext";

export interface EslesmisCihaz {
  kimlik: string;
  ad: string;
  tarih: string;
  /** S-242.4 · TE-13: bu eşleşmenin anahtarıyla son geçerli istek ("" = bu açılıştan beri görülmedi; eski backend alanı göndermez). */
  sonGorulme?: string;
}

/** S-242.4 · TE-13: liste ekran açıkken kendiliğinden tazelenir — yeni eşleşme (telefonda kod girildi) çıkıp girmeden görünür (15-12
 *  LattePanda: ikinci satır ancak Ayarlar'dan çıkıp girince gelmişti). Yalnız cihazın kendi ekranı (loopback) — ucuz. */
export const LISTE_YENILEME_MS = 5000;
const UA_TARAYICI = /^Mozilla\//;
const UA_UYGULAMA = /^[A-Za-z][\w.-]*\/\d/;

/** S-242.4: eski kayıtların adı istemcinin User-Agent'ıydı (`okhttp/4.12.0`, `Mozilla/5.0 …`) — iki telefon ayırt edilemiyordu. Böyle bir
 *  ad listede "Telefon (<eşleşme tarihi>)" / "Tarayıcı (<eşleşme tarihi>)" görünür; kayıt DEĞİŞMEZ (VERİ). */
export function gorunenAd(c: EslesmisCihaz, t: TFunction): string {
  const ad = (c.ad || "").trim();
  if (!ad) return t("ayarlar.eslesmisCihazlar.adsiz");
  // INC-D-6 (Y585): tarih uygulamanın TEK biçiminde (`utils/dateFormat`, UX-077) — eskiden ayrı "GG-AA SS:DD" dilimleyicisi.
  if (UA_TARAYICI.test(ad)) return t("ayarlar.eslesmisCihazlar.tarayiciTarihli", { tarih: tarihSaatMetni(c.tarih) });
  if (UA_UYGULAMA.test(ad)) return t("ayarlar.eslesmisCihazlar.telefonTarihli", { tarih: tarihSaatMetni(c.tarih) });
  return ad;
}

/** Simge için: adı tarayıcıyı söyleyen kayıt (eski User-Agent ya da sunucunun verdiği varsayılan ad). */
const tarayiciMi = (c: EslesmisCihaz, t: TFunction): boolean =>
  UA_TARAYICI.test(c.ad || "") || (c.ad || "").startsWith(t("ayarlar.eslesmisCihazlar.varsayilanAdTarayici"));

/** Ayarlar listesindeki «Telefonlar» satırı: kaç cihaz eşleşmiş? `null` = bilinmiyor. Liste ekrandayken (`active`) kart gibi tazelenir; yeni
 *  eşleşen ya da kaldırılan cihaz satırda da görünür (göz R2-8: satır kartın bağlantısını yazıp «Cihaz bağlı» diyordu). */
export function usePairedCount(active: boolean): number | null {
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    if (!active) return undefined;
    let live = true;
    const read = async () => {
      const r = await apiGet<{ cihazlar?: EslesmisCihaz[] } | null>("/auth/eslesmis-cihazlar", null, { silent: true });
      if (live) setCount(Array.isArray(r?.cihazlar) ? r.cihazlar.length : null);
    };
    void read();
    const timer = setInterval(() => void read(), LISTE_YENILEME_MS);
    return () => { live = false; clearInterval(timer); };
  }, [active]);
  return count;
}

/** `onKodYenilendi`: S-LE.3 — yeni eşleştirme kodu (Ayarlar ekrandaki kodu günceller). `profilKipi`: INC-E-38 (3) — açıklamanın dili
 *  (ev sahibinde "hayvanlarınızın bilgileri", araştırmada "örnek kayıtları" — sahip kararı #12; verilmezse klinik metni). */
export function PairedDevicesCard({ onKodYenilendi, profilKipi }: { onKodYenilendi?: (kod: string) => void; profilKipi?: UserMode }) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const { showToast } = useToast();
  const [cihazlar, setCihazlar] = useState<EslesmisCihaz[] | null>(null);
  const [hata, setHata] = useState(false);
  const [mesgul, setMesgul] = useState("");
  // TE-8: geri çağırma ref'te — liste yoklaması (`yukle` + zamanlayıcı) çağıranın her çiziminde yeniden kurulmasın.
  const kodGeriCagir = useRef(onKodYenilendi);
  kodGeriCagir.current = onKodYenilendi;

  const yukle = useCallback(async () => {
    const r = await apiGet<{ cihazlar?: EslesmisCihaz[]; kod?: string } | null>("/auth/eslesmis-cihazlar", null, { silent: true });
    if (!r || !Array.isArray(r.cihazlar)) {
      setHata(true);
      return;
    }
    setHata(false);
    setCihazlar(r.cihazlar);
    // TE-8 (Y529-3): kod her başarılı eşleşmede TÜKETİLİR → ekrandaki kod da her yoklamada tazelenir (GEÇ GELEN VERİ: telefon kodu
    // girince ekran eski kodu göstermeye devam ediyordu; ikinci cihaz eski kodla 403 alırdı). Eski backend `kod` göndermez → dokunulmaz.
    if (typeof r.kod === "string" && r.kod) kodGeriCagir.current?.(r.kod);
  }, []);

  useEffect(() => {
    void yukle();
    const zamanlayici = setInterval(() => void yukle(), LISTE_YENILEME_MS); // S-242.4 · TE-13: geç gelen eşleşme de görünür
    return () => clearInterval(zamanlayici);
  }, [yukle]);

  const kaldir = async (c: EslesmisCihaz) => {
    // DA-39: tanıtımda istek gönderilmez — "kaldırılamadı, yeniden deneyin" değil gerçek neden söylenir.
    if (tanitimGecidiAcik()) {
      showToast(t("ogretici.gecit.yapilmaz"), "info");
      return;
    }
    // BG90: yanlış satıra dokunuş telefonu sormadan düşürüyordu; soru hangi telefon olduğunu söyler.
    const onay = await platformConfirm(t("ayarlar.eslesmisCihazlar.kaldirBaslik"), t("ayarlar.eslesmisCihazlar.kaldirGovde", { ad: gorunenAd(c, t) }),
      t("ayarlar.eslesmisCihazlar.kaldir"), { tehlikeli: true });
    if (!onay) return;
    setMesgul(c.kimlik);
    const r = await apiPost<{ ok?: boolean } | null>(
      "/auth/eslesmis-cihazlar/" + encodeURIComponent(c.kimlik) + "/kaldir",
      {},
      null,
      { silent: true },
    );
    setMesgul("");
    if (r?.ok) {
      showToast(t("ayarlar.eslesmisCihazlar.kaldirildi"), "success");
    } else {
      showToast(t("ayarlar.eslesmisCihazlar.kaldirilamadi"), "error");
    }
    await yukle();
  };

  const kaldirNotu = profilKipi === "pet_owner" ? t("ayarlar.eslesmisCihazlar.aciklamaEvSahibi")
    : profilKipi === "researcher" ? t("ayarlar.eslesmisCihazlar.aciklamaArastirma") : t("ayarlar.eslesmisCihazlar.aciklama");
  const altSatir = (c: EslesmisCihaz): string => [
    t("ayarlar.eslesmisCihazlar.tarih", { tarih: tarihSaatMetni(c.tarih) }),
    c.sonGorulme === undefined ? "" : c.sonGorulme
      ? t("ayarlar.eslesmisCihazlar.sonGorulme", { tarih: tarihSaatMetni(c.sonGorulme) })
      : t("ayarlar.eslesmisCihazlar.sonGorulmeYok"),
  ].filter(Boolean).join(" · ");

  return (
    <Panel title={t("ayarlar.eslesmisCihazlar.baslik")} footer={<View style={s.note}><InfoLine text={kaldirNotu} /></View>} flush testID="eslesmis-cihazlar">
      {hata ? (
        <Text style={[s.message, s.error]} testID="eslesmis-hata">{t("ayarlar.eslesmisCihazlar.listeAlinamadi")}</Text>
      ) : cihazlar && cihazlar.length === 0 ? (
        <Text style={s.message} testID="eslesmis-bos">{t("ayarlar.eslesmisCihazlar.bos")}</Text>
      ) : (
        <List>
          {(cihazlar ?? []).map((c) => (
            <ListRow
              key={c.kimlik}
              title={gorunenAd(c, t)}
              subtitle={altSatir(c)}
              icon={tarayiciMi(c, t) ? <Globe /> : <Smartphone />}
              testID={`eslesmis-${c.kimlik}`}
              trailing={(
                <Button variant="secondary" icon={<Unlink />} label={t("ayarlar.eslesmisCihazlar.kaldir")} accessibilityLabel={t("ayarlar.eslesmisCihazlar.kaldirEtiketi", { ad: gorunenAd(c, t) })}
                  onPress={() => void kaldir(c)} disabled={mesgul === c.kimlik} testID={`eslesmis-kaldir-${c.kimlik}`} />
              )}
            />
          ))}
        </List>
      )}
    </Panel>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    note: { flex: 1 },
    message: { padding: d.layout.pad, color: colors.textSecondary, fontSize: d.type.body },
    error: { color: colors.dangerText },
  });
