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

/**
 * Seans sürerken saklanan: `before` bobinler çalışmaya başladığında kutularda duran, `own` bu formla başlatıldı ya da uygulandı, `session` hangi seans
 * (numarası gelmediyse `null`), `previous` başlatıldığı anda görünen, biten seansın numarası.
 */
export interface RunMemory { before: FormValues; own: boolean; session: number | null; previous: number | null }

/** Boş bobin kutusu üst satırın değeriyle sürülür (KT1). `bulkOnly`: «Toplu Başlat» seansında bobin kutuları okunmaz. */
const written = (form: FormValues, coil: number, field: keyof BobinPanelDegerleri, bulkOnly: boolean) =>
  (bulkOnly ? "" : form.cards[coil]?.[field].trim()) || form.bulk[field].trim();

/** Yazılmadığı hâlde değişecek değerler; aynı değişiklik tek satırda toplanır. `before`: bobinler çalışmaya başladığında kutularda duran. */
export function untouchedChanges(before: FormValues, now: FormValues, sent: SentValues[], coils: readonly RunningCoil[], bulkOnly = false): Change[] {
  const changes = new Map<string, Change>();
  for (const field of Object.keys(RUNNING) as Field[]) {
    for (const b of sent) {
      const coil = coils.find((c) => c.id === b.coilId);
      const from = coil && RUNNING[field](coil);
      const to = SENT[field](b);
      if (from === undefined || Math.abs(from - to) < 0.5 * 10 ** -(field === "freq" ? 1 : 0)) continue;
      if (written(before, b.coilId, field, bulkOnly) !== written(now, b.coilId, field, bulkOnly)) continue;
      const key = `${field}|${from}|${to}`;
      changes.set(key, { field, from, to, coils: [...(changes.get(key)?.coils ?? []), b.coilId] });
    }
  }
  return [...changes.values()];
}

type Store = { current: { calisan?: RunMemory } };
const remember = (store: Store, run: RunMemory) => { store.current.calisan = run; };

/** Ekranda görünen numara saklanan kayda yazılır; kayıt başka seansınsa şu anki kutularla yeniden başlar. */
function matchSession(store: Store, session: number, now: FormValues): void {
  const run = store.current.calisan;
  if (!run) return;
  // Seansın numarası başlatmadan sonra gelir; bitenin numarası o ana dek ekranda kalır.
  if (run.session === null && session !== run.previous) run.session = session;
  // Ekrandan uzaktayken başka seans başlamış: saklanan kutular ona ait değil.
  else if (run.session !== null && session !== run.session) remember(store, { before: now, own: false, session, previous: null });
}

/** `form`: şu an kutularda yazan. `coils`: canlı bobinler, süzülmeden. `memory`: ekran sökülüp dönünce de dursun diye Kontrol'ün belleği. */
export function useUntouchedValues(form: () => FormValues, coils: readonly RunningCoil[], running: boolean, session: number | null = null, memory?: Store) {
  const { t } = useTranslation();
  const local = useRef<Store["current"]>({});
  const store = memory ?? local;
  const live = useRef(coils);
  live.current = coils;
  const read = useRef(form);
  read.current = form;
  const shown = useRef(session);
  shown.current = session;
  useEffect(() => {
    if (!running) store.current.calisan = undefined;
    else store.current.calisan ??= { before: read.current(), own: false, session: null, previous: null };
  }, [running, store]);
  // Yukarıdakiyle birleşmez: numara bobinler çalışmaya başlamadan gelir, birleşseydi kendi seansının kaydı o anda silinirdi.
  useEffect(() => { if (session !== null) matchSession(store, session, read.current()); }, [running, session, store]);

  const text: Record<Field, (n: number) => string> = {
    freq: (n) => t("kontrol.sablon.deger.frekansDegeri", { hz: measureText(n) }),
    duty: (n) => `${t("kontrol.panel.dcYuzde")} ${t("ai.ortak.yuzde", { deger: ondalikMetni(n, 0) })}`,
    phase: (n) => `${t("kontrol.sinir.faz")} ${ondalikMetni(n, 0)}°`,
  };
  /**
   * Gönderilebilir mi. `remainingMin`: seansın kalan süresi; seans yoksa verilmez. Yazılmış 0 Hz o bobini DURDURUR (A-05): hiç sorulmaz, başka bobin
   * için soru açılacaksa `stopNow` ile ondan önce gider ve sonucu söylenir: teyitsizse hemen, teyitliyse değişiklikten vazgeçilince.
   */
  const confirm = async (all: SentValues[], { remainingMin, bulkOnly = false, stopNow }: { remainingMin?: number; bulkOnly?: boolean; stopNow?: (coils: number[]) => Promise<boolean> } = {}): Promise<boolean> => {
    const now = read.current();
    const run = store.current.calisan;
    const old = run?.before ?? now;
    const same = (b: SentValues, field: keyof BobinPanelDegerleri) => written(old, b.coilId, field, bulkOnly) === written(now, b.coilId, field, bulkOnly);
    const stops = all.filter((b) => b.frequency === 0 && !same(b, "freq"));
    const sent = all.filter((b) => !stops.includes(b));
    if (!sent.length) return true;
    const lines = untouchedChanges(old, now, sent, live.current, bulkOnly).map((c) =>
      t("kontrol.ekran.dokunulmayanSatir", { bobinler: c.coils.join(", "), once: text[c.field](c.from), sonra: text[c.field](c.to) }));
    const minutes = Math.max(...sent.map((b) => b.durationMinutes));
    const ownSession = !!run?.own && (run.session === null || run.session === session);
    if (remainingMin !== undefined && !ownSession && sent.every((b) => same(b, "duration")) && Math.abs(minutes - remainingMin) >= 1) {
      lines.push(t("kontrol.ekran.dokunulmayanSure", { once: remainingMin, sonra: minutes }));
    }
    if (!lines.length) return true;
    const ids = stops.map((b) => b.coilId);
    const stopped = ids.length && stopNow ? stopNow(ids) : undefined;
    void stopped?.then((done) => {
      if (!done) platformAlert(t("kontrol.ekran.durdurmaOnaylanamadi"), t("kontrol.ekran.durdurmaOnaylanamadiGovde"), { guvenlik: true });
    });
    const ok = await platformConfirm(t("kontrol.ekran.dokunulmayanBaslik"), [...lines, "", t("kontrol.ekran.dokunulmayanGovde")].join("\n"),
      t("kontrol.ekran.dokunulmayanOnay"), { seansaBagli: true });
    const unchanged = sent.every((b) => live.current.some((c) => c.id === b.coilId && c.running));
    if (ok && unchanged) return true;
    if (ok) platformAlert(t("kontrol.ekran.parametreleriUygula"), t("kontrol.ekran.degisiklikUygulanmadi"));
    if (await stopped) platformAlert(t("kontrol.ekran.bobinlerDurduruldu"), t("kontrol.ekran.bobinDurdurulduGovde", { bobinler: ids.join(", ") }));
    return false;
  };
  /** Kutulardaki değerler artık çalışan değerlerdir. `started`: yeni seans başlatıldı (numarası daha gelmedi), değilse süren seansa uygulandı. */
  const applied = (started = false) => {
    const arrived = shown.current === session ? null : shown.current; // yeni numara, düğmeye basılan çizimden sonra gelmiş olabilir
    remember(store, { before: read.current(), own: true, session: started ? arrived : session, previous: started ? session : null });
  };
  return { confirm, applied };
}
