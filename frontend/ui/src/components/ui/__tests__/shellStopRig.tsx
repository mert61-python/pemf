// Author: mertaygn, cglrgrkn
/**
 * ORTAK TEST APARATI — pencere testleri kabuğu çizmez; web'de pencerenin ACİL DURDUR'u kabuğun yüzen çubuğudur (GK6 YENİ-A10). Bu bileşen
 * kabuğun kuralını uygular: ekranın kendi düğmesi varken gizli, pencere açılınca görünür, yeri pencereye bildirilir. Kabuğun GERÇEK bağlantısı
 * `AppShell.GK6.stopOverEveryWindow.web.test.tsx`'te ölçülür.
 */
import { useState, useEffect } from "react";
import { GlobalEmergencyStop } from "@/components/ui/GlobalEmergencyStop";
import { setShellStopSpace, useTopWindow } from "@/components/ui/openWindows";

export const SHELL_GAP = 12;
export function ShellStop() {
  const covered = useTopWindow() !== null;
  const [height, setHeight] = useState(0);
  useEffect(() => {
    setShellStopSpace(height > 0 ? height + SHELL_GAP : 0);
    return () => setShellStopSpace(0);
  }, [height]);
  return <GlobalEmergencyStop gizle={!covered} onYukseklik={setHeight} />;
}
