// Author: mertaygn, cglrgrkn
/**
 * ANA EKRAN İŞ KARTLARI (istem 136 G5b-1b, B2 — taslak `ZINCIR\ux\taslak\ux3\ana-{V,A}-ideal`).
 *
 * Ana Ekran cihazın parçalarını değil kişinin İŞİNİ gösterir (UX-003 / 042 / 111): solda büyük "Yeni seans" (araştırmada "Yeni deney" —
 * `HomeHero`), sağda son hastalar (araştırmada son deneyler + son analizler). Hiç kayıt yoksa 3 adımlı karşılama kartı (UX-071). Kartlar seansı BAŞLATMAZ:
 * Kontrol ekranını açar (sürüşten önce değerleri gösteren onay orada — LISTE-243 §3 "KALDIRILMAZ"); hasta seçimi Kontrol'e taşınır.
 * Veri ağdan GEÇ gelir (S-242.5): liste açılışta ve `tazele` her değiştiğinde (bağlantı gelince, seans bitince) yeniden okunur.
 * INC-A-38 (Y666): kartlar GÖRÜNEN listeyi (`gorunenListe` — kimlik + kapsam kapısı, Ana Ekran uygular) çizer; kimliksizken kayıt YOK, istem VAR.
 */
import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { Check, GraduationCap, Play, Plus, Upload } from "lucide-react-native";
import { SampleIcon, SpeciesIcon } from "@/components/domain/SubjectIcon";
import { Button } from "@/components/ui/Button";
import { List, ListRow } from "@/components/ui/ListRow";
import { Panel } from "@/components/ui/Panel";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import { useLock } from "@/hooks/useLock";
import { apiGet } from "@/services/apiClient";
import { engelMetni } from "@/tutorial/blockText";
import { useOgretici } from "@/tutorial/TutorialContext";
import { emitToast } from "@/services/toastBridge";
import type { Design } from "@/theme/design";
import { colors, radius } from "@/theme/tokens";
import { listeDurumu, type GorunenListe, type ListeDurumu } from "@/utils/homeView";
import { nameText } from "@/utils/removedValue";
import { shortDateTime } from "@/utils/shortDateTime";
import { speciesLabel } from "@/utils/species";
import { modEtiketi } from "@/utils/sessionValueTag";
import { kisaSeansSaniyesi } from "@/utils/sessionTime";

export const SON_HASTA_SAYISI = 6;
export const SON_DENEY_SAYISI = 5;
export const SON_ANALIZ_SAYISI = 3;
/**
 * INC-A-38 + DOG-3: listeler SAYFALI istenir (limitsiz `/patients` binlerce kayıtlı klinikte tüm tabloyu alan alan deşifre eder, DB kilidini
 * tutar — DENETIM P2). Kapsam istemcide süzüldüğü için sayfa gösterilenden BÜYÜK: "Benim" son kayıtları başkalarınınkiler arasından seçilir.
 */
export const ANA_LISTE_SAYFASI = 30;

export interface AnaHasta {
  id?: string;
  name: string;
  species?: string;
  breed?: string;
  owner?: string | null;
  age?: string | number | null;
  weight?: string | number | null;
  operator_email?: string | null;
}

export interface AnaSeans {
  id?: number;
  patient_name?: string | null;
  session_date?: string;
  start_time?: string;
  started_epoch?: number | null;
  treatment_mode?: string;
  end_time?: string;
  duration_minutes?: number | null;
  /** BG60: AI Pro'da bobinlerin sürdüğü süre (sn); eski / AI Pro dışı kayıtta null. */
  surus_sn?: number | null;
  /** GK6 YENİ-C2: başlangıç / bitiş damgasının farkı (sn); damgasız eski kayıtta null. */
  damga_sn?: number | null;
  operator_email?: string | null;
}

export interface AnaAnaliz {
  id?: number;
  created_at?: string;
  module_id?: string;
  module_label?: string;
  patient_name?: string;
  operator_email?: string | null;
}

/**
 * GEÇ GELEN liste. `yol` null → istek YOK (profilde kullanılmayan liste). `tazele` değişince yeniden okunur; eski yanıt (bağımlılık
 * değiştikten sonra gelen) YAZILMAZ. Yeniden okurken önceki liste ekranda KALIR (titreme yok).
 */
