// Author: mertaygn, cglrgrkn
/**
 * MT1 (istem 67 · Y326) T2 — `useTeardownGuard.ts` mutasyon testinde (Stryker 10.1.1) HAYATTA KALAN gerçek test açıkları.
 *
 * 🔴 ÖLÇÜLEN (28-11): 96 mutanttan 14'ü yaşadı. Gerçek açıklar:
 *   1. TD3 kart REDDİ (`kartReddetti: true`) çıkış / profil değişiminde hiç sınanmıyordu (başlık + gövde KAPSAMSIZ): kart STOP'u
 *      NACK'lerse operatör "gücü kes / USB'yi çıkar" eylemini görmeli, genel "teyit edilemedi" metnini değil.
 *   2. Onay gövdeleri: `{ eylem }` / `{ neden }` ara değerleri `{}` olunca ve `running > 0` → `true` / `>= 0` olunca YAŞADI —
 *      operatöre "{{eylem}}" boş yer tutucusu ya da aktif seansta "0 bobin ÇALIŞIYOR" gösterilir; testler gövdeye bakmıyordu.
 *   3. `coils` içinde boş öğe (`null`) — `c?.running` → `c.running` YAŞADI: kanca TypeError ile reddeder, kabuk sökülmesi kapısı
 *      çöker (ACİL DURDUR önce gönderilmez).
 * Eşdeğer: `snapshot.coils ?? []` → `["Stryker was here"]` (dizgenin `running` alanı yok → sayım yine 0) `esdeger.json`'da.
 */
jest.mock("@/services/apiClient", () => ({
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(),
}));
jest.mock("@/services/emergencyStop", () => ({
  performEmergencyStop: jest.fn(),
}));

import { renderHook } from "@testing-library/react-native";
import { platformAlert, platformConfirm } from "@/services/apiClient";
import { performEmergencyStop } from "@/services/emergencyStop";
import { useTeardownGuard } from "@/hooks/useTeardownGuard";
import { kritikMetin } from "@/i18n/critical";

const mockConfirm = platformConfirm as jest.Mock;
const mockAlert = platformAlert as jest.Mock;
const mockStop = performEmergencyStop as jest.Mock;

let mockSnap: any; // jest kuralı: mock fabrikasından erişilen değişken 'mock' ile başlamalı
let mockBelirsiz = false;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: mockSnap, donanimBelirsiz: mockBelirsiz }),
}));

const coils = (runningIds: number[]) =>
  Array.from({ length: 8 }, (_, i) => ({ id: i + 1, running: runningIds.includes(i + 1) }));

beforeEach(() => {
  mockConfirm.mockReset();
  mockAlert.mockReset();
  mockStop.mockReset();
  mockBelirsiz = false;
  mockSnap = { coils: coils([]), activeTreatment: { isActive: false }, stm: "online" };
});

const run = async (label = "Çıkış yapmak") => {
  const { result } = renderHook(() => useTeardownGuard());
  return result.current(label);
};

it("KRİTİK MT1: kart STOP'u REDDETTİYSE (TD3) kabuk sökülmez ve uyarı KART RED başlık + gövdesini taşır", async () => {
  mockSnap.activeTreatment.isActive = true;
  mockConfirm.mockResolvedValue(true);
  mockStop.mockResolvedValue({ confirmed: false, kartReddetti: true });

  await expect(run()).resolves.toBe(false);
  expect(mockAlert).toHaveBeenCalledTimes(1);
  const [baslik, govde] = mockAlert.mock.calls[0];
  expect(baslik).toBe(kritikMetin("guvenlik.acilDurdur.kartRedBaslik"));
  expect(govde).toContain(kritikMetin("guvenlik.acilDurdur.kartRedGovde"));
  expect(govde).not.toContain(kritikMetin("guvenlik.acilDurdur.teyitsizGovde"));
});

