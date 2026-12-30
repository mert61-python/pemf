// Author: mertaygn, cglrgrkn
/** Y812 (2.4.5) — Simülasyon sayfasının dosyası telefonda: önbelleğe yazılır, paylaşım sayfası açılır, sonra silinir. */
jest.mock("expo-file-system/legacy", () => ({
  cacheDirectory: "file:///onbellek/",
  EncodingType: { Base64: "base64", UTF8: "utf8" },
  writeAsStringAsync: jest.fn(async () => undefined),
  deleteAsync: jest.fn(async () => undefined),
}));
jest.mock("expo-sharing", () => ({ isAvailableAsync: jest.fn(async () => true), shareAsync: jest.fn(async () => undefined) }));

import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { saveStudioFile } from "@/services/studioFiles";

const FS = FileSystem as jest.Mocked<typeof FileSystem>;
const SH = Sharing as jest.Mocked<typeof Sharing>;
const PNG = { name: "harita.png", mime: "image/png", base64: true, data: "AAAA" };

beforeEach(() => jest.clearAllMocks());

it("PNG base64, CSV metin olarak yazılır; paylaşılır; önbellekte kalmaz", async () => {
  await expect(saveStudioFile(PNG)).resolves.toBe(true);
  expect(FS.writeAsStringAsync.mock.calls[0]).toEqual(["file:///onbellek/harita.png", "AAAA", { encoding: "base64" }]);
  expect(SH.shareAsync.mock.calls[0]).toEqual(["file:///onbellek/harita.png", { mimeType: "image/png", dialogTitle: "harita.png" }]);
  expect(FS.deleteAsync.mock.calls[0]).toEqual(["file:///onbellek/harita.png", { idempotent: true }]);
  await expect(saveStudioFile({ name: "t.csv", mime: "text/csv", base64: false, data: "a;b" })).resolves.toBe(true);
  expect(FS.writeAsStringAsync.mock.calls[1][2]).toEqual({ encoding: "utf8" });
});

it("paylaşım yoksa dosya yazılmaz; paylaşım düşerse dosya yine silinir ve başarı denmez", async () => {
  SH.isAvailableAsync.mockResolvedValueOnce(false);
  await expect(saveStudioFile(PNG)).resolves.toBe(false);
  expect(FS.writeAsStringAsync).not.toHaveBeenCalled();
  SH.shareAsync.mockRejectedValueOnce(new Error("iptal"));
  FS.deleteAsync.mockRejectedValueOnce(new Error("kilitli"));
  await expect(saveStudioFile(PNG)).resolves.toBe(false);
  expect(FS.deleteAsync).toHaveBeenCalledTimes(1);
});
