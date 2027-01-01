/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/** GK6 YENİ-9: react-native-web'in duyuru işlevi boştur → tarayıcıda gizli canlı bölgeye yazılır. */
jest.mock("react-native", () => jest.requireActual("react-native-web"));

import { ANNOUNCE_DELAY_MS, ANNOUNCE_KEEP_MS, announce } from "@/utils/announce";

const regions = () => [...document.querySelectorAll<HTMLElement>('[role="status"]')];
beforeEach(() => { jest.useFakeTimers(); document.body.innerHTML = ""; });
afterEach(() => jest.useRealTimers());

it("KRİTİK: bölge metinden ÖNCE sayfadadır (okuyucu ancak değişeni söyler), metin sonra yazılır; ekranda yer kaplamaz", () => {
  announce("Seans başladı");
  expect(regions().map((r) => [r.getAttribute("aria-live"), r.textContent])).toEqual([["polite", ""]]);
  expect([regions()[0].style.position, regions()[0].style.width, regions()[0].style.overflow]).toEqual(["absolute", "1px", "hidden"]);
  jest.advanceTimersByTime(ANNOUNCE_DELAY_MS);
  expect(regions()[0].textContent).toBe("Seans başladı");
});

it("aynı metin ikinci kez de söylenir (bölge boşalıp yeniden dolar); bölge tektir", () => {
  announce("Seans başladı");
  jest.advanceTimersByTime(ANNOUNCE_DELAY_MS);
  announce("Seans başladı");
  expect(regions().map((r) => r.textContent)).toEqual([""]);
  jest.advanceTimersByTime(ANNOUNCE_DELAY_MS);
  expect(regions().map((r) => r.textContent)).toEqual(["Seans başladı"]);
});

it("KRİTİK: söylenen metin sayfada kalmaz (önceki hastanın adı okuyucuya yeniden okunmasın); yeni duyuru eskisinin süresiyle silinmez", () => {
  announce("Pamuk için seans başladı");
  jest.advanceTimersByTime(ANNOUNCE_KEEP_MS - 1000);
  announce("Boncuk için seans başladı");
  jest.advanceTimersByTime(ANNOUNCE_DELAY_MS + ANNOUNCE_KEEP_MS - 1);
  expect(regions()[0].textContent).toBe("Boncuk için seans başladı");
  jest.advanceTimersByTime(1);
  expect(regions()[0].textContent).toBe("");
});

it("art arda iki duyuruda son metin kalır", () => {
  announce("Birinci");
  announce("İkinci");
  jest.advanceTimersByTime(ANNOUNCE_DELAY_MS);
  expect(regions().map((r) => r.textContent)).toEqual(["İkinci"]);
});
