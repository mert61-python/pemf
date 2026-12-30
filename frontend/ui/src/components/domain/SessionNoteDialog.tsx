// Author: mertaygn, cglrgrkn
/**
 * Seansın notu (tasarım s. 39): geçmişten çıkmadan küçük pencerede yazılır. Kaydedilemezse pencere yazılanla açık kalır. Seans sürerken de açıktır.
 */
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Check, Pencil } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { useSessionTexts } from "@/components/domain/SessionHistoryRow";
import { Button } from "@/components/ui/Button";
import { ScrollableModalCard } from "@/components/ui/ScrollableModalCard";
import { TextField } from "@/components/ui/TextField";
import { useToast } from "@/components/ui/ToastProvider";
import { useDesignStyles } from "@/hooks/useDesign";
import { useAcikForm } from "@/tutorial/openForm";
import { apiPost } from "@/services/apiClient";
import { startJob } from "@/services/toastBridge";
import type { Design } from "@/theme/design";
import { valueOr } from "@/utils/removedValue";

export function SessionNoteDialog({ visible = true, session, identity, onClose, onSaved }: {
  /** Çağıran, pencereyi basışla kapandıktan sonra kısa süre daha takılı tutar (`useHeldAfterPress`). */
  visible?: boolean;
  session: any;
  /** Etkin operatör. DA-35 (K-d51): değişince pencere kapanır; başkasının yazdığı not yeni hekimin adıyla kaydedilmez. */
  identity: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const s = useDesignStyles(createStyles);
  const x = useSessionTexts(session);
  const [notes, setNotes] = useState<string>(valueOr(session.patient_notes, ""));
  const [saving, setSaving] = useState(false);
  useAcikForm(visible); // DA-34: yazılan not tanıtımla sorulmadan silinmez
  const writer = useRef(identity);
  useEffect(() => {
    if (writer.current !== identity) onClose();
  }, [identity, onClose]);

  const save = async () => {
    setSaving(true);
    const job = `note:${session.id}`;
    const show = startJob(job, showToast);
    const res = await apiPost<{ status: string }>("/history/update_notes", { session_id: session.id, notes }, { status: "error" }, { job });
    setSaving(false);
    if (res.status !== "success") {
      show(t("seans.gecmis.notlarKaydedilemedi"), "error");
      return;
    }
    showToast(t("seans.gecmis.notlarKaydedildi"), "success");
    onSaved();
    onClose();
  };

  return (
    <ScrollableModalCard
      visible={visible}
      onRequestClose={onClose}
      title={t("seans.gecmis.notDuzenle")}
      icon={<Pencil />}
      footer={
        <View style={s.buttons}>
          <Button label={t("ortak.vazgec")} variant="secondary" onPress={onClose} testID="gecmis-not-vazgec" />
          <Button label={t("ayarlar.kaydet")} icon={<Check />} onPress={save} loading={saving} testID="gecmis-not-kaydet" />
        </View>
      }
      testID="gecmis-not-penceresi"
    >
      <TextField
        label={[x.name, x.when].filter(Boolean).join(" · ")}
        accessibilityLabel={t("seans.gecmis.notDuzenleEtiketi", { ad: x.name })}
        value={notes}
        onChangeText={setNotes}
        multiline
        autoFocus
        placeholder={t("seans.gecmis.notPlaceholder")}
        testID={`gecmis-not-kutu-${session.id}`}
      />
    </ScrollableModalCard>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({ buttons: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end", gap: d.space.md } });
