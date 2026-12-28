// Author: mertaygn
/**
 * SG.G1 / G2 (sahip gözlemi 2026-10-13: "raporlar seans geçmişi vs de ayrılmalı profillere göre … metinler de bu profillere göre
 * uyarlanmalı … klinikle araştırma modunun alakası yok").
 *
 * İSTEMCİ YÜZÜ: etkin profil her isteğe `X-PEMF-Profil` olarak gider (backend kayıtları ayırır — `backend/server/src/pemf_backend/database/profil.py`,
 * kapı `backend/server/tests/test_profil_ayrimi_SG_G1_G2.py`); profil seçilmeden (giriş ekranı) başlık YOK; sağlayıcı kalkınca başlık kalkar.
 * Araştırma profilinde "Klinik / dostumuz / ağrı" dili yok; veteriner metinleri AYNEN.
 * ⚠️ DAVRANIŞSAL: GERÇEK `apiClient` + GERÇEK `UserModeProvider`; KPI başlığı GERÇEK `KpiDashboardScreen` çiziminden.
 */
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn(() => true) }));

import React from "react";
import { Text, TouchableOpacity } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import { authHeaders, PROFIL_BASLIGI, setProfilBasligi } from "@/services/apiClient";
import { UserModeProvider, useUserMode, type UserMode } from "@/context/UserModeContext";
import { profilSozlugu } from "@/utils/profilSozlugu";
import { sayfaBasligi } from "@/config/sayfaBasliklari";

afterEach(() => setProfilBasligi(null));

function Secici({ mod }: { mod: UserMode }) {
  const { setUserMode, userMode } = useUserMode();
  return (
    <TouchableOpacity accessibilityLabel={`sec-${mod}`} onPress={() => setUserMode(mod)}>
      <Text>{userMode ?? "yok"}</Text>
    </TouchableOpacity>
  );
}

describe("X-PEMF-Profil başlığı", () => {
  it("profil yokken başlık GİTMEZ (eski davranış); ayarlanınca gider; null ile kalkar", () => {
    expect(authHeaders()[PROFIL_BASLIGI]).toBeUndefined();
    setProfilBasligi("researcher");
    expect(authHeaders()[PROFIL_BASLIGI]).toBe("researcher");
    setProfilBasligi(null);
    expect(PROFIL_BASLIGI in authHeaders()).toBe(false);
  });

  it("KRİTİK: profil seçimi başlığı EŞZAMANLI ayarlar (ilk istek doğru profille); profil değişince değişir; sağlayıcı kalkınca kalkar", () => {
    const u = render(
      <UserModeProvider>
        <Secici mod="researcher" />
        <Secici mod="veterinarian" />
        <Secici mod={null} />
      </UserModeProvider>,
    );
    expect(authHeaders()[PROFIL_BASLIGI]).toBeUndefined();
    fireEvent.press(u.getByLabelText("sec-researcher"));
    expect(authHeaders()[PROFIL_BASLIGI]).toBe("researcher");
    fireEvent.press(u.getByLabelText("sec-veterinarian"));
    expect(authHeaders()[PROFIL_BASLIGI]).toBe("veterinarian");
    fireEvent.press(u.getByLabelText("sec-null"));
    expect(authHeaders()[PROFIL_BASLIGI]).toBeUndefined();
    fireEvent.press(u.getByLabelText("sec-researcher"));
    act(() => u.unmount());
    expect(authHeaders()[PROFIL_BASLIGI]).toBeUndefined();
  });
});

