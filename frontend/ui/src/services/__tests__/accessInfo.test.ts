// Author: mertaygn, cglrgrkn
/** Hak bilgisi ve ret gövdesi okuyucuları: tanınan değer geçer, tanınmayan hiçbir şeyi kapatmaz, kodsuz 401 / 402 erişim reddi sayılmaz. */
import { noteRefusal, onRefusal, readAccess, readRefusal } from "@/services/accessInfo";
import { accessBody, lockOf } from "./accessBody";

it("tam gövde okunur: kilitler, parçalar, reddedilen izinler, izni taşıyan roller", () => {
  const info = readAccess(accessBody({
    role: "technician", until: { yara: "2027-12-31" },
    locks: { bobrek: lockOf("module_not_licensed", "expired", "2026-12-01") },
    partLocks: { thermal: lockOf("part_not_licensed", "user_not_granted") },
  }))!;
  expect(info).toMatchObject({ lock: "on", signedIn: true, source: "online", asOf: "2027-03-01T08:00:00+00:00", clinic: { name: "Örnek Klinik", active: true }, role: "technician" });
  expect(info.permissions).toEqual(["session.start"]);
  expect(info.locks).toEqual({ bobrek: { code: "module_not_licensed", reason: "expired", until: "2026-12-01" } });
  expect(info.partLocks.thermal).toEqual({ code: "part_not_licensed", reason: "user_not_granted", until: null });
  expect(info.partLocks.kidney_ct.reason).toBe("expired");
  expect(info.denied).toEqual(["patient.write", "record.delete", "aipro.start", "analysis.run", "simulation.run", "team.manage"]);
  expect(info.rolesOf["record.delete"]).toEqual(["clinic_admin", "veterinarian"]);
  expect(info.modules).toHaveLength(8);
  expect(info.modules.find((m) => m.code === "yara")!.until).toBe("2027-12-31");
});

it.each([null, undefined, "metin", [], {}, { lock: "acik" }, { lock: true }])("hak bilgisi olmayan yanıt (%j) → null", (body) => {
  expect(readAccess(body)).toBeNull();
});

it.each([[10, 10], [0, 0], [undefined, 30], ["10", 30], [7.5, 30]])("ek süre (%j) → %i gün; okunamayan değer sunucunun varsayılanına düşer", (sent, days) => {
  expect(readAccess(accessBody({ grace_days: sent }))!.graceDays).toBe(days);
});

it("kilit kapalı yanıtı: alanlar boş", () => {
  expect(readAccess({ lock: "off" })).toEqual({
    lock: "off", signedIn: false, source: "none", asOf: null, clinic: null, role: null, permissions: [], modules: [], graceDays: 30, rolesOf: {}, locks: {}, partLocks: {}, denied: [],
  });
});

it("yanlış kapanmaz: tanınmayan modül, parça, izin, kod ve bozuk alan atlanır", () => {
  const info = readAccess(accessBody({
    clinic: { name: 5 }, permissions: ["patient.write", 3], modules: [{ code: "yeni" }, "x", { code: "yara", until: 7 }], denied: ["yeni.izin", "record.delete"],
    locks: { yara: { code: "yeni_kod" }, bobrek: "x", simulasyon: { code: "module_not_licensed", reason: "yeni_neden" } } as never,
    part_locks: { toString: lockOf("part_not_licensed"), yeni: lockOf("part_not_licensed"), landmark: lockOf("part_not_licensed", "expired") },
    catalog: { permissions: ["x", { code: "yeni" }, { code: "team.manage", roles: ["clinic_admin", 4] }, { code: "record.delete" }] },
  }))!;
  expect(info.clinic).toEqual({ name: "", active: true });
  expect(info.permissions).toEqual(["patient.write"]);
  expect(info.modules).toEqual([{ code: "yara", until: null }]);
  expect(info.denied).toEqual(["record.delete"]);
  expect(info.locks).toEqual({ simulasyon: { code: "module_not_licensed", reason: null, until: null } });
  expect(Object.keys(info.partLocks)).toEqual(["landmark"]);
  expect(info.rolesOf).toEqual({ "team.manage": ["clinic_admin"], "record.delete": [] });
});

it("klinik kapatılmışsa öyle okunur", () => {
  expect(readAccess(accessBody({ clinic: { name: "K", active: false } }))!.clinic).toEqual({ name: "K", active: false });
});

describe("ret gövdesi", () => {
  const detail = (over: object) => ({ code: "module_not_licensed", reason: "expired", module: "yara", part: "cell_scratch", permission: "analysis.run", until: "2026-12-01", read_only: null, message: "…", ...over });
  it("kod + durum birlikte tutarsa okunur", () => {
    expect(readRefusal(402, detail({}))).toEqual({ code: "module_not_licensed", reason: "expired", until: "2026-12-01", module: "yara", part: "cell_scratch", permission: "analysis.run" });
    expect(readRefusal(401, detail({ code: "sign_in_required", reason: null, module: null, part: "bilinmeyen", permission: "x" }))).toEqual({ code: "sign_in_required", reason: null, until: "2026-12-01", module: null, part: null, permission: null });
    expect([readRefusal(403, detail({ code: "forbidden" })), readRefusal(403, detail({ code: "clinic_inactive" })), readRefusal(402, detail({ code: "part_not_licensed" }))].map((r) => r!.code)).toEqual(["forbidden", "clinic_inactive", "part_not_licensed"]);
  });
  it.each([
    [402, "Jeton hakkınız bitti."], [401, undefined], [403, { kod: "eslestirilmemis" }], [500, detail({})], [403, detail({})], [402, detail({ code: "forbidden" })],
  ])("%i %j erişim reddi değildir", (status, d) => {
    expect(readRefusal(status, d)).toBeNull();
  });
});

it("ret bildirimi dinleyene ulaşır, bırakınca ulaşmaz", () => {
  const heard = jest.fn();
  const leave = onRefusal(heard);
  noteRefusal();
  leave();
  noteRefusal();
  expect(heard).toHaveBeenCalledTimes(1);
});
