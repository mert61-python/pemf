// Author: mertaygn, cglrgrkn
/**
 * DA-48 — bir dosyayı telefonun kendi görüntüleyicisinde açan yerel modülün JavaScript yüzü (Android).
 *
 * Neden yerel modül: `Linking.openURL` okuma iznini (`FLAG_GRANT_READ_URI_PERMISSION`) vermez, görüntüleyici `content://` adresini
 * okuyamaz; `expo-intent-launcher`ın SDK 56 için kararlı sürümü yoktur (bkz. `ApkInstallerModule.kt`).
 * `requireOptionalNativeModule`: modül yoksa (web, iOS, eski APK) `null` → çağıran yalnız paylaşımı sunar.
 */
import { requireOptionalNativeModule } from "expo-modules-core";
import { Platform } from "react-native";

interface FileOpenerNative {
  open(contentUri: string, mimeType: string): Promise<boolean>;
}

const native = Platform.OS === "android" ? requireOptionalNativeModule<FileOpenerNative>("FileOpener") : null;

export const canOpenFiles = (): boolean => native !== null;

/** `content://` adresini türüne uygun uygulamada açar; açan uygulama yoksa ya da açılamazsa `false`. */
export async function openFile(contentUri: string, mimeType: string): Promise<boolean> {
  try {
    return native ? await native.open(contentUri, mimeType) : false;
  } catch {
    return false;
  }
}
