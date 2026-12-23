// Author: mertaygn, cglrgrkn
/**
 * ROUTE_ACCESS — profil→rota kapısı. Bu tablo TIBBİ-GÜVENLİK kapısıdır (yanlış profile
 * cihaz/tedavi ekranı sızmamalı) ve hem PemfApp render'ı hem AppShell navigasyonu onu okur;
 * bugüne kadar HİÇ testi yoktu → sessizce sürüklenebiliyordu.
 *
 * 2026-08-06 SAHİP KARARI: araştırma profilinin "CİHAZ YOK" izolasyonu BİLEREK kaldırıldı;
 * control/sensors/kpi/simulator eklendi. Bu testler kararı kilitler ve pet_owner izolasyonunun
 * bu değişiklikten ETKİLENMEDİĞİNİ kanıtlar.
 */
import { GECMIS_SEKMELERI, ROUTE_ACCESS, canAccess, gecmisSekmeleri, varsayilanRota } from "@/config/access";
import type { RouteKey } from "@/types/domain";

const YENI_ROTALAR: RouteKey[] = ["control", "sensors", "kpi", "simulator"];

describe("araştırma profili (2026-08-06 kararı)", () => {
  it("KRİTİK: control/sensors/kpi/simulator rotalarına ERİŞİR", () => {
    for (const r of YENI_ROTALAR) {
      expect(canAccess("researcher", r)).toBe(true);
    }
  });

  it("eski rotaları KAYBETMEDİ (hasta/geçmiş/AI/ayarlar duruyor)", () => {
    for (const r of ["dashboard", "patients", "gecmis", "ai", "settings"] as RouteKey[]) {
      expect(canAccess("researcher", r)).toBe(true);
    }
  });

  it("cihaz erişimi artık VETERİNER ile aynı kümede", () => {
    expect([...ROUTE_ACCESS.researcher].sort()).toEqual([...ROUTE_ACCESS.veterinarian].sort());
  });
});

describe("diğer profiller ETKİLENMEDİ", () => {
  // ⚠️ 2026-08-08 SAHİP KARARI: pet_owner'a "patients" EKLENDİ (AI analizi hasta seçimi
  // zorunlu kıldığı için ev sahibinin de kendi hayvanlarını yönetmesi gerekiyor). Bu testin
  // KORUDUĞU ASIL ŞEY DEĞİŞMEDİ: CİHAZ/TEDAVİ rotaları ev sahibine hâlâ KAPALI.
  it("KRİTİK: pet_owner CİHAZ/TEDAVİ rotalarını GÖREMEZ (izolasyonun asıl amacı)", () => {
    for (const r of YENI_ROTALAR as RouteKey[]) {   // control, sensors, kpi, simulator
      expect(canAccess("pet_owner", r)).toBe(false);
    }
    // tedavi (seans) geçmişi = klinik — B4 (G5b-1a) rota birleşiminden beri SEKME düzeyinde (aşağıda "B4 Geçmiş sekmeleri")
    expect(gecmisSekmeleri("pet_owner")).not.toContain("seanslar");
  });

  it("pet_owner kendi rotalarını görür (hasta yönetimi DAHİL, cihaz ve ANA EKRAN HARİÇ)", () => {
    // ⚠️ SAHİP KARARI 2026-09-12: "evcil hayvan modunda ana ekran tabına gerek yok."
    // Ana Ekran bir CİHAZ panosudur (bağlantı rozetleri · aktif seans · bobinler · ACİL DURDUR);
    // bu profilde cihaz rotalarının hepsi zaten kapalı olduğundan panonun göstereceği hiçbir
    // şey YOK. SIRA ÖNEMLİ: ilk eleman AÇILIŞ rotasıdır (bkz. varsayilanRota).
    expect(ROUTE_ACCESS.pet_owner).toEqual(["ai", "patients", "gecmis", "settings"]);
  });

  it("KRİTİK: pet_owner ANA EKRANI göremez", () => {
    // MUTASYON: listeye "dashboard"u geri ekle → KIRMIZI.
    expect(canAccess("pet_owner", "dashboard")).toBe(false);
  });

  it("KRİTİK: her profilin AÇILIŞ rotası KENDİ erişebildiği bir rotadır", () => {
    // ⚠️ BU KAPININ SEBEBİ: açılış rotası sabit "dashboard" idi ve pet_owner'dan kaldırılınca
    // o profil erişemediği bir rotaya düşüp `canAccess` yedeğiyle yine oraya dönecekti —
    // yani BOŞ EKRAN. Türetilmiş açılış bunu yapısal olarak imkânsız kılar.
    //
    // MUTASYON: `varsayilanRota`yı `() => "dashboard"` yap → KIRMIZI.
    for (const m of ["pet_owner", "veterinarian", "researcher"] as const) {
      expect(canAccess(m, varsayilanRota(m))).toBe(true);
    }
    expect(varsayilanRota("pet_owner")).toBe("ai");
  });

  it("profil YOKKEN açılış rotası ÇÖKMEZ", () => {
    expect(varsayilanRota(null)).toBe("settings");
  });

  it("pet_owner HASTALAR ekranına erişir — AI kapısı oraya yönlendiriyor", () => {
    // PatientGate'teki "Hasta Ekle" navigateTo("patients") çağırır; rota kapalı olsaydı
    // kullanıcı boş ekrana düşerdi (ölü buton).
    expect(canAccess("pet_owner", "patients")).toBe(true);
  });

  it("veterinarian tüm klinik rotalarına erişir", () => {
    for (const r of YENI_ROTALAR) {
      expect(canAccess("veterinarian", r)).toBe(true);
    }
  });
});