it("KRİTİK MT1: teyit yok (kart reddi değil) → genel TEYİTSİZ başlık + gövde; gövdede neden metni DOLU", async () => {
  mockSnap.activeTreatment.isActive = true;
  mockConfirm.mockResolvedValue(true);
  mockStop.mockResolvedValue({ confirmed: false, kartReddetti: false });

  await expect(run()).resolves.toBe(false);
  const [baslik, govde] = mockAlert.mock.calls[0];
  expect(baslik).toBe(kritikMetin("guvenlik.acilDurdur.teyitsizBaslik"));
  expect(govde).toContain(kritikMetin("guvenlik.acilDurdur.teyitsizGovde"));
  expect(govde).not.toContain("{{");
});

it("MT1: aktif seans + çalışan bobin YOK → 'seans var' gövdesi (eylem adıyla); 'N bobin ÇALIŞIYOR' DEĞİL", async () => {
  mockSnap.activeTreatment.isActive = true;
  mockConfirm.mockResolvedValue(false);

  await expect(run("Profil değiştirmek")).resolves.toBe(false);
  const govde: string = mockConfirm.mock.calls[0][1];
  expect(govde).toContain("Aktif bir seans var");
  expect(govde).toContain("Profil değiştirmek");
  expect(govde).not.toContain("ÇALIŞIYOR");
  expect(govde).not.toContain("{{");
});

it("MT1: çalışan bobin varken gövde SAYIYI ve eylem adını taşır", async () => {
  mockSnap = { coils: coils([2, 5]), activeTreatment: { isActive: false }, stm: "online" };
  mockConfirm.mockResolvedValue(false);

  await run("Çıkış yapmak");
  const govde: string = mockConfirm.mock.calls[0][1];
  expect(govde).toContain("2 bobin ÇALIŞIYOR");
  expect(govde).toContain("Çıkış yapmak");
});

it("MT1: STM belirsizken gövde eylem adını taşır (boş yer tutucu yok)", async () => {
  mockBelirsiz = true;
  mockConfirm.mockResolvedValue(false);

  await expect(run("Çıkış yapmak")).resolves.toBe(false);
  const govde: string = mockConfirm.mock.calls[0][1];
  expect(govde).toContain("Çıkış yapmak");
  expect(govde).not.toContain("{{");
});

it("KRİTİK MT1: `coils` içinde boş öğe kapıyı ÇÖKERTMEZ — çalışan bobin sayılır, onay istenir, ACİL DURDUR önce gider", async () => {
  mockSnap = { coils: [null, { id: 2, running: true }, undefined], activeTreatment: { isActive: false }, stm: "online" };
  mockConfirm.mockResolvedValue(true);
  mockStop.mockResolvedValue({ confirmed: true, kartReddetti: false });

  await expect(run()).resolves.toBe(true);
  expect(mockConfirm.mock.calls[0][1]).toContain("1 bobin ÇALIŞIYOR");
  expect(mockStop).toHaveBeenCalledTimes(1);
});

describe("KRİTİK (GK6 YENİ-A16 · H4-D.4): pencerenin sorulara nasıl davranacağını kapı açıkça söyler", () => {
  it("süren seans sorusu sürüşe bağlıdır; durma doğrulanamayınca çıkan uyarı güvenlik uyarısıdır", async () => {
    mockSnap.activeTreatment.isActive = true;
    mockConfirm.mockResolvedValue(true);
    mockStop.mockResolvedValue({ confirmed: false, kartReddetti: false });

    await run();
    expect(mockConfirm.mock.calls.map((c) => c[3])).toEqual([{ seansaBagli: true }]);
    expect(mockAlert.mock.calls.map((c) => c[2])).toEqual([{ guvenlik: true }]);
  });

  it("belirsizken sorulan soru da sürüşe bağlıdır; kart bağlı değilken gelen «yine de çık» DEĞİL (kendiliğinden kapansa çıkılamazdı)", async () => {
    mockBelirsiz = true;
    mockSnap.stm = "offline";
    mockConfirm.mockResolvedValue(true);
    mockStop.mockResolvedValue({ confirmed: false, kartReddetti: false });

    await expect(run()).resolves.toBe(true);
    expect(mockConfirm.mock.calls.map((c) => c[3])).toEqual([{ seansaBagli: true }, undefined]);
  });
});
