// Author: mertaygn, cglrgrkn
/**
 * HAK BİLGİSİNİN TEK DEPOSU (2.4.5 · Y839): hangi modül, parça ve işlem bu hesapta kapalı. Menü, kart, sekme ve düğme buradan okur.
 *
 * ⚠️ KİLİT KAPALI DOĞAR ve kapalıyken bu dosya HİÇBİR ŞEY yapmaz: istek 0, başlık değişmez, `view` = `null` (her şey açık). Kilidin açık
 * olduğu canlı anlık görüntüden (`moduleLock`) ya da sunucunun kodlu reddinden öğrenilir; ayrıca sorulmaz.
 * ⚠️ BİLGİ GELMEDİYSE AÇIK: okunamadı, geç geldi, hesap değişti → `view` = `null`. Sınırı sunucu koyar; arayüz yanlış KAPATMAZ.
 * GEÇ GELEN VERİ: tüketiciler `view`den çizimde hesaplar → bilgi ekran açıldıktan sonra gelince menü, kart, sekme ve düğme yeniden çizilir.
 * Tanıtımda (`tanitimAcik`) örnek veri vardır, her şey açıktır ve istek gitmez.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useAuth } from "@/context/AuthContext";
import { useLiveData } from "@/context/LiveDataContext";
import { ModuleLocksContext } from "@/hooks/useModule";
import { usePageVisible } from "@/hooks/usePageVisible";
import { onRefusal, readAccess, type AccessInfo } from "@/services/accessInfo";
import { apiGet, apiPost, setFallbackBearer } from "@/services/apiClient";

/** Bilgi bu kadar süre taze sayılır; okunamadıysa bu kadar sonra yeniden denenir. */
export const ACCESS_TTL_MS = 60_000;
/** Uygulama hep öndeyken de (klinikteki bilgisayar) hak saatte bir internetten tazelenir. */
export const ACCESS_RENEW_MS = 3_600_000;
/** Canlı kamera saniyede bir ret alabilir: ret yüzünden yenileme en çok bu sıklıkta. */
export const ACCESS_REFUSAL_GAP_MS = 10_000;
/** Yenilemede sunucu veri tabanına sorar; yavaş internette genel 8 sn yetmez. */
const RENEW_TIMEOUT_MS = 20_000;

export interface AccessContextValue {
  /** Sunucuda kilit açık (Ayarlar'daki bölümler yalnız bu durumda var). */
  on: boolean;
  /** Bu hesabın hakları. `null` = kilit kapalı ya da bilgi elde değil → hiçbir şey kilitlenmez. */
  view: AccessInfo | null;
  /** Son okuma sonuç vermedi. */
  failed: boolean;
  loading: boolean;
  /** İnternetten yeniden okutur («Bilgiyi yenile»). */
  refresh: () => Promise<void>;
  /** Eldeki bilgi `ACCESS_TTL_MS`'ten eskiyse yeniden okur. */
  refreshIfStale: () => void;
}

const LOCK_OFF: AccessContextValue = { on: false, view: null, failed: false, loading: false, refresh: async () => undefined, refreshIfStale: () => undefined };
/** Sağlayıcı yoksa (testler, giriş öncesi) kilit kapalı sayılır. */
export const AccessContext = createContext<AccessContextValue>(LOCK_OFF);
export const useAccess = (): AccessContextValue => useContext(AccessContext);

interface Stored { owner: string; info: AccessInfo | null; failed: boolean }
const EMPTY: Stored = { owner: "", info: null, failed: false };

