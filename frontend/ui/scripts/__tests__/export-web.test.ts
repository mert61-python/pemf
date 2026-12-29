/**
 * GK6 YENİ-A1 · scripts/export-web.js — web çıktısı ortak Metro önbelleğini KULLANMAZ ve SİLMEZ.
 *  - expo'ya verilen geçici klasör (TEMP / TMP / TMPDIR) yeni ve boştur; ortak geçici klasörün kendisi değildir.
 *  - iş bitince (başarısızlıkta da) o klasör silinir; ortak `metro-cache` klasörüne dokunulmaz.
 *  - expo'nun çıkış kodu aynen döner; başlatılamazsa 1 döner ve nedeni yazılır (sessiz "başarılı" yok).
 * GERÇEK: betiğin kendisi + dosya sistemi. SAHTE: child_process.spawnSync, process.exit.
 */
import childProcess from "child_process";
import fs from "fs";
import os from "os";
import path from "path";

type Cagri = { komut: string; arg: string[]; env: NodeJS.ProcessEnv; bos: boolean };
let ortak: string;
let cagri: Cagri | null;
let hata: jest.SpyInstance;

beforeEach(() => {
  ortak = fs.mkdtempSync(path.join(os.tmpdir(), "yeni-a1-"));
  fs.mkdirSync(path.join(ortak, "metro-cache"));
  fs.writeFileSync(path.join(ortak, "metro-cache", "eski"), "2.4.3");
  jest.spyOn(os, "tmpdir").mockReturnValue(ortak);
  jest.spyOn(process, "exit").mockImplementation(((k?: number) => { throw new Error(`exit:${k}`); }) as never);
  hata = jest.spyOn(console, "error").mockImplementation(() => undefined);
  cagri = null;
});
afterEach(() => {
  jest.restoreAllMocks();
  fs.rmSync(ortak, { recursive: true, force: true });
});

const kos = (sonuc: { status: number | null; error?: Error }) => {
  jest.spyOn(childProcess, "spawnSync").mockImplementation(((komut: string, arg: string[], sec: { env: NodeJS.ProcessEnv }) => {
    const d = sec.env.TEMP as string;
    cagri = { komut, arg, env: sec.env, bos: fs.existsSync(d) && fs.readdirSync(d).length === 0 };
    fs.mkdirSync(path.join(d, "metro-cache"));
    return sonuc;
  }) as never);
  jest.isolateModules(() => { require("../export-web.js"); });
};

it("expo yeni ve boş bir geçici klasörle koşar; ortak önbellek ne okunur ne silinir", () => {
  expect(() => kos({ status: 0 })).toThrow("exit:0");
  const c = cagri!;
  expect(c.komut).toBe(process.execPath);
  expect(c.arg[0].replace(/\\/g, "/")).toMatch(/node_modules\/expo\/bin\/cli$/);
  expect(c.arg.slice(1, 4)).toEqual(["export", "--platform", "web"]);
  expect(c.arg).not.toContain("--clear");
  expect(c.bos).toBe(true);
  expect(path.dirname(c.env.TEMP!)).toBe(ortak);
  expect([c.env.TMP, c.env.TMPDIR]).toEqual([c.env.TEMP, c.env.TEMP]);
  expect(c.env.PATH ?? c.env.Path).toBe(process.env.PATH ?? process.env.Path);
  expect(fs.readdirSync(ortak)).toEqual(["metro-cache"]);
  expect(fs.readFileSync(path.join(ortak, "metro-cache", "eski"), "utf8")).toBe("2.4.3");
});

it("expo başarısızsa çıkış kodu aynen döner ve geçici klasör yine silinir", () => {
  expect(() => kos({ status: 7 })).toThrow("exit:7");
  expect(fs.readdirSync(ortak)).toEqual(["metro-cache"]);
  expect(hata).not.toHaveBeenCalled();
});

it("expo başlatılamazsa nedeni yazılır, çıkış 1", () => {
  expect(() => kos({ status: null, error: new Error("ENOENT") })).toThrow("exit:1");
  expect(String(hata.mock.calls[0][0])).toContain("ENOENT");
});