export function useAnaEkranListesi<T>(yol: string | null, zarfli: boolean, enCok: number, tazele: string): ListeDurumu<T> {
  const [durum, setDurum] = useState<ListeDurumu<T>>({ tur: "yukleniyor" });
  useEffect(() => {
    if (!yol) return undefined;
    let gecerli = true;
    void apiGet<unknown>(yol, null, { silent: true }).then((yanit) => {
      if (gecerli) setDurum(listeDurumu<T>(yanit, zarfli, enCok));
    });
    return () => {
      gecerli = false;
    };
  }, [yol, zarfli, enCok, tazele]);
  return durum;
}

function seansZamani(s: AnaSeans): string {
  if (typeof s.started_epoch === "number" && Number.isFinite(s.started_epoch)) return shortDateTime(s.started_epoch * 1000);
  return shortDateTime(`${s.session_date ?? ""} ${s.start_time ?? ""}`.trim());
}

/** Panel başlığının sağındaki "Tümü". */
function AllLink({ testID, onPress }: { testID: string; onPress: () => void }) {
  const { t } = useTranslation();
  return <Button variant="link" size="sm" label={t("ana.sonHastalar.tumu")} accessibilityLabel={t("ana.sonHastalar.tumu")} onPress={onPress} testID={testID} />;
}

/** Liste yerine tek cümle: okunamadı, kimlik istemi, kayıt yok. INC-A-38: kimlik istemi metni çağırandan (`kimlikIstemi` tek kaynak; Y113). */
function Message({ text, warn, testID }: { text: string; warn?: boolean; testID?: string }) {
  const s = useDesignStyles(createStyles);
  return <Text style={[s.message, warn && s.warn]} testID={testID}>{text}</Text>;
}

export function SonHastalarKarti({
  durum,
  kimlikIstemi,
  onSeans,
  onTumu,
  onEkle,
}: {
  durum: GorunenListe<AnaHasta>;
  kimlikIstemi: string;
  onSeans: (h: AnaHasta) => void;
  onTumu: () => void;
  onEkle: () => void;
}) {
  const { t } = useTranslation();
  const d = useDesign();
  const yazmaKilidi = useLock()({ permission: "patient.write" });
  if (durum.tur === "yukleniyor") return null;
  return (
    <Panel
      title={t("ana.sonHastalar.baslik")}
      action={<AllLink testID="ana-son-hastalar-tumu" onPress={onTumu} />}
      flush
      footer={<Button variant="secondary" icon={<Plus />} label={t("ana.sonHastalar.ekle")} accessibilityLabel={t("ana.sonHastalar.ekle")} onPress={onEkle} locked={yazmaKilidi} testID="ana-hasta-ekle" />}
      testID="ana-son-hastalar"
    >
      {durum.tur === "okunamadi" ? (
        <Message warn text={t("ana.sonHastalar.okunamadi")} />
      ) : durum.tur === "kimlikYok" ? (
        <Message warn text={kimlikIstemi} testID="ana-kimlik-istemi" />
      ) : durum.liste.length === 0 ? (
        <Message text={t("ana.sonHastalar.kapsamdaYok", { hastalar: t("kabuk.menu.hastalar"), tumKapsam: t("hasta.sozluk.klinik.tumKapsam") })} />
      ) : (
        <List>
          {durum.liste.map((h, i) => (
            <ListRow
              key={h.id ?? `${h.name}-${i}`}
              title={h.name}
              // SHP-12 b dersi: boş alan tek başına "·" bırakmaz
              subtitle={[speciesLabel(t, h.species), h.breed].filter(Boolean).join(" · ")}
              icon={d.phone ? undefined : <SpeciesIcon species={h.species} />}
              trailing={
                <Button
                  variant="secondary"
                  icon={<Play />}
                  label={t("ana.sonHastalar.seans")}
                  accessibilityLabel={t("ana.sonHastalar.seansEtiketi", { ad: h.name })}
                  onPress={() => onSeans(h)}
                  testID={`ana-son-hasta-${i}`}
                />
              }
            />
          ))}
        </List>
      )}
    </Panel>
  );
}

