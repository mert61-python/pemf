// Author: mertaygn, cglrgrkn
import { createContext, useContext, type ReactNode } from "react";

const OpenPicker = createContext<ReactNode>(null);

/** `PatientGate pickerInContent` açık hasta listesini içeriğe bununla verir. */
export const PatientPickerProvider = OpenPicker.Provider;

/** Açık hasta listesinin içerikteki yeri: Seans ekranında ACİL DURDUR'un ALTI (tasarım s. 21) — liste onu ne örter ne iter. */
export function PatientPickerOutlet() {
  return <>{useContext(OpenPicker)}</>;
}
