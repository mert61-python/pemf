// Author: mertaygn, cglrgrkn
/**
 * Son analizler — modül ekranının yan sütunu ("Boncuk · son analiz"), Kedim'in "kaldığın yerden" paneli ve araştırmanın "Son analizler" listesi.
 *
 * KAPSAM ŞART (denetim 2026-09-12): `/api/ai/log` operatör süzgeci DESTEKLEMEZ, tüm kliniğin analizlerini döndürür. Seçili hayvanda kapsam
 * seçicininkiyle aynıdır (klinik açık model: seçebildiğin hastanın analizini de görürsün; ev sahibi HER ZAMAN yalnız kendininkini); hasta
 * verilmeyen liste herkeste "benim"dir. TEK KAYNAK: `patientScope` (`kapsamda`).
 * Okunamazsa sessizce boş kalır: yan bilgi yüzünden analiz ekranı etkilenmez.
 */
import { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { useOperatorOptional } from "@/context/OperatorContext";
import { useUserMode } from "@/context/UserModeContext";
import { apiGet } from "@/services/apiClient";
import { effectiveScope } from "@/utils/patientScope";
import { hastaAnahtarlari, kapsamda, kayitHastaAnahtari, type AnalizKaydi } from "@/utils/sonAnaliz";

const PAGE = 20;

export interface RecentAnalysesQuery {
  /** Verilmezse son analizler bütün örneklerden gelir. */
  patient?: { id?: string; name?: string } | null;
  /** false: ekranda sonuç var, liste okunmaz (son okunan kalır). */
  enabled?: boolean;
  /** Değişince yeniden okunur (yeni sonuç, silinen kayıt). */
  refresh?: unknown;
}

/** En yeniden eskiye. */
export function useRecentAnalyses({ patient, enabled = true, refresh }: RecentAnalysesQuery): AnalizKaydi[] {
  const { session } = useAuth();
  const { isExpert, isResearcher } = useUserMode();
  const op = useOperatorOptional();
  const myEmail = (op ? op.operatorEmail : session?.email || "").toLowerCase();
  const registered = (op?.operators?.length ?? 0) > 0;
  const id = patient?.id ?? "";
  const name = patient?.name ?? "";
  const [records, setRecords] = useState<{ owner: string; list: AnalizKaydi[] }>({ owner: "", list: [] });
  const owner = `${id}|${name}|${myEmail}`;

  useEffect(() => {
    if (!enabled) return undefined;
    let stale = false;
    void (async () => {
      // Kimlik varsa KİMLİKLE de istenir: aynı adlı ikinci hayvanın kayıtları karışmasın.
      const filter = name ? `&patient_name=${encodeURIComponent(name)}${id ? `&patient_id=${encodeURIComponent(id)}` : ""}` : "";
      const answer = await apiGet<{ data?: AnalizKaydi[] } | null>(`/ai/log?limit=${PAGE}${filter}`, null, { silent: true });
      if (stale) return;
      const scope = effectiveScope(name ? "all" : "mine", { isExpert, isResearcher, operatorKayitli: registered });
      const keys = hastaAnahtarlari({ id, name });
      setRecords({
        owner,
        list: (Array.isArray(answer?.data) ? answer.data : []).filter((k) => kapsamda(k, scope, myEmail) && (!name || keys.includes(kayitHastaAnahtari(k)))),
      });
    })();
    return () => { stale = true; };
  }, [id, name, owner, myEmail, registered, isExpert, isResearcher, enabled, refresh]);

  return records.owner === owner ? records.list : [];
}

/** Her modülün en yeni kaydı, en çok `limit` satır. */
export function latestPerModule(records: AnalizKaydi[], limit: number): AnalizKaydi[] {
  const seen = new Set<string>();
  return records.filter((k) => {
    const key = String(k.module_id || k.module_label || "");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, limit);
}