export function SonDeneylerKarti({
  durum,
  kimlikIstemi,
  onTumu,
}: {
  durum: GorunenListe<AnaSeans>;
  kimlikIstemi: string;
  onTumu: () => void;
}) {
  const { t } = useTranslation();
  const d = useDesign();
  const s = useDesignStyles(createStyles);
  if (durum.tur === "yukleniyor") return null;
  const sure = (x: AnaSeans): string | null => {
    const kisaSn = kisaSeansSaniyesi(x); // BG60: 1 dakikadan kısa deney "0 dk" değil saniye (Geçmiş'le aynı kural)
    if (kisaSn !== null) return t("seans.detay.sureSn", { s: kisaSn });
    // G5b1b-8: süresi bilinmeyen deney "0 dk" yazmaz (uydurma) — süresiz satır.
    return x.duration_minutes == null ? null : t("ana.dakika", { dk: x.duration_minutes });
  };
  return (
    <Panel
      title={t("ana.sonDeneyler.baslik")}
      action={<AllLink testID="ana-son-deneyler-tumu" onPress={onTumu} />}
      flush
      // UX-042 [Dışa aktar]: dışa aktarma (CSV / PDF, seçimli) Geçmiş'te — düğme gerçeği söyler: oraya götürür
      footer={<Button variant="link" icon={<Upload />} label={t("ana.sonDeneyler.disaAktar")} accessibilityLabel={t("ana.sonDeneyler.disaAktar")} onPress={onTumu} testID="ana-disa-aktar" />}
      testID="ana-son-deneyler"
    >
      {durum.tur === "okunamadi" ? (
        <Message warn text={t("ana.sonDeneyler.okunamadi")} />
      ) : durum.tur === "kimlikYok" ? (
        <Message warn text={kimlikIstemi} testID="ana-kimlik-istemi" />
      ) : durum.liste.length === 0 ? (
        <Message text={t("ana.sonDeneyler.kapsamdaYok")} />
      ) : (
        <List>
          {durum.liste.map((x, i) => (
            <ListRow
              key={x.id ?? i}
              title={nameText(t, x.patient_name) || t("ana.sonDeneyler.ornekYok")}
              subtitle={[modEtiketi(t, x.treatment_mode || "") || "—", sure(x)].filter(Boolean).join(" · ")}
              icon={d.phone ? undefined : <SampleIcon hint={`${x.treatment_mode ?? ""} ${x.patient_name ?? ""}`} />}
              meta={<Text style={s.date}>{seansZamani(x)}</Text>}
              testID={`ana-son-deney-${i}`}
            />
          ))}
        </List>
      )}
    </Panel>
  );
}

/**
 * MET-4 (INC-A-40): sunucu `module_label`'ı TÜRKÇE yazar (kayıt anının dili) — bilinen modül kimliği seçili dildeki başlık anahtarına
 * eşlenir (anahtarlar B'nin `ai.json`'u, YALNIZ OKUNUR; TR değerleri sunucu etiketiyle BAYT BAYT aynı). Bilinmeyen kimlikte etiket AYNEN.
 */
export function analizModulAdi(t: TFunction, a: AnaAnaliz): string | undefined {
  switch (a.module_id) {
    case "em_petri":
      return t("ai.petri.baslik");
    case "em_fantom":
      return t("ai.fantom.baslik");
    case "kidney_ct":
      return t("ai.modul.bobrekCt.ad");
    default:
      return a.module_label;
  }
}

export function SonAnalizlerKarti({
  durum,
  kimlikIstemi,
  onTumu,
}: {
  durum: GorunenListe<AnaAnaliz>;
  kimlikIstemi: string;
  onTumu: () => void;
}) {
  const { t } = useTranslation();
  const d = useDesign();
  const s = useDesignStyles(createStyles);
  if (durum.tur === "yukleniyor") return null;
  return (
    <Panel
      title={t("ana.sonAnalizler.baslik")}
      action={<AllLink testID="ana-son-analizler-tumu" onPress={onTumu} />}
      flush
      testID="ana-son-analizler"
    >
      {durum.tur === "okunamadi" ? (
        <Message warn text={t("ana.sonAnalizler.okunamadi")} />
      ) : durum.tur === "kimlikYok" ? (
        <Message warn text={kimlikIstemi} testID="ana-kimlik-istemi" />
      ) : durum.liste.length === 0 ? (
        <Message text={durum.hamBos ? t("ana.sonAnalizler.bos") : t("ana.sonAnalizler.kapsamdaYok")} />
      ) : (
        <List>
          {durum.liste.map((a, i) => {
            const ornek = nameText(t, a.patient_name) || t("ana.sonDeneyler.ornekYok");
            const modul = analizModulAdi(t, a);
            return (
              <ListRow
                key={a.id ?? i}
                title={modul ?? ornek}
                subtitle={modul ? ornek : undefined}
                icon={d.phone ? undefined : <SampleIcon hint={`${a.module_id ?? ""} ${a.module_label ?? ""}`} />}
                meta={<Text style={s.date}>{shortDateTime(a.created_at)}</Text>}
                testID={`ana-son-analiz-${i}`}
              />
            );
          })}
        </List>
      )}
    </Panel>
  );
}

