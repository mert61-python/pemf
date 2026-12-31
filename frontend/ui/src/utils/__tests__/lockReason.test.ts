// Author: mertaygn, cglrgrkn
/** Kilidin tek neden işlevi: iki yön (yanlış açık / yanlış kapalı), sunucunun karar sırası ve her nedenin iki dildeki cümlesi. */
import i18n from "i18next";
import { MODULE_IDS, MODULE_OF_PART, PERMISSION_IDS } from "@/config/moduleCatalog";
import { readAccess, type AccessInfo, type AccessRefusal } from "@/services/accessInfo";
import { accessBody, lockOf } from "@/services/__tests__/accessBody";
import { lockReason, lockText, readOnlyLock, type LockAsk } from "@/utils/lockReason";

const view = (o: Parameters<typeof accessBody>[0] = {}): AccessInfo => readAccess(accessBody(o))!;
const EVERY: LockAsk[] = [
  ...MODULE_IDS.map((module) => ({ module })), ...Object.keys(MODULE_OF_PART).map((part) => ({ part })), ...PERMISSION_IDS.map((permission) => ({ permission })),
];
const tr = i18n.getFixedT("tr");
const say = (ask: LockAsk, v: AccessInfo, lang = "tr") => lockText(i18n.getFixedT(lang), lockReason(ask, v)!, v);

describe("karar", () => {
  it("bilgi yoksa hiçbir öğe kapanmaz", () => {
    expect(EVERY.map((ask) => lockReason(ask, null)).filter(Boolean)).toEqual([]);
  });
  it("hepsi açık hesapta yalnız ekip yönetimi kapalı; klinik yöneticisinde o da açık", () => {
    expect(EVERY.filter((ask) => lockReason(ask, view()))).toEqual([{ permission: "team.manage" }]);
    expect(EVERY.filter((ask) => lockReason(ask, view({ role: "clinic_admin" })))).toEqual([]);
  });
  it("hiçbir şey istemeyen öğe açık", () => {
    expect(lockReason({}, view({ role: "technician", locks: { yara: lockOf("module_not_licensed", "expired") } }))).toBeNull();
  });
  it("kapalı modül kendi parçalarını da kapatır, öteki modüllere dokunmaz", () => {
    const v = view({ locks: { "klinik-goruntu": lockOf("module_not_licensed", "clinic_not_licensed") } });
    expect(EVERY.filter((a) => !a.permission && lockReason(a, v))).toEqual([{ module: "klinik-goruntu" }, { part: "thermal" }, { part: "reticulocytes" }, { part: "cat_organ" }, { part: "segmentation" }]);
    expect(lockReason({ part: "thermal" }, v)).toEqual({ code: "module_not_licensed", reason: "clinic_not_licensed", until: null, module: "klinik-goruntu", part: "thermal", permission: null });
    // Sunucu parçayı ayrıca yazmadıysa modülün kilidi yeter.
    expect(lockReason({ part: "thermal" }, { ...v, partLocks: {} })!.reason).toBe("clinic_not_licensed");
  });
  it("kapalı parça yalnız kendini kapatır", () => {
    const v = view({ partLocks: { thermal: lockOf("part_not_licensed", "user_not_granted") } });
    expect(EVERY.filter((a) => a.module || a.part).filter((a) => lockReason(a, v))).toEqual([{ part: "thermal" }]);
  });
  it("sıra: giriş ve klinik rolden, rol modülden önce söylenir", () => {
    const ask: LockAsk = { part: "thermal", permission: "analysis.run" };
    const code = (o: Parameters<typeof accessBody>[0]) => lockReason(ask, view({ role: "technician", ...o }))!.code;
    const all = (c: string) => Object.fromEntries(MODULE_IDS.map((m) => [m, lockOf(c)]));
    expect(code({ locks: all("sign_in_required") })).toBe("sign_in_required");
    expect(code({ locks: all("clinic_inactive") })).toBe("clinic_inactive");
    expect(code({ locks: { "klinik-goruntu": lockOf("module_not_licensed", "expired") } })).toBe("forbidden");
    expect(lockReason(ask, view({ locks: { "klinik-goruntu": lockOf("module_not_licensed", "expired") } }))!.code).toBe("module_not_licensed");
  });
  it("izin reddinin nedeni: giriş yoksa giriş, klinik kapalıysa klinik, yoksa rol", () => {
    const code = (o: Parameters<typeof accessBody>[0]) => lockReason({ permission: "patient.write" }, view({ role: "technician", ...o }))!.code;
    expect(code({ signed_in: false })).toBe("sign_in_required");
    expect(code({ clinic: { name: "K", active: false } })).toBe("clinic_inactive");
    expect(code({})).toBe("forbidden");
    expect(code({ clinic: null })).toBe("forbidden");
  });
});

