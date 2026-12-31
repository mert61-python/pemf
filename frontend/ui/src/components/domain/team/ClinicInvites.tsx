// Author: mertaygn, cglrgrkn
/**
 * "… sizi ekibine çağırdı" kartı (2.4.5 · Y823): açılış ekranında, kabul ya da ret. Kabul edince kişinin bir kişilik kliniğinden ayrılacağı önceden
 * yazar. Yalnız sunucuda kilit açıkken sorulur; cihaz çalışırken kart çizilmez, en üstte seans kartı ve Durdur kalır.
 */
import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { Check, UsersRound } from "lucide-react-native";
import { Button } from "@/components/ui/Button";
import { LaunchNotice } from "@/components/ui/LaunchNotice";
import { roleName } from "@/config/moduleCatalog";
import { useAccess } from "@/context/AccessContext";
import { useLiveData } from "@/context/LiveDataContext";
import { useDesignStyles } from "@/hooks/useDesign";
import { answerInvite, readMyInvites, teamFailureText, type ClinicInvite } from "@/services/clinicTeam";
import { emitToast } from "@/services/toastBridge";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";
import { useTanitimEngeli } from "@/tutorial/tourCard";

export function ClinicInvites({ visible }: { visible: boolean }) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const { view, refresh } = useAccess();
  const { snapshot, gercekSnapshot, donanimBelirsiz } = useLiveData();
  const driving = useTanitimEngeli(gercekSnapshot ?? snapshot, donanimBelirsiz === true);
  const [invites, setInvites] = useState<ClinicInvite[]>([]);
  const [busy, setBusy] = useState<"accept" | "decline" | null>(null);
  // Hak bilgisi her yenilendiğinde (giriş, saatte bir) çağrılar da okunur; kilit kapalıyken `view` yoktur, istek gitmez.
  const known = view !== null;
  const asOf = view?.asOf;
  useEffect(() => {
    if (!known) return setInvites([]);
    let left = false;
    void readMyInvites().then((list) => { if (!left) setInvites(list); });
    return () => { left = true; };
  }, [known, asOf]);

  const invite = invites[0];
  if (!invite || !visible || driving) return null;
  const answer = async (accept: boolean) => {
    setBusy(accept ? "accept" : "decline");
    const r = await answerInvite(invite.id, accept);
    setBusy(null);
    // Çağıran klinikten ayrıldıysa çağrı silinmiştir; kişi için süresi dolmuş çağrıdan farkı yoktur.
    if (!r.ok) emitToast(teamFailureText(t, r.code === "not_found" ? "invite_expired" : r.code), "error");
    else emitToast(accept ? t("ayarlar.ekip.cagri.katildiniz", { klinik: invite.clinic }) : t("ayarlar.ekip.cagri.reddedildi"), "success");
    if (!r.ok && r.code === "offline") return; // çağrı duruyor, yeniden denenir
    setInvites(await readMyInvites());
    if (accept) await refresh();
  };
  return (
    <LaunchNotice icon={<UsersRound />} title={t("ayarlar.ekip.cagri.baslik", { klinik: invite.clinic })} testID="klinik-cagrisi">
      <Text style={s.text}>{t("ayarlar.ekip.cagri.rol", { rol: roleName(t, invite.role) })}</Text>
      {invite.leaves ? <Text style={s.text} testID="klinik-cagrisi-ayrilis">{t("ayarlar.ekip.cagri.ayrilis", { klinik: invite.leaves })}</Text> : null}
      <View style={s.actions}>
        <Button variant="secondary" label={t("ayarlar.ekip.cagri.reddet")} loading={busy === "decline"} disabled={busy !== null} onPress={() => void answer(false)} testID="klinik-cagrisi-reddet" />
        <Button icon={<Check />} label={t("ayarlar.ekip.cagri.kabul")} loading={busy === "accept"} disabled={busy !== null} onPress={() => void answer(true)} testID="klinik-cagrisi-kabul" />
      </View>
    </LaunchNotice>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    text: { color: colors.text, fontSize: d.type.body },
    actions: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: d.space.md },
  });