describe("kapı davranışı", () => {
  it("profil seçilmemişse (null) HİÇBİR rotaya erişilemez", () => {
    for (const r of ["dashboard", "control", "ai", "settings"] as RouteKey[]) {
      expect(canAccess(null, r)).toBe(false);
    }
  });

  it("'Ayarlar' üç profilde de var (çıkış ögesi nav'da onun ardından gelir)", () => {
    for (const m of ["pet_owner", "veterinarian", "researcher"] as const) {
      expect(canAccess(m, "settings")).toBe(true);
    }
  });

  it("SÖZLEŞME: 'logout' bir RouteKey DEĞİL — hiçbir profilin rota listesinde yer almaz", () => {
    // Çıkış, AppShell'de AKSİYON ögesidir: rota yapılırsa routeMeta/render-switch'e sahte ekran
    // girer ve alt barda KAYDIRARAK kazara oturum kapatılabilir (bkz. AppShell NavEntry yorumu).
    for (const m of ["pet_owner", "veterinarian", "researcher"] as const) {
      expect(ROUTE_ACCESS[m]).not.toContain("logout" as unknown as RouteKey);
    }
  });
});

// B4 Geçmiş KABUĞU (istem 136 G5b-1a): eski "history" (Seans Geçmişi) + "ai_history" TEK rota "gecmis"; sekmeleri TEK KAYNAK `GECMIS_SEKMELERI`.
describe("B4 Geçmiş sekmeleri — ev sahibine seans SIZMAZ", () => {
  it("KRİTİK: ev sahibinin Geçmiş'i YALNIZ yapay zekâ; veteriner / araştırma seans + yapay zekâ (seans ilk — açılış sekmesi)", () => {
    expect(gecmisSekmeleri("pet_owner")).toEqual(["yapayZeka"]);
    expect(gecmisSekmeleri("veterinarian")).toEqual(["seanslar", "yapayZeka"]);
    expect(gecmisSekmeleri("researcher")).toEqual(["seanslar", "yapayZeka"]);
  });

  it("KRİTİK: KURAL — seans sekmesi yalnız cihaz (seans) rotasına erişen profilde (tablo sürüklenirse kırmızı)", () => {
    for (const m of ["pet_owner", "veterinarian", "researcher"] as const) {
      expect(`${m}: ${GECMIS_SEKMELERI[m].includes("seanslar")}`).toBe(`${m}: ${canAccess(m, "control")}`);
    }
  });

  it("üç profil de Geçmiş'e erişir; eski iki rota hiçbir profilde YOK (menüde ikinci geçmiş öğesi çıkmaz)", () => {
    for (const m of ["pet_owner", "veterinarian", "researcher"] as const) {
      expect(canAccess(m, "gecmis")).toBe(true);
      expect(ROUTE_ACCESS[m]).not.toContain("history" as unknown as RouteKey);
      expect(ROUTE_ACCESS[m]).not.toContain("ai_history" as unknown as RouteKey);
    }
  });

  it("profil yok ya da profil Geçmiş'e erişemiyor → HİÇ sekme (erişim rota tablosundan, sekme tablosu tek başına açmaz)", () => {
    expect(gecmisSekmeleri(null)).toEqual([]);
    const eski = ROUTE_ACCESS.veterinarian;
    try {
      ROUTE_ACCESS.veterinarian = eski.filter((r) => r !== "gecmis");
      expect(gecmisSekmeleri("veterinarian")).toEqual([]);
    } finally {
      ROUTE_ACCESS.veterinarian = eski;
    }
    expect(gecmisSekmeleri("veterinarian")).toEqual(["seanslar", "yapayZeka"]);
  });
});
