// Author: mertaygn, cglrgrkn
/**
 * Y812 (2.4.5) — Simülasyon sayfasından gelen iletinin süzgeci (`services/studioBridge.ts`). Sözleşme: yalnız adı geçen işler tanınır;
 * Elmer yollarının hepsi `/simulation/` altındadır (CİHAZA KOMUT YOLU YOK); ölçüler sınır içinde, hesap kimliği 32 onaltılık; dosya
 * adından yol çıkmaz; saklanan yalnız iki kayıt; açılan yalnız listedeki bilimsel kaynaklar.
 */
import * as fs from "fs";
import * as path from "path";
import {
  STORED_LIMIT,
  STUDIO_KEYS,
  STUDIO_LINKS,
  catShape,
  catSize,
  studioFile,
  studioRefusal,
  studioReply,
  studioRequest,
} from "@/services/studioBridge";

const ask = (o: unknown) => studioRequest(JSON.stringify(o));
const elmer = (extra: object) => ask({ tur: "pemf.studio.elmer", no: 3, ...extra });
const SIZE = { length: 300, height: 160, coil: "reference" };
const SHAPE = { scale: [1.1, 1.3, 1.2], shift: [16, 0] };
const ID = "0123456789abcdef0123456789abcdef";
const STUDIO = path.resolve(__dirname, "../../../../dema-simulator/src");

describe("Elmer işleri", () => {
  it("KRİTİK: her iş sabit bir /simulation/ yoluna gider", () => {
    const calls = [
      elmer({ is: "durum" }), elmer({ is: "indir" }), elmer({ is: "indirmeIptal" }), elmer({ is: "kaldir" }),
      elmer({ is: "hesapla", olcu: SIZE }), elmer({ is: "hesaplaKedi", bicim: SHAPE }), elmer({ is: "hesap", id: ID }), elmer({ is: "sonuc", id: ID }), elmer({ is: "hesapIptal", id: ID }),
    ].map((r) => (r?.kind === "elmer" ? [r.no, r.call.method, r.call.path, r.call.body] : null));
    expect(calls).toEqual([
      [3, "GET", "/simulation/elmer", undefined],
      [3, "POST", "/simulation/elmer/download", undefined],
      [3, "DELETE", "/simulation/elmer/download", undefined],
      [3, "DELETE", "/simulation/elmer", undefined],
      [3, "POST", "/simulation/cat-runs", SIZE],
      [3, "POST", "/simulation/own-cat-runs", SHAPE],
      [3, "GET", `/simulation/cat-runs/${ID}`, undefined],
      [3, "GET", `/simulation/cat-runs/${ID}/result`, undefined],
      [3, "DELETE", `/simulation/cat-runs/${ID}`, undefined],
    ]);
  });

  it("KRİTİK: komut, başka yol ya da bozuk kimlik geçmez", () => {
    for (const raw of [
      { is: "/hardware/command" }, { is: "constructor" }, { is: "toString" }, {}, { is: "hesap", id: "../../hardware/command" },
      { is: "sonuc", id: ID.toUpperCase() }, { is: "hesapIptal", id: `${ID}/x` }, { is: "hesap" },
    ]) expect(elmer(raw)).toBeNull();
    for (const raw of [
      { tur: "pemf.studio.elmer", is: "durum" }, // sıra numarası yok: yanıt verilemez
      { tur: "pemf.studio.elmer", is: "durum", no: 0 },
      { tur: "pemf.studio.elmer", is: "durum", no: 1.5 },
      { tur: "pemf.ikiz.komut", no: 1, bobin: 1, duty: 50 },
      { tur: "pemf.studio.komut", no: 1 },
      null, 5, "metin", [1],
    ]) expect(ask(raw)).toBeNull();
    expect(studioRequest("{bozuk")).toBeNull();
    expect(studioRequest(undefined)).toBeNull();
  });

  it("ölçüler sınır içinde kalır; sınır dışı ölçü reddedilir, fazladan alan sunucuya gitmez", () => {
    for (const ok of [
      SIZE, { ...SIZE, length: 150, height: 60 }, { ...SIZE, length: 600, height: 300, coil: "ring-200" },
      { ...SIZE, width: 50 }, { ...SIZE, width: 300 },
    ]) expect(catSize(ok)).toEqual(ok);
    expect(catSize({ ...SIZE, width: null })).toEqual(SIZE);
    expect(catSize({ ...SIZE, hasta: "Pamuk", duty: 100 })).toEqual(SIZE);
    for (const bad of [
      { ...SIZE, length: 149 }, { ...SIZE, length: 601 }, { ...SIZE, height: 59 }, { ...SIZE, height: 301 }, { ...SIZE, width: 49 },
      { ...SIZE, width: 301 }, { ...SIZE, length: "300" }, { ...SIZE, coil: "cw-ft-50" }, { ...SIZE, length: undefined }, null, "x",
    ]) expect(catSize(bad)).toBeNull();
    expect(elmer({ is: "hesapla", olcu: { ...SIZE, length: 9000 } })).toEqual({ kind: "refused", no: 3, why: "size" });
    expect(elmer({ is: "hesapla" })).toEqual({ kind: "refused", no: 3, why: "size" });
  });

  it("ölçüsü yazılan kedinin biçimi: sunucununkiyle aynı sınırlar; fazladan alan sunucuya gitmez (Y848)", () => {
    for (const ok of [SHAPE, { scale: [0.5, 0.4, 0.4], shift: [-150, -150] }, { scale: [1.4, 1.9, 1.9], shift: [150, 150] }]) expect(catShape(ok)).toEqual(ok);
    expect(catShape({ ...SHAPE, hasta: "Pamuk", duty: 100 })).toEqual(SHAPE);
    for (const bad of [
      { ...SHAPE, scale: [0.49, 1, 1] }, { ...SHAPE, scale: [1, 1.91, 1] }, { ...SHAPE, scale: [1, 1, 0.39] }, { ...SHAPE, scale: [1, 1] },
      { ...SHAPE, scale: [1, 1, "1"] }, { ...SHAPE, scale: "111" }, { ...SHAPE, shift: [0, 151] }, { ...SHAPE, shift: [0, null] }, { scale: SHAPE.scale }, null, [SHAPE],
    ]) expect(catShape(bad)).toBeNull();
    expect(elmer({ is: "hesaplaKedi", bicim: { ...SHAPE, scale: [2, 1, 1] } })).toEqual({ kind: "refused", no: 3, why: "shape" });
    const server = fs.readFileSync(path.resolve(__dirname, "../../../../../backend/server/src/pemf_backend/simulation/own_cat.py"), "utf8");
    expect(server).toContain("SCALE_LIMITS = ((0.5, 1.4), (0.4, 1.9), (0.4, 1.9))");
    expect(server).toContain("SHIFT_LIMIT = 150.0");
  });
});

