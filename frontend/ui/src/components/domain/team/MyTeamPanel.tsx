// Author: mertaygn, cglrgrkn
/**
 * Ayarlar'ın «Ekibim» bölümü (2.4.5 · Y823, Y839): klinik yöneticisi üyeleri görür, rolünü ve ne kullanacağını değiştirir, çağırır, çıkarır.
 * Kurallar veri tabanındadır; reddedilen işin nedeni kendi cümlesiyle yazar. İnternet yokken liste kalır, düğmeler kapanır, bağlantı gelince
 * kendiliğinden yenilenir.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";
import i18n, { type TFunction } from "i18next";
import { CloudOff, RefreshCw, UserRound } from "lucide-react-native";
import { InviteForm } from "@/components/domain/team/InviteForm";
import { MemberEditor } from "@/components/domain/team/MemberEditor";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { List, ListRow, ListSkeleton } from "@/components/ui/ListRow";
import { Notice } from "@/components/ui/Notice";
import { Panel } from "@/components/ui/Panel";
import { roleName } from "@/config/moduleCatalog";
import { useAccess } from "@/context/AccessContext";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import { useNetworkReachability } from "@/hooks/useNetworkReachability";
import { platformConfirm } from "@/services/apiClient";
import {
  cancelInvite, inviteMember, readTeam, removeMember, saveMember, teamFailureText, type MemberSide, type SaveResult, type Team, type TeamFailure, type TeamInvite, type TeamMember, type TeamResult,
} from "@/services/clinicTeam";
import { emitToast } from "@/services/toastBridge";
import type { Design } from "@/theme/design";
import { tarihMetni } from "@/utils/dateFormat";

/** Tek istek ya da kişinin kaydı (o yarıda kalabilir). */
type Outcome = TeamResult | SaveResult;
type Busy = "save" | "remove" | "invite" | `cancel:${string}`;

