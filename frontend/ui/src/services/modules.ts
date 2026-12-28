// Author: mertaygn, cglrgrkn
/**
 * GA (istem 53) B3 — geliştirici modülleri istemcisi (`/api/moduller`, sunucu `api/module_router.py`).
 * ======================================================================================================
 * Modüller varsayılan GİZLİ (Y299); bir anda TEK etkin modül; sınırlar SUNUCUDA zorlanır. Sunucu hatayı `{"detail": {"kod", "alan"}}`
 * gövdesiyle döner → `modulHataMetni` iki dilde eylem söyler. ACİL DURDUR modüllere SUNUCUDA yayılır (bu istemciden bağımsız).
 */
import { useEffect, useState } from "react";
import type { TFunction } from "i18next";
import { apiGet, apiPost } from "@/services/apiClient";

export interface ModulOzeti {
  kimlik: string;
  ad?: { tr: string; en: string };
  surum?: string;
  baglanti?: string;
  sinirlar?: Record<string, [number, number]>;
  bekci_ms?: number;
  hata?: string;
  alan?: string;
}

export interface ModulListesi {
  gorunur: boolean;
  moduller: ModulOzeti[];
  etkin: string | null;
  canli: boolean;
  hata: string | null;
}

export interface ModulHata {
  kod: string;
  alan: string;
}

export type ModulSonuc<T> = { tamam: true; veri: T } | { tamam: false; hata: ModulHata };

async function cagir<T>(yol: string, govde: unknown | undefined, oku: boolean): Promise<ModulSonuc<T>> {
  let hata: ModulHata | null = null;
  const opts = {
    silent: true,
    onHttpError: (_d: number, _m?: string, ham?: unknown) => {
      const det = (ham as { detail?: { kod?: unknown; alan?: unknown } } | undefined)?.detail;
      hata = {
        kod: typeof det?.kod === "string" ? det.kod : "baglanti",
        alan: typeof det?.alan === "string" ? det.alan : "",
      };
    },
  };
  const veri = oku ? await apiGet<T | null>(yol, null, opts) : await apiPost<T | null>(yol, govde, null, opts);
  if (hata) return { tamam: false, hata };
  if (veri === null) return { tamam: false, hata: { kod: "baglanti", alan: "" } };
  return { tamam: true, veri };
}

/*
 * GI3 GI2-B.2: MODÜL SÜRÜŞÜ bu istemcide izlenir → kayan ACİL DURDUR (`GlobalEmergencyStop`) modül sürerken HER ekranda görünür.
 * Canlı anlık görüntüde modül sürüşü YOK (bobin `running` yalnız STM); panel Kontrol'den çıkınca sökülür ama modül sürmeye devam eder.
 * Kaynak: başlat (sürüyor) · durdur / bırak / seç / gizle (sürmüyor) yanıtları + `/moduller/durum` (`surucu.bobin` ya da etkin / canlı
 * modül yok). Yalnız GÖRÜNÜRLÜK — ACİL DURDUR yolu bu bayrağa bağlı DEĞİL (sunucu modüllere her koşulda yayar).
 */
let _modulSuruyor = false;
const _surusIzleyicileri = new Set<() => void>();
function surusYaz(suruyor: boolean): void {
  if (_modulSuruyor === suruyor) return;
  _modulSuruyor = suruyor;
  _surusIzleyicileri.forEach((f) => f());
}

type ModulDurumu = { etkin: string | null; canli: boolean; hata: string | null; surucu?: Record<string, unknown> };