export function AccessProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const { snapshot, gercekSnapshot, tanitimAcik = false } = useLiveData();
  const owner = (session?.email ?? "").trim().toLowerCase();
  const token = session?.token ?? null;
  const announced = (gercekSnapshot ?? snapshot)?.moduleLock === "on";
  const [stored, setStored] = useState<Stored>(EMPTY);
  const [loading, setLoading] = useState(false);
  // Hesap değişti: önceki hesabın bilgisi aynı çizimde geçersizdir, silinmesi beklenmez.
  const info = stored.owner === owner ? stored.info : null;
  const failed = stored.owner === owner && stored.failed;
  const on = !!owner && !tanitimAcik && (info ? info.lock === "on" : announced);

  const current = useRef({ owner, token, tour: tanitimAcik });
  current.current = { owner, token, tour: tanitimAcik };
  const turn = useRef(0);
  const busy = useRef(false);
  const readAt = useRef(-Infinity);
  const renewedAt = useRef(-Infinity);
  /** Uçuştaki okumayı geçersiz kılar, süreleri sıfırlar. */
  const cancel = useCallback(() => {
    turn.current++;
    busy.current = false;
    readAt.current = renewedAt.current = -Infinity;
    setLoading(false);
  }, []);

  const load = useCallback(async (how: "read" | "renew") => {
    const { owner: asker, token: bearer, tour } = current.current;
    if (!asker || tour) return;
    const mine = ++turn.current;
    busy.current = true;
    setLoading(true);
    // Abonelik okuması bitmeden (ya da internetsiz girişte hiç) kimlik başlığı yoktur; sunucu «giriş yapılmamış» sanmasın.
    setFallbackBearer(bearer);
    if (how === "renew") renewedAt.current = Date.now();
    const body = how === "read"
      ? await apiGet<unknown>("/access/me", null, { silent: true })
      : await apiPost<unknown>("/access/refresh", {}, null, { silent: true, timeoutMs: RENEW_TIMEOUT_MS });
    if (mine !== turn.current) return; // daha yeni bir okuma ya da hesap değişimi var
    busy.current = false;
    const fresh = readAccess(body);
    if (fresh) readAt.current = Date.now();
    if (fresh && fresh.lock !== "on") setFallbackBearer(null);
    setStored((prev) => (fresh ? { owner: asker, info: fresh, failed: false } : { owner: asker, info: prev.owner === asker ? prev.info : null, failed: true }));
    setLoading(false);
  }, []);

  const wanted = announced && !!owner && !tanitimAcik;
  useEffect(() => {
    if (!wanted) return undefined;
    let left = false;
    // Önce bu bilgisayardaki kayıt (hemen), sonra internetteki güncel hâli.
    void load("read").then(() => (left ? undefined : load("renew")));
    return () => {
      left = true;
      cancel();
    };
  }, [wanted, owner, load, cancel]);

  // Kilit kapandı ya da çıkış yapıldı → bilgi tutulmaz.
  useEffect(() => {
    if (announced && owner) return;
    cancel();
    setStored(EMPTY);
  }, [announced, owner, cancel]);

  useEffect(() => {
    if (!on) return undefined;
    setFallbackBearer(token);
    return () => setFallbackBearer(null);
  }, [on, token]);

  const refresh = useCallback(() => load("renew"), [load]);
  const refreshIfStale = useCallback(() => {
    if (!busy.current && Date.now() - readAt.current >= ACCESS_TTL_MS) void load("read");
  }, [load]);

  const visible = usePageVisible();
  useEffect(() => {
    if (on && visible) refreshIfStale();
  }, [on, visible, refreshIfStale]);

  useEffect(() => {
    if (!on) return undefined;
    const timer = setInterval(() => void load("renew"), ACCESS_RENEW_MS);
    return () => clearInterval(timer);
  }, [on, load]);

  useEffect(() => {
    if (!on || !stored.failed) return undefined;
    const timer = setTimeout(() => void load("read"), ACCESS_TTL_MS);
    return () => clearTimeout(timer);
  }, [on, stored, load]);

  useEffect(() => onRefusal(() => {
    if (Date.now() - renewedAt.current >= ACCESS_REFUSAL_GAP_MS) void load("renew");
  }), [load]);

  const view = on ? info : null;
  const value = useMemo(() => ({ on, view, failed, loading, refresh, refreshIfStale }), [on, view, failed, loading, refresh, refreshIfStale]);
  return (
    <AccessContext.Provider value={value}>
      <ModuleLocksContext.Provider value={view?.locks ?? null}>{children}</ModuleLocksContext.Provider>
    </AccessContext.Provider>
  );
}
