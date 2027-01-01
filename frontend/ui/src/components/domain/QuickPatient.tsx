// Author: mertaygn, cglrgrkn
/**
 * UX-031 (B3 · A:G5b-2) — HASTA SEÇMEDEN BAŞLAT'A BASINCA hızlı seçim: "Hasta seçilmedi — yukarıdan hasta seçin" uyarısı (kritik metin, AYNEN)
 * kapanınca seçici 480 px yukarıdaydı. Başlat'ın HEMEN üstünde son 3 kayıt (sunucu sırası yeniden eskiye) + [Hasta ekle] + kapat; seçince
 * hasta seçilir, Başlat'a bir kez daha basılır (başlatma kendiliğinden YAPILMAZ — değer onayı / kapı aynı yol).
 * KAPSAM: seçicinin kuralı AYNEN — `effectiveScope` + `inScope` (D2.68 · Y103 fail-closed · Y115); yapısal kapı `/patients` okuyan her dosyada
 * `inScope(` arar (frontend/ui/tests/test_scope_ownership.py).
 */
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { Plus, RefreshCw } from "lucide-react-native";
import { useTranslation } from "react-i18next";

import { SampleIcon, SpeciesIcon } from "@/components/domain/SubjectIcon";
import { Button } from "@/components/ui/Button";
import { CloseButton } from "@/components/ui/CloseButton";
import { List, ListRow } from "@/components/ui/ListRow";
import { Panel } from "@/components/ui/Panel";
import { useAppNav } from "@/context/AppNavContext";
import { useLock } from "@/hooks/useLock";
import { useOpenNewRecord } from "@/hooks/useOpenNewRecord";
import { useOperatorOptional } from "@/context/OperatorContext";
import { useBringIntoView } from "@/context/ScrollToContext";
import { useUserMode } from "@/context/UserModeContext";
import { apiGet } from "@/services/apiClient";
import { useDesignStyles } from "@/hooks/useDesign";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";
import { effectiveScope, inScope, kimlikIstemi, kimlikIstemiMetni } from "@/utils/patientScope";
import { sahipYazisi, secilenHasta, type HastaKaydi } from "@/utils/patientIdentity";
import { profilSozlugu } from "@/utils/profileTerms";
import { speciesLabel } from "@/utils/species";

interface Hasta extends HastaKaydi { id: string; species?: string; operator_email?: string | null }

/** Kaç kayıt (UX-031: "son 3 hasta"). */
export const HIZLI_SECIM_SAYISI = 3;
/** INC-A-53 (3) (PF-1 / DOG-3): sayfalı istek — limitsiz /patients 3 satır için bütün tabloyu deşifre ettirir (Ana Ekran'la aynı sayfa). */
export const HIZLI_SECIM_SAYFASI = 30;

export function QuickPatient({ onKapat }: { onKapat: () => void }) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const { setSelectedPatient } = useAppNav();
  const yeniKayitAc = useOpenNewRecord(true);
  const yazmaKilidi = useLock()({ permission: "patient.write" });
  const { isExpert, isResearcher } = useUserMode();
  const S = profilSozlugu({ petOwner: !isExpert && !isResearcher, researcher: isResearcher });
  const op = useOperatorOptional();
  const myEmail = (op?.operatorEmail || "").toLowerCase();
  const kapsam = effectiveScope("all", { isExpert, isResearcher, operatorKayitli: (op?.operators?.length ?? 0) > 0 });
  // INC-A-53 (3) (DG-5): "okunamadı" BOŞ liste DEĞİL (503 "DB açılamadı" → "Kayıtlı hasta yok" + [Hasta ekle] = ÇİFT kart; D2-3.1 / D2.66).
  const [liste, setListe] = useState<Hasta[] | "okunamadi" | null>(null);
  const [deneme, setDeneme] = useState(0);
  // Üstteki uzun hasta listesi bununla yer değiştirince içerik yukarı kayar; kayıtlar gelince de kutu büyür → görünmüyorsa sayfa ona gider.
  const kutu = useBringIntoView(useMemo(() => ({ liste }), [liste]));

  useEffect(() => {
    let iptal = false;
    void apiGet<{ data?: Hasta[] } | null>(`/patients?limit=${HIZLI_SECIM_SAYFASI}`, null, { silent: true }).then((r) => {
      if (!iptal) setListe(r && Array.isArray(r.data) ? r.data : "okunamadi");
    });
    return () => { iptal = true; };
  }, [deneme]);

  const son = (Array.isArray(liste) ? liste : []).filter((h) => inScope(h, kapsam, myEmail)).slice(0, HIZLI_SECIM_SAYISI);

  return (
    <View ref={kutu}>
      <Panel testID="kontrol-hasta-hizli" flush>
        <View style={s.head}>
          <Text style={s.title}>{t("hasta.kapi.hizliBaslik")}</Text>
          <CloseButton onPress={onKapat} testID="kontrol-hasta-hizli-kapat" />
        </View>
        {liste === null ? (
          <View style={s.block}><ActivityIndicator color={colors.accent} /></View>
        ) : liste === "okunamadi" ? (
          <View style={s.block} testID="kontrol-hasta-hizli-okunamadi">
            <Text style={s.note}>{t("hasta.kapi.hizliOkunamadi")}</Text>
            <Button variant="secondary" icon={<RefreshCw />} label={t("ortak.tekrarDene")} onPress={() => { setListe(null); setDeneme((n) => n + 1); }}
              testID="kontrol-hasta-hizli-yeniden" />
          </View>
        ) : son.length === 0 ? (
          <View style={s.block}>
            <Text style={s.note}>{!myEmail ? kimlikIstemi(kimlikIstemiMetni(), op?.kimlikDbOkunamiyor) : S.bos}</Text>
          </View>
        ) : (
          <List>
            {son.map((h) => {
              const sahip = sahipYazisi(t, h.owner, isResearcher ? "researcher" : isExpert ? "veterinarian" : "pet_owner"); // BG2
              return (
                <ListRow key={h.id} title={h.name} subtitle={[speciesLabel(t, h.species), sahip].filter(Boolean).join(" · ")}
                  icon={isResearcher ? <SampleIcon hint={h.species} /> : <SpeciesIcon species={h.species} />}
                  accessibilityLabel={[t("hasta.kapi.secEtiketi", { name: h.name }), sahip].filter(Boolean).join(", ")}
                  onPress={() => { setSelectedPatient(secilenHasta(h)); onKapat(); }} />
              );
            })}
          </List>
        )}
        <View style={s.foot}>
          <Button variant="link" icon={<Plus />} label={S.ekle} onPress={() => { onKapat(); yeniKayitAc(); }} locked={yazmaKilidi} testID="kontrol-hasta-hizli-ekle" />
        </View>
      </Panel>
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    head: { flexDirection: "row", alignItems: "center", gap: d.space.sm, paddingLeft: d.layout.pad, paddingRight: d.space.xs },
    title: { flex: 1, color: colors.text, fontSize: d.type.body, fontWeight: "600" },
    block: { alignItems: "flex-start", gap: d.space.sm, paddingHorizontal: d.layout.pad, paddingVertical: d.space.sm },
    note: { color: colors.textSecondary, fontSize: d.type.body },
    foot: { flexDirection: "row", paddingHorizontal: d.space.xs },
  });
