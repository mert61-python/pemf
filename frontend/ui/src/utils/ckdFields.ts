// Author: mertaygn, cglrgrkn
import i18n from "i18next";

import { ondalikMetni } from "@/i18n/lang";

/**
 * Böbrek hastalığı formunun alanları (UCI-CKD, 24 özellik): 14 sayısal + 10 seçmeli. Seçmeli değerler modelin beklediği yazılarla aynıdır
 * (yes / no, normal / abnormal, present / notpresent, good / poor). Tablo değerleri katalog ANAHTARIDIR (KURALLAR §4.5; kapalı küme, K-3 izni).
 * Tek kaynak: form (`AiHubScreen`) ve kaydın ayrıntısı (`aiDetail.detailRows`).
 */
export const CKD_NUMERIC: { k: string; label: string }[] = [
  { k: "age", label: "hasta.form.yasEtiketi" }, { k: "bp", label: "ai.ckd.alan.bp" },
  { k: "sg", label: "ai.ckd.alan.sg" }, { k: "al", label: "ai.ckd.alan.al" },
  { k: "su", label: "ai.ckd.alan.su" }, { k: "bgr", label: "ai.ckd.alan.bgr" },
  { k: "bu", label: "ai.ckd.alan.bu" }, { k: "sc", label: "ai.ckd.alan.sc" },
  { k: "sod", label: "ai.ckd.alan.sod" }, { k: "pot", label: "ai.ckd.alan.pot" },
  { k: "hemo", label: "ai.ckd.alan.hemo" }, { k: "pcv", label: "ai.ckd.alan.pcv" },
  { k: "wc", label: "ai.ckd.alan.wc" }, { k: "rc", label: "ai.ckd.alan.rc" },
];

export const CKD_CATEGORICAL: { k: string; label: string; opts: [string, string][] }[] = [
  { k: "rbc", label: "ai.ckd.alan.rbc", opts: [["normal", "ai.ckd.secenek.normal"], ["abnormal", "ai.ckd.secenek.anormal"]] },
  { k: "pc", label: "ai.ckd.alan.pc", opts: [["normal", "ai.ckd.secenek.normal"], ["abnormal", "ai.ckd.secenek.anormal"]] },
  { k: "pcc", label: "ai.ckd.alan.pcc", opts: [["notpresent", "ai.ckd.secenek.yok"], ["present", "ai.ckd.secenek.var"]] },
  { k: "ba", label: "ai.ckd.alan.ba", opts: [["notpresent", "ai.ckd.secenek.yok"], ["present", "ai.ckd.secenek.var"]] },
  { k: "htn", label: "ai.ckd.alan.htn", opts: [["no", "ai.ckd.secenek.hayir"], ["yes", "ai.ckd.secenek.evet"]] },
  { k: "dm", label: "ai.ckd.alan.dm", opts: [["no", "ai.ckd.secenek.hayir"], ["yes", "ai.ckd.secenek.evet"]] },
  { k: "cad", label: "ai.ckd.alan.cad", opts: [["no", "ai.ckd.secenek.hayir"], ["yes", "ai.ckd.secenek.evet"]] },
  { k: "appet", label: "ai.ckd.alan.appet", opts: [["good", "ai.ckd.secenek.iyi"], ["poor", "ai.ckd.secenek.kotu"]] },
  { k: "pe", label: "ai.ckd.alan.pe", opts: [["no", "ai.ckd.secenek.hayir"], ["yes", "ai.ckd.secenek.evet"]] },
  { k: "ane", label: "ai.ckd.alan.ane", opts: [["no", "ai.ckd.secenek.hayir"], ["yes", "ai.ckd.secenek.evet"]] },
];

/** Alan kodu → görünen etiket (formun etiketi; bilinmeyen kod aynen). */
export const ckdEtiket = (k: string): string => {
  const e = [...CKD_NUMERIC, ...CKD_CATEGORICAL].find((x) => x.k === k);
  return e ? i18n.t(e.label as never) : k;
};

/** BG57: kayıttaki `entered_values` → "Kreatinin (mg/dL): 1,06 · Hipertansiyon: Evet" (formun sırasıyla; bilinmeyen kod girmez; değer yoksa ""). */
export function ckdDegerleri(girilen: unknown): string {
  if (!girilen || typeof girilen !== "object") return "";
  const g = girilen as Record<string, unknown>;
  const deger = (k: string, opts: [string, string][]): string => {
    const v = g[k];
    if (typeof v === "number") return ondalikMetni(v, Math.min(4, (String(v).split(".")[1] ?? "").length));
    const secenek = opts.find(([kod]) => kod === v);
    return secenek ? i18n.t(secenek[1] as never) : String(v);
  };
  return [...CKD_NUMERIC.map((a) => ({ ...a, opts: [] as [string, string][] })), ...CKD_CATEGORICAL]
    .filter(({ k }) => g[k] != null)
    .map(({ k, opts }) => `${ckdEtiket(k)}: ${deger(k, opts)}`)
    .join(" · ");
}
