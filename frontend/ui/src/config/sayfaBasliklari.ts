// Author: mertaygn, cglrgrkn
/** Sayfa başlıkları (kabuk üst çubuğu) — `PemfApp` buradan okur (SG.G1 / G2: profile göre metin; test edilebilir tek kaynak). */
import i18n from "i18next";
import type { RouteKey } from "@/types/domain";

type SayfaMeta = { title: string; subtitle: string };

/** Başlıklar ÇAĞRI anında çevrilir (modül düzeyinde `i18n.t` içe aktarmada dili dondururdu); `PemfApp` `useTranslation` ile dile abone. */
function routeMeta(): Record<RouteKey, SayfaMeta> {
  return {
    dashboard: { title: i18n.t("kabuk.sayfa.hosGeldiniz"), subtitle: i18n.t("kabuk.sayfa.anaEkranAlt") },
    control: { title: i18n.t("kabuk.sayfa.kontrol"), subtitle: i18n.t("kabuk.sayfa.kontrolAlt") },
    sensors: { title: i18n.t("kabuk.sayfa.sensorler"), subtitle: i18n.t("kabuk.sayfa.sensorlerAlt") },
    // B4 (G5b-1a): seans + yapay zekâ geçmişi tek sayfa, sekmeli.
    gecmis: { title: i18n.t("kabuk.menu.gecmis"), subtitle: i18n.t("kabuk.sayfa.gecmisAlt") },
    patients: { title: i18n.t("kabuk.sayfa.hastalar"), subtitle: i18n.t("kabuk.sayfa.hastalarAlt") },
    kpi: { title: i18n.t("kabuk.sayfa.raporlar"), subtitle: i18n.t("kabuk.sayfa.raporlarAlt") },
    simulator: { title: i18n.t("kabuk.sayfa.simulasyon"), subtitle: i18n.t("kabuk.sayfa.simulasyonAlt") },
    ai: { title: i18n.t("kabuk.menu.akilliTeshis"), subtitle: i18n.t("kabuk.sayfa.teshisAlt") },
    settings: { title: i18n.t("kabuk.menu.ayarlar"), subtitle: i18n.t("kabuk.sayfa.ayarlarAlt") },
  };
}

/**
 * SG.G1 / G2 (sahip gözlemi 2026-10-13: "metinler de bu profillere göre uyarlanmalı … klinikle araştırma modunun alakası yok"):
 * araştırma profilinde "klinik / dostumuz / ağrı" dili YOK (karar #12 — `utils/profilSozlugu`). Yalnız FARKLI olanlar; geri kalan AYNEN.
 */
function arastirmaRouteMeta(): Partial<Record<RouteKey, SayfaMeta>> {
  return {
    dashboard: { title: i18n.t("kabuk.sayfa.hosGeldiniz"), subtitle: i18n.t("kabuk.sayfa.anaEkranAltArastirma") },
    // DA-31 (E-G8.7 PUI-3): menü "Deney" derken başlık "Seans Kontrol Merkezi · Akıllı Reçeteler" (klinik dili) idi.
    control: { title: i18n.t("kabuk.menu.kisaDeney"), subtitle: i18n.t("kabuk.sayfa.kontrolAltArastirma") },
    patients: { title: i18n.t("kabuk.sayfa.ornekler"), subtitle: i18n.t("kabuk.sayfa.orneklerAlt") },
    kpi: { title: i18n.t("kabuk.sayfa.raporlar"), subtitle: i18n.t("kabuk.sayfa.raporlarAltArastirma") },
    simulator: { title: i18n.t("kabuk.sayfa.simulasyon"), subtitle: i18n.t("kabuk.sayfa.simulasyonAltArastirma") },
    ai: { title: i18n.t("kabuk.menu.akilliTeshis"), subtitle: i18n.t("kabuk.sayfa.teshisAltArastirma") },
    gecmis: { title: i18n.t("kabuk.menu.gecmis"), subtitle: i18n.t("kabuk.sayfa.gecmisAltArastirma") },
  };
}

/**
 * B4 (G5b-1a): ev sahibinin Geçmiş'i YALNIZ yapay zekâ geçmişidir (seans sekmesi yok — `config/access` `GECMIS_SEKMELERI`) → başlık eskisi
 * gibi "Sonuç geçmişi"; "Seanslar · …" alt başlığı ev sahibine seans VAR demezdi.
 */
function evSahibiRouteMeta(): Partial<Record<RouteKey, SayfaMeta>> {
  return {
    // BG42: "otonom ağrı analizi ve seans" / "tüm modellerin analiz sonuçları" ev sahibine uzman dili (cihaz da sürmez).
    ai: { title: i18n.t("kabuk.menu.akilliTeshis"), subtitle: i18n.t("kabuk.sayfa.teshisAltEvSahibi") },
    gecmis: { title: i18n.t("kabuk.sayfa.aiGecmisi"), subtitle: i18n.t("kabuk.sayfa.aiGecmisiAlt") },
    // INC-A-30 (UX-110 / UX-058 A kolu): hayvan sayfası menüyle AYNI ad ("Hayvanlarım") — "Hasta Kayıtları" / "Dostlarımız" klinik dili değil.
    patients: { title: i18n.t("kabuk.menu.hayvanlarim"), subtitle: i18n.t("kabuk.sayfa.hayvanlarimAlt") },
    // INC-A-43 B2 (R4a-12) + INC-A-45 (Y685): ev sahibinin Ayarlar'ında cihaz / gelişmiş mod yok (UX-057) — alt başlık E'nin ekran içi metniyle BİREBİR.
    settings: { title: i18n.t("kabuk.menu.ayarlar"), subtitle: i18n.t("kabuk.sayfa.ayarlarAltEvSahibi") },
  };
}

export function sayfaBasligi(userMode: string | null, route: RouteKey): SayfaMeta {
  return (
    (userMode === "researcher" && arastirmaRouteMeta()[route]) ||
    (userMode === "pet_owner" && evSahibiRouteMeta()[route]) ||
    routeMeta()[route]
  );
}
