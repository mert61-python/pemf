// Author: mertaygn, cglrgrkn
import React, { createContext, useContext, useState, useCallback, useEffect, useMemo, useRef, useSyncExternalStore, ReactNode } from 'react';
import { AudienceProvider } from '@/context/AudienceContext';
import { setProfilBasligi } from '@/services/apiClient';
import { onInstalledModesChange, soleInstalledMode } from '@/services/installedProfiles';

export type UserMode = 'pet_owner' | 'veterinarian' | 'researcher' | null;

interface UserModeContextType {
  userMode: UserMode;
  setUserMode: (mode: UserMode) => void;
  isExpert: boolean;       // Veteriner Hekim (klinik + seans + kedi modelleri)
  // Araştırma Modu (klinik kanser araştırma analizleri). 2026-08-06 sahip kararı: bu profil ARTIK
  // cihaz ekranlarına da erişir (kontrol/sensör/rapor/simülasyon) — eski "cihaz YOK" notu geçersiz.
  // Rota erişiminin TEK KAYNAĞI config/access.ts'tir; bu bayrak yalnız AI Hub bölüşümü/etiket içindir.
  isResearcher: boolean;
  hasAiHub: boolean;       // modüler AI Hub erişimi (vet ‖ researcher); pet_owner basit ekran görür
  /** Y791: bilgisayarda tek bölüm kurulu (geçilecek profil yok). Liste sonradan değişince bunu okuyan ekranlar yeniden çizilir. */
  soleProfile: boolean;
}

const UserModeContext = createContext<UserModeContextType | undefined>(undefined);

export const UserModeProvider = ({ children }: { children: ReactNode }) => {
  // Profil seçimi BİLİNÇLİ olarak KALICI DEĞİL: her açılışta userMode=null ile başlar →
  // MainRouter WelcomeScreen'i (profil seçimi) hem mobilde hem webte HER SEFERİNDE gösterir.
  // (Eskiden AsyncStorage 'pemf_user_mode'a kaydedilip açılışta restore ediliyordu → kaldırıldı.)
  // Tek istisna Y791: bilgisayarda tek bölüm kuruluysa o profil (aşağıda).
  const [userMode, setUserModeState] = useState<UserMode>(null);

  // Yalnız oturum-içi state; hiçbir kalıcı depolamaya (AsyncStorage/localStorage) YAZILMAZ.
  // DÜŞÜK fix: setUserMode'u useCallback + value'yu useMemo ile sabitle → gereksiz tüketici-render önle.
  // SG.G1 / G2: etkin profil isteklere `X-PEMF-Profil` olarak gider (backend kayıtları profile göre ayırır). Başlık EŞZAMANLI
  // güncellenir — profil seçildikten hemen sonra açılan ekranın ilk isteği de doğru profille gider (efekt beklenmez).
  const dropTitle = useRef<(() => void) | undefined>(undefined);
  const setUserMode = useCallback((mode: UserMode) => {
    dropTitle.current = setProfilBasligi(mode);
    setUserModeState(mode);
  }, []);
  // Y791: tek bölüm kuruluysa profil ÇİZİMDEN ÖNCE verilir → seçim ekranı bir an bile görünmez, ilk istek doğru profille gider. Liste sonradan
  // gelirse yeniden bakılır; ikinci bölüm eklenirse açık ekran değişmez, seçim ekranı sonraki açılışta gelir.
  const sole = useSyncExternalStore(onInstalledModesChange, soleInstalledMode);
  if (!userMode && sole) setUserMode(sole);
  // Sağlayıcı kalkınca (çıkış / test) KENDİ yazdığı başlık da kalkar — sonraki istek eski profili taşımasın.
  useEffect(() => () => dropTitle.current?.(), []);

  const isExpert = userMode === 'veterinarian';
  const isResearcher = userMode === 'researcher';
  const hasAiHub = isExpert || isResearcher;

  const value = useMemo(
    () => ({ userMode, setUserMode, isExpert, isResearcher, hasAiHub, soleProfile: sole !== null }),
    [userMode, setUserMode, isExpert, isResearcher, hasAiHub, sole],
  );

  return (
    <UserModeContext.Provider value={value}>
      <AudienceProvider value={userMode === 'pet_owner'}>{children}</AudienceProvider>
    </UserModeContext.Provider>
  );
};

export const useUserMode = () => {
  const context = useContext(UserModeContext);
  if (context === undefined) {
    throw new Error('useUserMode must be used within a UserModeProvider');
  }
  return context;
};
