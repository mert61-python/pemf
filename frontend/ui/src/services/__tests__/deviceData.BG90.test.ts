// Author: mertaygn, cglrgrkn
/**
 * BG90 · DA-57 — bağlantı başka cihaza geçince önceki cihazın kayıtları bırakılır; aynı cihaza yeniden bağlanmak (ağ / adres değişimi) hiçbir şeyi
 * silmez. GERÇEK: `deviceData`, `pairing`, `discovery`, `config`. SAHTE: ağ, bulut.
 */
const mockFetch = jest.fn();
const mockCloud = jest.fn();
jest.mock("@/services/duzHttpKapisi", () => ({ ...jest.requireActual("@/services/duzHttpKapisi"), korunanFetch: (...a: unknown[]) => mockFetch(...a) }));
jest.mock("@/services/deviceRegistry", () => ({
  uzakCihaziKodlaCoz: (...a: unknown[]) => mockCloud(...a), uzakCihaziKimlikleCoz: jest.fn(), getRemoteUrlForDevice: jest.fn(async () => null),
}));

import AsyncStorage from "@react-native-async-storage/async-storage";
import { serviceConfig, updateServiceConfig } from "@/services/config";
import { deviceConnected, deviceDataGeneration, onDeviceDataForgotten } from "@/services/deviceData";
import { discoverBackend } from "@/services/discovery";
import { cihazaBaglan } from "@/services/pairing";

const REMOTE = "https://klinik-b.trycloudflare.com";
const LAN_A = "http://192.168.137.1:8000";
const reply = (status: number, body: unknown) => ({ ok: status < 300, status, json: async () => body, headers: { get: () => null } });
let deviceAt: Record<string, string>;
let forgotten: string[];
let stop: () => void;
const realFetch = global.fetch;

beforeEach(async () => {
  await AsyncStorage.clear();
  deviceAt = { [LAN_A]: "PEMF-A", [REMOTE]: "PEMF-B" };
  global.fetch = jest.fn(async (url: string) => {
    const base = Object.keys(deviceAt).find((b) => String(url).startsWith(b));
    if (!base) throw new Error("Network request failed");
    return reply(200, { service: "PEMF-Vet", deviceId: deviceAt[base] });
  }) as unknown as typeof fetch;
  mockFetch.mockImplementation(async (url: string) => (url.startsWith(REMOTE) ? reply(200, { token: "T", deviceId: "PEMF-B" }) : reply(403, { detail: "x" })));
  mockCloud.mockResolvedValue({ durum: "bulundu", url: REMOTE, device: { device_id: "PEMF-B" } });
  forgotten = [];
  updateServiceConfig(LAN_A);
  deviceConnected("PEMF-A");
  stop = onDeviceDataForgotten(() => forgotten.push(serviceConfig.apiBaseUrl));
});
afterEach(() => { stop(); global.fetch = realFetch; });

it("KRİTİK: başka cihazın koduyla geçilince kayıtlar bir kez ve YENİ adres uygulandıktan sonra bırakılır", async () => {
  const before = deviceDataGeneration();
  expect((await cihazaBaglan("K7M2Q9XA")).durum).toBe("ok");
  expect(forgotten).toEqual([`${REMOTE}/api`]);
  expect(deviceDataGeneration()).toBe(before + 1);
  expect((await cihazaBaglan("K7M2Q9XA")).durum).toBe("ok"); // aynı cihaza bir daha
  expect(forgotten).toHaveLength(1);
});

it("KARŞIT: yeni cihaz kodu reddederse hiçbir şey bırakılmaz (bağlantı eski cihazda)", async () => {
  mockFetch.mockResolvedValue(reply(403, { detail: "x" }));
  expect((await cihazaBaglan("K7M2Q9XA")).durum).toBe("kod_reddedildi");
  expect(forgotten).toEqual([]);
});

it("KRİTİK: keşif kayıtlı adreste BAŞKA cihaz bulup ona geçerse de bırakılır; aynı cihazda (yeni adresle de) kayıtlar durur", async () => {
  await AsyncStorage.setItem("@pemf_server_address", LAN_A);
  await discoverBackend("hafif");
  expect(forgotten).toEqual([]);
  const moved = "http://192.168.137.9:8000";
  deviceAt = { [moved]: "PEMF-A" };
  await AsyncStorage.setItem("@pemf_server_address", moved);
  await discoverBackend("hafif");
  expect(serviceConfig.apiBaseUrl).toBe(`${moved}/api`);
  expect(forgotten).toEqual([]);
  deviceAt = { [moved]: "PEMF-C" };
  await discoverBackend("hafif");
  expect(forgotten).toEqual([`${moved}/api`]);
});

it("KRİTİK: açılıştaki ilk bağlantı geçiş sayılmaz (seçim ve ekran bırakılmaz)", () => {
  jest.isolateModules(() => {
    const fresh = require("@/services/deviceData") as typeof import("@/services/deviceData");
    const heard = jest.fn();
    fresh.onDeviceDataForgotten(heard);
    expect(fresh.deviceConnected("PEMF-A")).toBe(false);
    expect(heard).not.toHaveBeenCalled();
    expect(fresh.deviceDataGeneration()).toBe(0);
    expect(fresh.deviceConnected("PEMF-B")).toBe(true);
    expect(heard).toHaveBeenCalledTimes(1);
  });
});

it("kimliği bilinmeyen cihaz (eski sunucu) geçiş sayılmaz; dinlemeyi bırakan haber almaz", () => {
  expect([deviceConnected(null), deviceConnected(undefined), deviceConnected("")]).toEqual([false, false, false]);
  expect(forgotten).toEqual([]);
  stop();
  expect(deviceConnected("PEMF-Z")).toBe(true);
  expect(forgotten).toEqual([]);
});
