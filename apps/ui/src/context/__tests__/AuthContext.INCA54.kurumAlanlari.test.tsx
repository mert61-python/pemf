// Author: mertaygn, cglrgrkn
/**
 * INC-A-54 (Y699 · ORTA, 2.4.2'de de var) — `toAuthSession` hesap alanlarından `institution` / `department` / `academic_title`'ı session.profile'a
 * KOPYALAMIYORDU. Ayarlar › Hesap düzenlemesi formu session.profile'dan doldurup (`startEditProfile`) TAMAMINI geri yazdığı için
 * (`saveProfile` → `{...pForm}` → `updateProfile` → Supabase `updateUser({ data })` user_metadata'yı BİRLEŞTİRİR) herhangi bir profil
 * düzenlemesinde kayıtlı kurum / bölüm / akademik unvan BOŞ değerle EZİLİYORDU; araştırmada kurum satırı da hiç görünmüyordu.
 * KAPI: (1) üç alan oturuma taşınır · (2) Ayarlar'ın düzenle → kaydet sözleşmesi (alan listesi kaynaktan okunur) kayıtlı kurumu KORUR.
 */
jest.mock("@/services/supabaseAuth", () => ({
  supabaseAuth: { auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })) } },
  getCurrentSession: jest.fn(async () => null),
  signOutUser: jest.fn(async () => undefined),
}));
jest.mock("@/services/desktopSession", () => ({
  isDesktopHost: jest.fn(() => false),
  hydrateFromDesktopSession: jest.fn(async () => false),
  hydrateFromDesktopSessionDetayli: jest.fn(async () => ({ durum: "yok" })),
  clearDesktopSession: jest.fn(async () => undefined),
}));

import fs from "fs";
import path from "path";
import React, { ReactNode } from "react";
import { renderHook, waitFor } from "@testing-library/react-native";
import { getCurrentSession } from "@/services/supabaseAuth";
import { AuthProvider, useAuth } from "@/context/AuthContext";

const mockGetSession = getCurrentSession as jest.Mock;
const META = {
  first_name: "Ada", last_name: "Demir", full_name: "Ada Demir", title: "Dr.",
  institution: "Ankara Üniversitesi", department: "Fizyoloji", academic_title: "Doç. Dr.",
};

const setup = () =>
  renderHook(() => useAuth(), { wrapper: ({ children }: { children: ReactNode }) => <AuthProvider>{children}</AuthProvider> });

/** Ayarlar'ın `startEditProfile` formundaki alan adları — KAYNAKTAN (Ayarlar alan eklerse / çıkarırsa kapı onu izler). */
function ayarlarFormAlanlari(): string[] {
  const kaynak = fs.readFileSync(path.resolve(__dirname, "../../screens/SettingsScreen.tsx"), "utf8");
  const blok = kaynak.split("const startEditProfile")[1]?.split("setEditP(true)")[0] ?? "";
  return [...blok.matchAll(/(\w+): prof\.(\w+) \|\| ""/g)].map((m) => m[1]);
}

beforeEach(() => {
  mockGetSession.mockReset().mockResolvedValue({ access_token: "AT", user: { email: "ada@uni.edu.tr", user_metadata: META } });
});

describe("INC-A-54 — kurum / bölüm / akademik unvan oturuma taşınır, düzenleme onları SİLMEZ", () => {
  it("KRİTİK: session.profile kurum, bölüm ve akademik unvanı taşır", async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.session?.email).toBe("ada@uni.edu.tr"));
    expect(result.current.session?.profile).toMatchObject({
      institution: "Ankara Üniversitesi", department: "Fizyoloji", academic_title: "Doç. Dr.",
    });
  });

  it("KRİTİK: Ayarlar'ın düzenle → kaydet sözleşmesi (yalnız telefon değişir) updateProfile'a kayıtlı kurumu KORUYARAK gider", async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.session?.profile).toBeTruthy());
    const prof = result.current.session!.profile as Record<string, string | undefined>;
    const alanlar = ayarlarFormAlanlari();
    expect(alanlar).toEqual(expect.arrayContaining(["institution", "department", "academic_title"]));
    const pForm = Object.fromEntries(alanlar.map((a) => [a, prof[a] || ""]));
    const meta = { ...pForm, phone: "0555" };
    expect(meta).toMatchObject({ institution: "Ankara Üniversitesi", department: "Fizyoloji", academic_title: "Doç. Dr." });
  });

  it("KARŞIT: metada olmayan alan boş dizgi (undefined değil) — eski davranışla aynı biçim", async () => {
    mockGetSession.mockResolvedValue({ access_token: "AT", user: { email: "v@k.com", user_metadata: { first_name: "V" } } });
    const { result } = setup();
    await waitFor(() => expect(result.current.session?.email).toBe("v@k.com"));
    expect(result.current.session?.profile).toMatchObject({ institution: "", department: "", academic_title: "" });
  });
});