export function MyTeamPanel() {
  const { t } = useTranslation();
  const { phone } = useDesign();
  const s = useDesignStyles(createStyles);
  const { refresh: refreshAccess } = useAccess();
  const [team, setTeam] = useState<Team | null>(null);
  const [failure, setFailure] = useState<TeamFailure | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<Busy | null>(null);
  const turn = useRef(0);

  const load = useCallback(async () => {
    const mine = ++turn.current;
    const r = await readTeam();
    if (mine !== turn.current) return; // daha yeni bir okuma var, eski liste onu ezmesin
    if (r.ok) setTeam(r.team);
    setFailure(r.ok ? null : r.code);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const offline = failure === "offline";
  useNetworkReachability(useCallback(() => { if (offline) void load(); }, [offline, load]));
  /** Değişikliği gönderir; olmadıysa nedeni döner. Liste her durumda yeniden okunur: yanıtı gelmeyen iş sunucuda yapılmış olabilir. */
  const run = async (what: Busy, work: () => Promise<Outcome>): Promise<string | null> => {
    setBusy(what);
    const r = await work();
    if (!r.ok && r.code === "offline") {
      setFailure("offline");
      void load(); // yanıt beklenmez: yarı açık ağda düğmeler 20 sn daha dönmesin
    } else await load();
    setBusy(null);
    if (r.ok) return null;
    if (r.code === "not_allowed") void refreshAccess(); // rolü değişmişse bölüm kendiliğinden kalkar
    const neden = teamFailureText(t, r.code);
    return "saved" in r && r.saved.length ? t("ayarlar.ekip.yarimKaldi", { neden, olanlar: sideNames(t, r.saved), kalanlar: sideNames(t, r.left) }) : neden;
  };
  const act = async (what: Busy, work: () => Promise<Outcome>, done: string): Promise<boolean> => {
    const reason = await run(what, work);
    emitToast(reason ?? done, reason ? "error" : "success");
    return reason === null;
  };

  const save = async (member: TeamMember, next: Parameters<typeof saveMember>[1]) => {
    if (await act("save", () => saveMember(member, next), t("ayarlar.ekip.kaydedildi", { ad: member.name }))) setOpen(null);
  };
  const remove = async (member: TeamMember) => {
    const sure = await platformConfirm(t("ayarlar.ekip.cikarBaslik", { ad: member.name }), t("ayarlar.ekip.cikarGovde"), t("ayarlar.ekip.cikar"), { tehlikeli: true });
    if (sure && await act("remove", () => removeMember(member.id), t("ayarlar.ekip.cikarildi", { ad: member.name }))) setOpen(null);
  };
  const invite = async (email: string, role: string): Promise<string | null> => {
    const reason = await run("invite", () => inviteMember(email, role));
    if (!reason) emitToast(t("ayarlar.ekip.cagrildi", { eposta: email }), "success");
    return reason;
  };

  const retry = <Button variant="secondary" size="sm" icon={<RefreshCw />} label={t("ortak.tekrarDene")} onPress={() => void load()} testID="ekip-tekrar" />;
  const trouble = !failure ? null : offline
    ? <Notice tone="warn" icon={<CloudOff />} title={t("ayarlar.ekip.cevrimdisi")} text={t("ayarlar.ekip.cevrimdisiGovde")} action={retry} testID="ekip-cevrimdisi" />
    : <Notice tone="warn" text={teamFailureText(t, failure)} action={retry} testID="ekip-hata" />;
  if (!team) return trouble ?? <Panel flush><ListSkeleton label={t("ayarlar.ekip.okunuyor")} testID="ekip-bekleniyor" /></Panel>;
  return (
    <>
      {trouble}
      <Panel flush title={phone ? undefined : t("ayarlar.bolum.ekip")} testID="ekip-liste">
        <List>
          {team.members.map((m) => (
            <View key={m.id}>
              <ListRow
                title={m.name} subtitle={`${m.email}\n${grantSummary(t, m)}`} icon={<UserRound />} testID={`ekip-uye-${m.id}`}
                accessibilityLabel={m.isMe ? undefined : t("ayarlar.ekip.duzenle", { ad: m.name })}
                expanded={m.isMe ? undefined : open === m.id} chevron={!m.isMe} onPress={m.isMe ? undefined : () => setOpen((o) => (o === m.id ? null : m.id))}
                meta={<View style={s.badges}>{m.isMe ? <Badge label={t("ayarlar.ekip.siz")} /> : null}<Badge label={roleName(t, m.role)} /></View>}
              />
              {open === m.id ? (
                <MemberEditor
                  team={team} member={m} disabled={offline} busy={busy === "save" || busy === "remove" ? busy : null}
                  onSave={(next) => void save(m, next)} onRemove={() => void remove(m)} onCancel={() => setOpen(null)}
                />
              ) : null}
            </View>
          ))}
        </List>
      </Panel>
      {team.invites.length ? (
        <Panel flush title={t("ayarlar.ekip.cagrilar")} testID="ekip-cagrilar">
          <List>
            {team.invites.map((i) => (
              <ListRow
                key={i.id} title={i.email} longTitle subtitle={inviteSummary(t, i)}
                trailing={(
                  <Button
                    variant="secondary" size="sm" label={t("ayarlar.ekip.geriAl")} accessibilityLabel={t("ayarlar.ekip.geriAlEtiketi", { eposta: i.email })} disabled={offline || busy !== null}
                    loading={busy === `cancel:${i.id}`} onPress={() => void act(`cancel:${i.id}`, () => cancelInvite(i.id), t("ayarlar.ekip.geriAlindi", { eposta: i.email }))} testID={`ekip-geri-al-${i.id}`}
                  />
                )}
              />
            ))}
          </List>
        </Panel>
      ) : null}
      <InviteForm team={team} disabled={offline || (busy !== null && busy !== "invite")} busy={busy === "invite"} onInvite={invite} />
    </>
  );
}

/** "modüller, rol" */
function sideNames(t: TFunction, sides: readonly MemberSide[]): string {
  const names: Record<MemberSide, string> = { modules: t("ayarlar.ekip.moduller"), parts: t("ayarlar.ekip.analizler"), role: t("ayarlar.ekip.rol") };
  return sides.map((side) => names[side].toLocaleLowerCase(i18n.language)).join(", ");
}

/** "Bütün modüller", "2 modül · analizler kısıtlı", "Modül yok". */
function grantSummary(t: TFunction, { modules, parts }: TeamMember): string {
  const first = modules === null ? t("ayarlar.ekip.tumModuller") : modules.length ? t("ayarlar.ekip.modulSayisi", { count: modules.length }) : t("ayarlar.ekip.modulYok");
  return parts === null ? first : `${first} · ${t("ayarlar.ekip.kisitliAnaliz")}`;
}

/** "Teknisyen · 14.01.2027 gününe kadar geçerli", altında çağıran. */
function inviteSummary(t: TFunction, { role, expires, invitedBy }: TeamInvite): string {
  const rol = roleName(t, role);
  const first = expires ? t("ayarlar.ekip.cagriSatiri", { rol, tarih: tarihMetni(expires) }) : rol;
  return invitedBy ? `${first}\n${t("ayarlar.ekip.cagiran", { ad: invitedBy })}` : first;
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    badges: { flexDirection: "row", flexWrap: "wrap", gap: d.space.xs },
  });
