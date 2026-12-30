/** @jest-environment jsdom */
// Author: mertaygn, cglrgrkn
/** Y812 (2.4.5) — Simülasyon sayfasının dosyası bilgisayarda: tarayıcı indirmesi; adres indirme başladıktan sonra bırakılır. */
jest.mock("react-native", () => ({ Platform: { OS: "web" } }));
jest.mock("expo-file-system/legacy", () => ({}));
jest.mock("expo-sharing", () => {
  throw new Error("bu modül web'de yoktur");
});

import { saveStudioFile } from "@/services/studioFiles";

const blobs: Blob[] = [];
const clicked: { href: string; name: string; attached: boolean }[] = [];
const U = URL as unknown as { createObjectURL?: unknown; revokeObjectURL?: unknown };

beforeEach(() => {
  jest.useFakeTimers();
  blobs.length = 0;
  clicked.length = 0;
  U.createObjectURL = jest.fn((b: Blob) => {
    blobs.push(b);
    return "blob:1";
  });
  U.revokeObjectURL = jest.fn();
  jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    clicked.push({ href: this.href, name: this.download, attached: this.isConnected });
  });
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const bytes = (b: Blob) =>
  new Promise<number[]>((ok) => {
    const r = new FileReader();
    r.onload = () => ok([...new Uint8Array(r.result as ArrayBuffer)]);
    r.readAsArrayBuffer(b);
  });

it("dosya adı ve içeriği aynen iner; bağlantı sayfada kalmaz; adres 10 sn sonra bırakılır", async () => {
  await expect(saveStudioFile({ name: "harita.png", mime: "image/png", base64: true, data: btoa("\u0089PNG\u00ff") })).resolves.toBe(true);
  expect(clicked).toEqual([{ href: "blob:1", name: "harita.png", attached: true }]);
  expect(document.querySelector("a")).toBeNull();
  expect(blobs[0].type).toBe("image/png");
  jest.advanceTimersByTime(9000);
  expect(U.revokeObjectURL).not.toHaveBeenCalled();
  jest.advanceTimersByTime(1000);
  expect(U.revokeObjectURL).toHaveBeenCalledWith("blob:1");
  jest.useRealTimers();
  await expect(bytes(blobs[0])).resolves.toEqual([0x89, 0x50, 0x4e, 0x47, 0xff]);
});

it("metin dosyası Türkçe harfleriyle iner; indirme kurulamazsa başarı denmez", async () => {
  await expect(saveStudioFile({ name: "t.csv", mime: "text/csv", base64: false, data: "ölçü;değer" })).resolves.toBe(true);
  jest.useRealTimers();
  await expect(bytes(blobs[0])).resolves.toEqual([...Buffer.from("ölçü;değer", "utf8")]);
  U.createObjectURL = () => {
    throw new Error("yer yok");
  };
  await expect(saveStudioFile({ name: "t.csv", mime: "text/csv", base64: false, data: "x" })).resolves.toBe(false);
});