/** DA-38: bu profilin ilk tanıtımı. Bölüm yoksa ya da tanıtım zaten açıksa çizilmez; gerçek cihaz engeli varsa sarı değildir, dokununca nedeni. */
function TanitimiIzle() {
  const { t } = useTranslation();
  const o = useOgretici();
  if (!o || o.bolumler.length === 0 || o.durum.bolum) return null;
  const engel = o.engel ? engelMetni(t, o.engel) : null;
  return (
    <Button
      variant={engel ? "ghost" : "link"}
      icon={<GraduationCap />}
      label={t("ana.karsilama.tanitim")}
      accessibilityLabel={t("ana.karsilama.tanitim")}
      accessibilityHint={engel ?? undefined}
      onPress={() => (engel ? emitToast(engel, "info") : void o.baslat(o.bolumler[0].id))}
      testID="ana-karsilama-tanitim"
    />
  );
}

/** UX-071: hiç kayıt yokken 3 adım + "Tanıtımı izle". İlk açılış önerisi ayrı (`TourRecommend`, sırası PemfApp'te). */
export function KarsilamaKarti({ arastirma, kayitVar = false, onEkle, onBaslat }: { arastirma: boolean; /** Kaydı olan kişide ilk adım yapılmış görünür. */ kayitVar?: boolean; onEkle: () => void; onBaslat: () => void }) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const adimlar = arastirma
    ? [t("ana.karsilama.adim1Arastirma"), t("ana.karsilama.adim2Arastirma"), t("ana.karsilama.adim3Arastirma")]
    : [t("ana.karsilama.adim1"), t("ana.karsilama.adim2"), t("ana.karsilama.adim3")];
  const ekle = arastirma ? t("ana.karsilama.ekleArastirma") : t("ana.karsilama.ekle");
  const yazmaKilidi = useLock()({ permission: "patient.write" });
  const ekranaGit = arastirma ? t("ana.karsilama.baslatArastirma") : t("ana.karsilama.baslat");
  return (
    <Panel
      title={arastirma ? t("ana.karsilama.baslikArastirma") : t("ana.karsilama.baslik")}
      flush
      footer={
        <>
          <Button variant="link" icon={<Play />} label={ekranaGit} accessibilityLabel={ekranaGit} onPress={onBaslat} testID="ana-karsilama-baslat" />
          <TanitimiIzle />
        </>
      }
      testID="ana-karsilama"
    >
      <List>
        {adimlar.map((a, i) => (
          <ListRow
            key={a}
            title={a}
            leading={
              <View style={s.step} testID={i === 0 && kayitVar ? "ana-karsilama-tamam" : undefined}>
                {i === 0 && kayitVar ? <Check color={colors.good} size={s.stepNumber.fontSize} /> : <Text style={s.stepNumber}>{i + 1}</Text>}
              </View>
            }
            trailing={i === 0 && !kayitVar ? <Button variant="secondary" icon={<Plus />} label={ekle} accessibilityLabel={ekle} onPress={onEkle} locked={yazmaKilidi} testID="ana-karsilama-ekle" /> : undefined}
          />
        ))}
      </List>
    </Panel>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    message: { color: colors.textSecondary, fontSize: d.type.body, padding: d.layout.pad },
    warn: { color: colors.warn },
    date: { color: colors.textSecondary, fontSize: d.type.small, fontVariant: ["tabular-nums"] },
    step: { width: d.control.slot, height: d.control.slot, borderRadius: radius.pill, backgroundColor: colors.surfaceSelected, alignItems: "center", justifyContent: "center" },
    stepNumber: { color: colors.text, fontSize: d.type.row, fontWeight: "700" },
  });
