// Author: mertaygn, cglrgrkn
/**
 * SHP-12 c (c) (B3 · A:G5b-2) — Kontrol'de seans SÜRERKEN (ör. başka cihazdan başlatılıp benimsenen seans; hasta seçili değil) "Hasta seçin" kartı
 * ekranın ÜSTÜNDE kalıyor, seans kartını / durdurmayı aşağı itiyordu (tezgâh). KURAL: `seansSuruyor` iken kart içeriğin ALTINA iner; seans yokken
 * ÜSTTE AYNEN. Y469: çocuklar her durumda parçanın AYNI konumunda (2.) — seçim / seans değişince Kontrol'ün girdileri sıfırlanmaz.
 */
import React from "react";
import { render } from "@testing-library/react-native";
import { Text } from "react-native";

const mockNav = { selectedPatient: null as null | { id: string; name: string }, setSelectedPatient: jest.fn(), navigateTo: jest.fn() };
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => mockNav }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ isExpert: true, isResearcher: false }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => ({ operatorEmail: "vet@klinik.com" }) }));
jest.mock("@/services/apiClient", () => ({ apiGet: jest.fn(async () => ({ data: [] })) }));

import { PatientGate } from "../PatientGate";

/** Ağaç metninde iki öğenin sırası (önce gelen küçük indeks). */
const sira = (u: ReturnType<typeof render>) => {
  const j = JSON.stringify(u.toJSON());
  return { kart: j.indexOf("Hasta seçin"), icerik: j.indexOf("KONTROL-ICERIK") };
};

describe("SHP-12 c (c) — seans sürerken 'Hasta seçin' kartı içeriğin altında", () => {
  it("KRİTİK: seansSuruyor → kart içeriğin ALTINDA (içerik çizilir)", () => {
    const u = render(<PatientGate soft seansSuruyor><Text>KONTROL-ICERIK</Text></PatientGate>);
    const s = sira(u);
    expect(s.icerik).toBeGreaterThanOrEqual(0);
    expect(s.kart).toBeGreaterThan(s.icerik);
  });

  it("KARŞIT: seans yokken kart ÜSTTE AYNEN", () => {
    const u = render(<PatientGate soft><Text>KONTROL-ICERIK</Text></PatientGate>);
    const s = sira(u);
    expect(s.kart).toBeGreaterThanOrEqual(0);
    expect(s.kart).toBeLessThan(s.icerik);
  });

  it("KRİTİK (Y469): seans başlayınca / bitince içerik SÖKÜLMEZ (aynı konum — durumlu çocuk sayacı korunur)", () => {
    let takildi = 0;
    function Sayac() {
      React.useEffect(() => { takildi += 1; }, []);
      return <Text>KONTROL-ICERIK</Text>;
    }
    const u = render(<PatientGate soft><Sayac /></PatientGate>);
    u.rerender(<PatientGate soft seansSuruyor><Sayac /></PatientGate>);
    u.rerender(<PatientGate soft><Sayac /></PatientGate>);
    expect(takildi).toBe(1);
  });
});

describe("DA-11 (INC-B-22) — seçimi içerik soruyorsa üstteki kart çizilmez", () => {
  it("KRİTİK: soft + secimIcerikte → kart YOK (seans sürerken de), içerik çizilir ve kart geri gelince SÖKÜLMEZ (Y469)", () => {
    let takildi = 0;
    function Icerik() {
      React.useEffect(() => { takildi += 1; }, []);
      return <Text>KONTROL-ICERIK</Text>;
    }
    const u = render(<PatientGate soft secimIcerikte><Icerik /></PatientGate>);
    expect(sira(u).kart).toBe(-1);
    expect(sira(u).icerik).toBeGreaterThanOrEqual(0);
    u.rerender(<PatientGate soft secimIcerikte seansSuruyor><Icerik /></PatientGate>);
    expect(sira(u).kart).toBe(-1);
    u.rerender(<PatientGate soft><Icerik /></PatientGate>);
    expect(sira(u).kart).toBeGreaterThanOrEqual(0);
    expect(takildi).toBe(1);
  });

  it("KARŞIT: sert kapıda (içerik gizli) kart hep çizilir — soracak başka yer yok", () => {
    const u = render(<PatientGate secimIcerikte><Text>KONTROL-ICERIK</Text></PatientGate>);
    expect(sira(u).kart).toBeGreaterThanOrEqual(0);
    expect(sira(u).icerik).toBe(-1);
  });
});