describe("profile göre metin", () => {
  it("araştırmada 'Tüm Ekip' / 'Benim Örneklerim'; veteriner AYNEN 'Tüm Klinik' / 'Benim Hastalarım'", () => {
    const a = profilSozlugu({ researcher: true });
    const v = profilSozlugu({});
    expect([a.tumKapsam, a.benimListe, a.kpiBaslik]).toEqual(["Tüm Ekip", "Benim Örneklerim", "📊 Araştırma Göstergeleri & Analitik"]);
    expect([v.tumKapsam, v.benimListe, v.kpiBaslik]).toEqual(["Tüm Klinik", "Benim Hastalarım", "📊 Klinik Göstergeler & Analitik"]);
  });

  it("KRİTİK: araştırma sayfa başlıklarında klinik / dostumuz / ağrı dili YOK; veteriner başlıkları AYNEN", () => {
    const rotalar = ["dashboard", "control", "sensors", "gecmis", "patients", "kpi", "simulator", "ai", "settings"] as const;
    for (const r of rotalar) {
      const { title, subtitle } = sayfaBasligi("researcher", r);
      expect(`${r}: ${title} ${subtitle}`).not.toMatch(/klinik|dostum|ağrı|Hasta Kayıt/i);
    }
    // DA-31 (E-G8.7 PUI-3): menü "Deney" derken başlık "Seans Kontrol Merkezi · Akıllı Reçeteler ve Cihaz Yönetimi" idi.
    expect(sayfaBasligi("researcher", "control")).toEqual({ title: "Deney", subtitle: "Bobinler, frekans ve süre" });
    expect(sayfaBasligi("veterinarian", "control")).toEqual({ title: "Seans Kontrol Merkezi", subtitle: "Akıllı Reçeteler ve Cihaz Yönetimi" });
    expect(sayfaBasligi("veterinarian", "kpi").subtitle).toBe("Cihaz ve klinik göstergeleri.");
    expect(sayfaBasligi("veterinarian", "patients").title).toBe("Hasta Kayıtları");
    expect(sayfaBasligi(null, "dashboard").subtitle).toBe("Bugün Hangi Dostumuza Seans Yapıyoruz?");
    // INC-A-42 (Y677 · E:G5b-5 K-e36, UX-041 tek terim): "Örnek / Denek Kayıtları" → "Örnek Kayıtları" (sözlük "Örnek Veritabanı" ile aynı terim).
    expect(sayfaBasligi("researcher", "patients").title).toBe("Örnek Kayıtları");
    expect(`${sayfaBasligi("researcher", "patients").title}`).not.toMatch(/Denek/);
    // INC-A-30 (UX-110 / UX-058 A kolu): ev sahibinin hayvan sayfası "Hayvanlarım" (menüyle aynı ad) — "Hasta Kayıtları" / "Dostlarımız" DEMEZ.
    expect(sayfaBasligi("pet_owner", "patients")).toEqual({ title: "Hayvanlarım", subtitle: "Hayvanlarınızın bilgileri." });
    // INC-A-43 B2 (R4a-12, Y682): ev sahibinin Ayarlar'ında cihaz / gelişmiş mod bölümü YOK (UX-057) → alt başlık onları anmaz.
    // INC-A-45 (Y685 · E-G5b-5b CAPRAZ-1): kabuk alt başlığı E'nin ekran içi metniyle BİREBİR (geniş ekranda iki farklı alt başlık alt alta
    // görünüyordu; bölüm saymaz — cihaz ekranına gelen "Telefonlar" bölümünde de doğru).
    expect(sayfaBasligi("pet_owner", "settings").title).toBe("Ayarlar");
    expect(sayfaBasligi("pet_owner", "settings").subtitle).toBe("Uygulama tercihleri ve hesap ayarları.");
    expect(sayfaBasligi("pet_owner", "settings").subtitle).not.toMatch(/[Cc]ihaz|gelişmiş|hayvan/);
    expect(sayfaBasligi("veterinarian", "settings").subtitle).toBe("Cihaz tercihleri ve gelişmiş mod.");
  });

  // B4 (G5b-1a): Seans Geçmişi + AI Geçmişi TEK sayfa "Geçmiş" (sekmeli). Ev sahibinin Geçmiş'i yalnız yapay zekâ → başlık eskisi gibi, "Seanslar" DEMEZ.
  it("KRİTİK (B4): Geçmiş başlığı profile göre — veteriner / araştırma 'Geçmiş', ev sahibi 'Sonuç geçmişi' (seans demez)", () => {
    expect(sayfaBasligi("veterinarian", "gecmis")).toEqual({ title: "Geçmiş", subtitle: "Seanslar · yapay zekâ sonuçları tek yerde" });
    expect(sayfaBasligi("researcher", "gecmis")).toEqual({ title: "Geçmiş", subtitle: "Seanslar · analiz sonuçları tek yerde" });
    const ev = sayfaBasligi("pet_owner", "gecmis");
    expect(ev).toEqual({ title: "Sonuç geçmişi", subtitle: "Önceki değerlendirmeleriniz. Kayıtlar şifreli saklanır." });
    expect(`${ev.title} ${ev.subtitle}`).not.toMatch(/seans/i);
    // ev sahibi farkı: Geçmiş (B4) + Hayvanlarım (INC-A-30) + Ayarlar alt başlığı (INC-A-43 B2) + ön değerlendirme alt başlığı (BG42:
    // "otonom ağrı analizi ve seans" — ev sahibi cihaz sürmez); başlık ve öteki rotalar AYNEN
    expect(sayfaBasligi("pet_owner", "ai")).toEqual({ title: sayfaBasligi("veterinarian", "ai").title, subtitle: "Fotoğraf, ses ve belirtilerden ön değerlendirme." });
    expect(sayfaBasligi("pet_owner", "dashboard")).toEqual(sayfaBasligi("veterinarian", "dashboard"));
  });
});