describe("dosya", () => {
  const file = { ad: "harita.png", mime: "image/png", kodlama: "base64", veri: "AAAA" };

  it("adından yol, sürücü ve gizli dosya çıkmaz; uzantı türün uzantısıdır", () => {
    const name = (ad: string, mime = "image/png") => studioFile({ ...file, ad, mime })?.name;
    expect(name("harita.png")).toBe("harita.png");
    expect(name("Şekil 1.PNG")).toBe("Şekil_1.PNG");
    expect(name("..\\..\\C:\\Windows/x.png")).toBe("C_Windows_x.png");
    expect(name("tablo.exe", "text/csv")).toBe("tablo.exe.csv");
    expect(name("...")).toBe("pemf-dema-studio.png");
    expect(name("a%2e%2e#b\u0000.json", "application/json")).toBe("a_2e_2e_b_.json");
    expect(name(`${"u".repeat(400)}.png`)).toHaveLength(120);
  });

  it("yalnız PNG, CSV, JSON; bozuk ya da çok büyük dosya reddedilir ve sayfa yanıt alır", () => {
    expect(ask({ tur: "pemf.studio.dosya", no: 7, ...file })).toEqual({ kind: "file", no: 7, file: { name: "harita.png", mime: "image/png", base64: true, data: "AAAA" } });
    expect(studioFile({ ...file, mime: "text/csv", kodlama: "metin", ad: "t.csv", veri: "a;b" })).toEqual({ name: "t.csv", mime: "text/csv", base64: false, data: "a;b" });
    for (const bad of [{ mime: "text/html" }, { mime: "constructor" }, { kodlama: "utf16" }, { ad: 5 }, { mime: 5 }, { veri: null }, { veri: "A".repeat(40_000_001) }]) {
      expect(studioFile({ ...file, ...bad })).toBeNull();
    }
    expect(ask({ tur: "pemf.studio.dosya", no: 7, ...file, mime: "text/html" })).toEqual({ kind: "refused", no: 7, why: "file" });
    expect(ask({ tur: "pemf.studio.dosya", ...file })).toBeNull();
  });
});