describe("cümle", () => {
  const licensed = (reason: string | null, until: string | null = null, o = {}) => view({ locks: { yara: lockOf("module_not_licensed", reason, until) }, ...o });
  it.each<[string, LockAsk, AccessInfo, string]>([
    ["klinikte yok", { module: "yara" }, licensed("clinic_not_licensed"), "Yara kapanma analizi kliniğinizde yok. Klinik yöneticinizle görüşün."],
    ["klinikte yok (yönetici)", { module: "yara" }, licensed("clinic_not_licensed", null, { role: "clinic_admin" }), "Yara kapanma analizi kliniğinizde yok. Eklenmesi için destek ekibimize yazın."],
    ["kliniği yok", { module: "yara" }, licensed("clinic_not_licensed", null, { clinic: null, role: null }), "Hesabınız bir kliniğe bağlı değil. Klinik yöneticinizden sizi ekibine çağırmasını isteyin."],
    ["size verilmemiş", { module: "yara" }, licensed("user_not_granted"), "Yara kapanma analizi kliniğinizde var, size açılmamış. Klinik yöneticinizden açmasını isteyin."],
    ["süresi bitti", { module: "yara" }, licensed("expired", "2026-12-01"), "Yara kapanma analizi: kullanım süresi 01.12.2026 günü bitti. Uzatılması için klinik yöneticinizle görüşün."],
    ["süresi bitti, gün bilinmiyor", { module: "yara" }, licensed("expired"), "Yara kapanma analizi: kullanım süresi bitti. Uzatılması için klinik yöneticinizle görüşün."],
    ["okunamadı", { module: "yara" }, licensed("unknown", null, { source: "none", clinic: null }), "Kullanım hakkınız okunamadı. İnternete bağlanıp yeniden deneyin."],
    ["tanınmayan neden", { module: "yara" }, licensed("yeni"), "Kullanım hakkınız okunamadı. İnternete bağlanıp yeniden deneyin."],
    ["parça kendi adıyla", { part: "thermal" }, view({ partLocks: { thermal: lockOf("part_not_licensed", "user_not_granted") } }), "Termal kliniğinizde var, size açılmamış. Klinik yöneticinizden açmasını isteyin."],
    ["modülü kapalı parça modülün adıyla", { part: "cell_scratch" }, licensed("clinic_not_licensed"), "Yara kapanma analizi kliniğinizde yok. Klinik yöneticinizle görüşün."],
    ["rol, açık olduğu roller", { permission: "record.delete" }, view({ role: "technician" }), "Klinikteki rolünüz bu işlemi kapsamıyor. Bu işlem şu rollere açık: Klinik yöneticisi, Veteriner."],
    ["rol, liste bilinmiyor", { permission: "record.delete" }, view({ role: "technician", rolesInCatalog: false }), "Klinikteki rolünüz bu işlemi kapsamıyor. Gerekiyorsa klinik yöneticinizden rolünüzü değiştirmesini isteyin."],
    ["rolü olmayan", { permission: "record.delete" }, view({ role: "technician", clinic: null }), "Hesabınız bir kliniğe bağlı değil. Klinik yöneticinizden sizi ekibine çağırmasını isteyin."],
    ["giriş", { permission: "record.delete" }, view({ role: "technician", signed_in: false }), "Bu işlem için giriş yapmanız gerekiyor. Ayarlar’daki Çıkış Yap’a basıp yeniden giriş yapın."],
    ["klinik kapalı", { permission: "record.delete" }, view({ role: "technician", clinic: { name: "K", active: false } }), "Klinik hesabınız kapalı. Klinik yöneticinizle görüşün."],
  ])("%s", (_name, ask, v, sentence) => {
    expect(say(ask, v)).toBe(sentence);
    const en = say(ask, v, "en");
    expect(en).not.toBe(sentence);
    expect(en).not.toMatch(/module\.|\{\{|[ğışİ]/);
  });
  it("hiçbir dilde fiyat ya da satış sözü yok", () => {
    for (const lang of ["tr", "en"]) {
      const all = Object.values(i18n.getResource(lang, "translation", "module.lock") as Record<string, string>).join(" ");
      expect(all).not.toMatch(/₺|satın|fiyat|ücret|buy|purchase|price|upgrade|paket/i);
    }
  });
  it("istek reddi (hak bilgisi elde değilken): yalnız reddin kendisinden", () => {
    const refusal: AccessRefusal = { code: "forbidden", reason: null, until: null, module: null, part: null, permission: "record.delete" };
    expect(lockText(tr, refusal, null)).toBe("Klinikteki rolünüz bu işlemi kapsamıyor. Gerekiyorsa klinik yöneticinizden rolünüzü değiştirmesini isteyin.");
    expect(lockText(tr, { ...refusal, permission: null }, view())).toMatch(/^Klinikteki rolünüz/);
    expect(lockText(tr, { ...refusal, code: "module_not_licensed", reason: "clinic_not_licensed" }, null)).toBe("Bu bölüm kliniğinizde yok. Klinik yöneticinizle görüşün.");
  });
});

it("KRİTİK: izin kişiye özel kapatıldıysa «şu rollere açık» denmez (kişinin rolü zaten listede)", () => {
  const v = view({ role: "veterinarian", permissions: ["patient.write"], denied: ["record.delete"] });
  expect(say({ permission: "record.delete" }, v)).toBe("Bu işlem hesabınızda size özel olarak kapatılmış. Klinik yöneticinizle görüşün.");
  expect(say({ permission: "record.delete" }, v, "en")).toBe("This action has been turned off for your account specifically. Talk to your clinic administrator.");
});

it("eski sonuçlar yalnız parça ve rol kilidinde açık kalır", () => {
  const base = { reason: null, until: null, module: null, part: null, permission: null };
  expect((["sign_in_required", "clinic_inactive", "forbidden", "module_not_licensed", "part_not_licensed"] as const).filter((code) => readOnlyLock({ ...base, code }))).toEqual(["forbidden", "part_not_licensed"]);
});
