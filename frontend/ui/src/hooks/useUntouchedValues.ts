// Author: mertaygn, cglrgrkn
/**
 * Göz T3-1 · HASTA GÜVENLİĞİ: seans bu ekrandaki formla başlamadıysa (başka cihaz, Hazır ayar, AI Pro) kutularda eski form durur. «Uygula» bütün
 * alanları gönderdiği için kullanıcının dokunmadığı değer de sessizce değişiyordu (çalışan 50 Hz, kutuda 100 Hz). Bobinler çalışmaya başladığında
 * kutularda duran ve o günden beri yazılmayan bir değer çalışandan farklıysa göndermeden önce sorulur: «Bobin 1, 2: 50 Hz → 100 Hz».
 * Kullanıcının yazdığı değer sorulmaz, sınır konmaz. Soru açıkken bobin durursa hiçbir şey gönderilmez (duran bobin yeniden çalışmasın).
 */
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { BobinPanelDegerleri } from "@/components/domain/CoilParameterPanel";
import { ondalikMetni } from "@/i18n/lang";
import { platformAlert, platformConfirm } from "@/services/apiClient";
import type { CoilStatus } from "@/types/domain";
import { measureText } from "@/utils/measureText";

export interface FormValues { bulk: BobinPanelDegerleri; cards: Record<number, BobinPanelDegerleri> }
export interface SentValues { coilId: number; frequency: number; duty: number; phase: number; durationMinutes: number }
type RunningCoil = Pick<CoilStatus, "id" | "running" | "frequencyHz" | "dutyCycle" | "phase">;
type Field = "freq" | "duty" | "phase";
interface Change { field: Field; coils: number[]; from: number; to: number }

const RUNNING: Record<Field, (c: RunningCoil) => number | undefined> = {
  freq: (c) => c.frequencyHz || undefined, // 0: kart bildirmedi
  duty: (c) => c.dutyCycle || undefined,
  phase: (c) => c.phase,
};
const SENT: Record<Field, (b: SentValues) => number> = { freq: (b) => b.frequency, duty: (b) => b.duty, phase: (b) => b.phase };

/** Boş bobin kutusu üst satırın değeriyle sürülür (KT1). */
const written = (form: FormValues, coil: number, field: keyof BobinPanelDegerleri) => form.cards[coil]?.[field].trim() || form.bulk[field].trim();

/** Yazılmadığı hâlde değişecek değerler; aynı değişiklik tek satırda toplanır. `before`: bobinler çalışmaya başladığında kutularda duran. */
export function untouchedChanges(before: FormValues, now: FormValues, sent: SentValues[], coils: readonly RunningCoil[]): Change[] {
  const changes = new Map<string, Change>();
  for (const field of Object.keys(RUNNING) as Field[]) {
    for (const b of sent) {
      const coil = coils.find((c) => c.id === b.coilId);
      const from = coil && RUNNING[field](coil);
      const to = SENT[field](b);
      if (from === undefined || Math.abs(from - to) < 0.5 * 10 ** -(field === "freq" ? 1 : 0)) continue;
      if (written(before, b.coilId, field) !== written(now, b.coilId, field)) continue;
      const key = `${field}|${from}|${to}`;
      changes.set(key, { field, from, to, coils: [...(changes.get(key)?.coils ?? []), b.coilId] });
    }
  }
  return [...changes.values()];
}

/** `form`: şu an kutularda yazan. `coils`: canlı bobinler, süzülmeden. */
export function useUntouchedValues(form: () => FormValues, coils: readonly RunningCoil[], running: boolean) {
  const { t } = useTranslation();
  const before = useRef<FormValues | null>(null);
  const ownDuration = useRef(false);
  const live = useRef(coils);
  live.current = coils;
  const read = useRef(form);
  read.current = form;
  useEffect(() => {
    if (running) before.current = read.current();
    else ownDuration.current = false;
  }, [running]);

  const text: Record<Field, (n: number) => string> = {
    freq: (n) => t("kontrol.sablon.deger.frekansDegeri", { hz: measureText(n) }),
    duty: (n) => `${t("kontrol.panel.dcYuzde")} ${t("ai.ortak.yuzde", { deger: ondalikMetni(n, 0) })}`,
    phase: (n) => `${t("kontrol.sinir.faz")} ${ondalikMetni(n, 0)}°`,
  };
  /** Gönderilebilir mi. `remainingMin`: seansın kalan süresi; seans yoksa verilmez. */
  const confirm = async (sent: SentValues[], remainingMin?: number): Promise<boolean> => {
    const now = read.current();
    const old = before.current ?? now;
    const lines = untouchedChanges(old, now, sent, live.current).map((c) =>
      t("kontrol.ekran.dokunulmayanSatir", { bobinler: c.coils.join(", "), once: text[c.field](c.from), sonra: text[c.field](c.to) }));
    const minutes = Math.max(...sent.map((b) => b.durationMinutes));
    const sameDuration = sent.every((b) => written(old, b.coilId, "duration") === written(now, b.coilId, "duration"));
    if (remainingMin !== undefined && !ownDuration.current && sameDuration && Math.abs(minutes - remainingMin) >= 1) {
      lines.push(t("kontrol.ekran.dokunulmayanSure", { once: remainingMin, sonra: minutes }));
    }
    if (!lines.length) return true;
    const ok = await platformConfirm(t("kontrol.ekran.dokunulmayanBaslik"), [...lines, "", t("kontrol.ekran.dokunulmayanGovde")].join("\n"),
      t("kontrol.ekran.dokunulmayanOnay"), { seansaBagli: true });
    if (!ok) return false;
    if (sent.every((b) => live.current.some((c) => c.id === b.coilId && c.running))) return true;
    platformAlert(t("kontrol.ekran.parametreleriUygula"), t("kontrol.ekran.degisiklikUygulanmadi"));
    return false;
  };
  /** Kutulardaki değerler artık çalışan değerlerdir: bu formla başlatıldı ya da uygulandı. */
  const applied = () => {
    before.current = read.current();
    ownDuration.current = true;
  };
  return { confirm, applied };
}
