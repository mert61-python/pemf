// Author: mertaygn, cglrgrkn
/**
 * Y853 · göz bulguları R1 24, R2 15, R2 42 (2.4.5). Kilidi açma onayı profilin sözcüğüyle konuşur: ev sahibinde Başlat düğmesi yoktur, araştırmada
 * «hasta» yazmaz; veterinerde cümle aynen. Anlam üçünde de aynı: kilidi açmak bobinleri başlatmaz. «ACİL DURDUR KİLİTLİ» başlığı düğmenin
 * çalışmadığı sanılmasın diye bant kilidin yalnız başlatmayı kapattığını söyler; düğme her ekranda çizilmediğinden «basın» demez (İNC GD-2).
 */
const mockPost = jest.fn();
const mockConfirm = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiPost: (...a: unknown[]) => mockPost(...a), platformConfirm: (...a: unknown[]) => mockConfirm(...a), platformAlert: jest.fn(),
}));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { coils: [], activeTreatment: { isActive: false }, estopMandali: { aktif: true, neden: "manual" } } }),
}));

import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";
import { EstopLatchBand, SIFIRLA_YOLU } from "@/components/ui/EstopLatchBand";
import { setActiveProfile } from "@/services/activeProfile";

const ask = async (profile: string | null): Promise<string> => {
  const clear = setActiveProfile(profile);
  const u = render(<EstopLatchBand />);
  await act(async () => { fireEvent.press(u.getByLabelText(i18n.t("guvenlik.mandal.sifirlaEtiketi"))); });
  clear();
  return String(mockConfirm.mock.calls[0][1]);
};

beforeEach(() => {
  mockConfirm.mockReset().mockResolvedValue(true);
  mockPost.mockReset().mockResolvedValue({ status: "success" });
});
afterEach(async () => { await act(async () => { await i18n.changeLanguage("tr"); }); });

describe.each([
  ["tr", "Kilidi açmak bobinleri BAŞLATMAZ. Bobinlerin durduğunu ve ", {
    vet: "hastanın güvende olduğunu kontrol edin; Başlat'a basınca yeni bir seans baştan başlar.",
    researcher: "örneğin güvende olduğunu kontrol edin; Başlat'a basınca yeni bir seans baştan başlar.",
    owner: "hayvanınızın güvende olduğunu kontrol edin. Seansı veterineriniz yeniden başlatır.",
  }],
  ["en", "Unlocking does NOT start the coils. Check that the coils have stopped and that ", {
    vet: "the patient is safe; pressing Start begins a new session from the beginning.",
    researcher: "the sample is safe; pressing Start begins a new session from the beginning.",
    owner: "your animal is safe. Your veterinarian starts the session again.",
  }],
] as const)("%s", (lang, start, end) => {
  it.each([["veterinarian", end.vet], [null, end.vet], ["researcher", end.researcher], ["pet_owner", end.owner]])(
    "KRİTİK: %s profilinde onay cümlesi; istek aynı", async (profile, sentence) => {
      await act(async () => { await i18n.changeLanguage(lang); });
      expect(await ask(profile)).toBe(start + sentence);
      expect(mockPost.mock.calls).toEqual([[SIFIRLA_YOLU, { onay: true }, null]]);
    });
});

it.each([["tr", /KİLİTLİ — yeni başlatma kapalı/, /Kilit yalnız yeni başlatmayı kapatır, ACİL DURDUR çalışmaya devam eder\.$/], ["en", /LOCKED — new starts are disabled/, /The lock only blocks new starts; EMERGENCY STOP keeps working\.$/]])(
  "KRİTİK (%s): bant kilitlenenin başlatma olduğunu, ACİL DURDUR'un çalıştığını yazar", async (lang, title, works) => {
    await act(async () => { await i18n.changeLanguage(lang); });
    const u = render(<EstopLatchBand />);
    expect(u.getByText(title)).toBeTruthy();
    expect(u.getByText(works)).toBeTruthy();
  });
