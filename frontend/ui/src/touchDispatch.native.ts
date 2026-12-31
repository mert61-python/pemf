// Author: mertaygn, cglrgrkn
/**
 * HASTA GÜVENLİĞİ (2.4.5, Expo 58): ekranda başka bir parmak ya da avuç dururken yapılan basış, basan parmak kalkar kalkmaz sayılır.
 * React Native 0.88 olay dağıtımını değiştirdi: basış ekrandaki SON parmak kalkınca geliyor. ACİL DURDUR gecikiyor, duran parmak kıpırdarsa
 * hiç gelmiyor; «Başlat» ise araya giren durdurmadan SONRA gelebiliyordu. 0.87'ye dek kullanılan dağıtım 0.88.2'de aynen duruyor, RN'in
 * kendi ayarıyla seçilir. Ayar yalnız RN kurulmadan önce değiştirilebilir → `metro.config.js` bu dosyayı ilk sırada çalıştırır.
 * RN paketi bu yolu dışa açmıyor; bu yüzden göreli yol.
 */
const flags = require("../node_modules/react-native/src/private/featureflags/ReactNativeFeatureFlags") as {
  override: (flags: { enableNativeEventTargetEventDispatching: () => boolean }) => void;
};

try {
  flags.override({ enableNativeEventTargetEventDispatching: () => false });
} catch (e) {
  console.error("[touchDispatch] eski dokunuş dağıtımı seçilemedi; başka parmak ekrandayken basış gecikebilir:", e);
}

export {};