describe("saklanan kayıt, bağlantı, sayfa boyu, parmak", () => {
  it("yalnız iki kayıt yazılır, boyu sınırlıdır; okumada ad verilmez", () => {
    expect(ask({ tur: "pemf.studio.depo", is: "oku", no: 1 })).toEqual({ kind: "read", no: 1 });
    expect(ask({ tur: "pemf.studio.depo", is: "oku" })).toBeNull();
    for (const key of STUDIO_KEYS) expect(ask({ tur: "pemf.studio.depo", is: "yaz", anahtar: key, deger: "[]" })).toEqual({ kind: "write", key, value: "[]" });
    for (const bad of [{ anahtar: "pemf-token", deger: "x" }, { anahtar: STUDIO_KEYS[0], deger: 5 }, { anahtar: STUDIO_KEYS[0], deger: "x".repeat(STORED_LIMIT + 1) }]) {
      expect(ask({ tur: "pemf.studio.depo", is: "yaz", ...bad })).toBeNull();
    }
    expect(ask({ tur: "pemf.studio.depo", is: "sil", anahtar: STUDIO_KEYS[0], deger: "" })).toBeNull();
  });

  it("KRİTİK: sayfa adres veremez, yalnız listedeki kaynağın adını söyler; liste sayfanınkiyle aynıdır", () => {
    expect(ask({ tur: "pemf.studio.baglanti", kimlik: "morphosource" })).toEqual({ kind: "link", id: "morphosource" });
    for (const id of ["https://kotu.example", "constructor", "", undefined]) expect(ask({ tur: "pemf.studio.baglanti", kimlik: id })).toBeNull();
    expect(STUDIO_LINKS).toEqual(JSON.parse(fs.readFileSync(path.join(STUDIO, "links.json"), "utf8")));
    expect(Object.values(STUDIO_LINKS).join(" ")).not.toMatch(/github|wa\.me|whatsapp/i);
  });

  it("sayfa boyu aralık içindeyse geçer; parmak yalnız `true` ile tutar", () => {
    expect(ask({ tur: "pemf.studio.sayfa", yukseklik: 1500 })).toEqual({ kind: "page", height: 1500, toTop: false, show: null });
    expect(ask({ tur: "pemf.studio.sayfa", yukseklik: 1500, basa: true })).toEqual({ kind: "page", height: 1500, toTop: true, show: null });
    for (const h of [239, 12001, "1500", null]) expect(ask({ tur: "pemf.studio.sayfa", yukseklik: h })).toBeNull();
    expect(ask({ tur: "pemf.studio.dokunus", tut: true })).toEqual({ kind: "hold", held: true });
    expect(ask({ tur: "pemf.studio.dokunus", tut: 1 })).toEqual({ kind: "hold", held: false });
  });

  it("gösterilecek bölüm yalnız sayfanın içindeyse geçer; boyu yine uygulanır", () => {
    expect(ask({ tur: "pemf.studio.sayfa", yukseklik: 1500, yer: 900, boy: 48 })).toMatchObject({ height: 1500, show: { top: 900, height: 48 } });
    for (const bad of [{ yer: -1, boy: 48 }, { yer: 12001, boy: 48 }, { yer: "900", boy: 48 }, { yer: 900 }, { yer: 900, boy: null }]) {
      expect(ask({ tur: "pemf.studio.sayfa", yukseklik: 1500, ...bad })).toEqual({ kind: "page", height: 1500, toTop: false, show: null });
    }
  });

  it("sayfanın yeri: yalnız `true` iç sayfadır", () => {
    expect([true, false, 1, undefined].map((ic) => ask({ tur: "pemf.studio.konum", ic }))).toEqual([true, false, false, false].map((inner) => ({ kind: "place", inner })));
  });

  it("yanıt iletileri isteğin numarasını taşır", () => {
    expect(JSON.parse(studioReply(4, { a: 1 }))).toEqual({ tur: "pemf.studio.yanit", no: 4, tamam: true, veri: { a: 1 } });
    expect(JSON.parse(studioRefusal(4, "yok", "Metin"))).toEqual({ tur: "pemf.studio.yanit", no: 4, tamam: false, kod: "yok", ileti: "Metin" });
  });
});