export const modulApi = {
  listele: () => cagir<ModulListesi>("/moduller", undefined, true),
  gorunurlukYaz: async (gorunur: boolean) => {
    const r = await cagir<{ gorunur: boolean }>("/moduller/gorunurluk", { gorunur }, false);
    if (r.tamam && !r.veri.gorunur) surusYaz(false); // gizlenince sunucu etkin modülü BIRAKIR
    return r;
  },
  sec: async (kimlik: string) => {
    const r = await cagir<Record<string, unknown>>(`/moduller/${encodeURIComponent(kimlik)}/sec`, {}, false);
    if (r.tamam) surusYaz(false); // önceki modül bırakıldı; yeni sürücü bağlı ama başlatılmadı
    return r;
  },
  birak: async () => {
    const r = await cagir<Record<string, unknown>>("/moduller/birak", {}, false);
    if (r.tamam) surusYaz(false);
    return r;
  },
  uygula: (ayar: Record<string, number>) => cagir<{ uygulandi: Record<string, number> }>("/moduller/uygula", { ayar }, false),
  baslat: async () => {
    const r = await cagir<Record<string, unknown>>("/moduller/baslat", {}, false);
    if (r.tamam) surusYaz(true);
    return r;
  },
  durdur: async () => {
    const r = await cagir<Record<string, unknown>>("/moduller/durdur", {}, false);
    if (r.tamam) surusYaz(false);
    return r;
  },
  durum: async () => {
    const r = await cagir<ModulDurumu>("/moduller/durum", undefined, true);
    if (r.tamam) {
      const bobin = r.veri.surucu?.bobin;
      if (!r.veri.etkin || !r.veri.canli) surusYaz(false); // etkin modül yok / sürücü süreci öldü (kart bekçisi keser)
      else if (typeof bobin === "boolean") surusYaz(bobin);
    } else if (r.hata.kod === "etkinModulYok") surusYaz(false);
    return r;
  },
};

/** Kayan ACİL DURDUR için yoklama aralığı (yalnız modül sürerken). */
export const MODUL_SURUS_YOKLAMA_MS = 2000;

/** Aynı bilgi, bileşen dışından (`exitStop`). */
export const modulSuruyorMu = (): boolean => _modulSuruyor;

/** Bu istemcinin başlattığı modül sürüyor mu? Sürerken `/moduller/durum`u yoklar (panel sökülmüş olsa da sürüş bitince kalkar). */
export function useModulSuruyor(): boolean {
  const [suruyor, setSuruyor] = useState(_modulSuruyor);
  useEffect(() => {
    const guncelle = () => setSuruyor(_modulSuruyor);
    _surusIzleyicileri.add(guncelle);
    guncelle();
    return () => {
      _surusIzleyicileri.delete(guncelle);
    };
  }, []);
  useEffect(() => {
    if (!suruyor) return;
    const id = setInterval(() => void modulApi.durum(), MODUL_SURUS_YOKLAMA_MS);
    return () => clearInterval(id);
  }, [suruyor]);
  return suruyor;
}

/** Modülün görünen adı (kişinin adı) etkin dilde; ad yoksa kimlik. */
export function modulAdi(m: ModulOzeti, dil: string): string {
  return (dil === "en" ? m.ad?.en : m.ad?.tr) || m.kimlik;
}

/** Sunucu hata kodu → eylem söyleyen metin (TR + EN). */
export function modulHataMetni(t: TFunction, h: ModulHata): string {
  switch (h.kod) {
    case "gizli":
      return t("kontrol.modul.hata.gizli");
    case "modulYok":
      return t("kontrol.modul.hata.modulYok");
    case "etkinModulYok":
      return t("kontrol.modul.hata.etkinModulYok");
    case "baglanamadi":
      return t("kontrol.modul.hata.baglanamadi", { neden: h.alan });
    case "acilDurdurMandali":
      return t("kontrol.modul.hata.acilDurdurMandali");
    case "baslatmaIptal":
      return t("kontrol.modul.hata.baslatmaIptal");
    case "surucuOldu":
      return t("kontrol.modul.hata.surucuOldu");
    case "surucuYanitsiz":
      return t("kontrol.modul.hata.surucuYanitsiz");
    case "surucuHatasi":
      return t("kontrol.modul.hata.surucuHatasi", { neden: h.alan });
    case "ayarSinirDisi":
      return t("kontrol.modul.hata.ayarSinirDisi", { alan: h.alan });
    case "ayarBilinmeyen":
    case "ayarSayiDegil":
    case "ayarGecersiz":
      return t("kontrol.modul.hata.ayarGecersiz", { alan: h.alan });
    default:
      return t("kontrol.modul.hata.baglanti");
  }
}
