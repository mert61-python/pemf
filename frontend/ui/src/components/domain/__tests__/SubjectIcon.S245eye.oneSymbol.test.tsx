// Author: mertaygn, cglrgrkn
/** 2.4.5 göz PC 25, TEL 19: araştırmada aynı örnek listede pati, seçim listesinde deney şişesiyle duruyordu. İki simge de aynı örneği aynı çizer. */
import { render } from "@testing-library/react-native";
import { FlaskConical, Grid3x3, Microscope, PawPrint, Target } from "lucide-react-native";
import React from "react";
import { SampleIcon, SpeciesIcon } from "@/components/domain/SubjectIcon";
import { setActiveProfile } from "@/services/activeProfile";

const drawn = (el: React.ReactElement) => {
  const u = render(el);
  const found = Object.entries({ FlaskConical, Grid3x3, Microscope, PawPrint, Target }).filter(([, I]) => u.UNSAFE_queryAllByType(I as never).length > 0).map(([name]) => name);
  u.unmount();
  return found;
};

it.each([["Petri", "Grid3x3"], ["Fantom", "Target"], ["Doku", "Microscope"], ["Hücre kültürü", "FlaskConical"], ["", "FlaskConical"]])(
  "KRİTİK: araştırmada «%s» iki yerde de aynı simge", (species, symbol) => {
    const clear = setActiveProfile("researcher");
    expect([drawn(<SpeciesIcon species={species} />), drawn(<SampleIcon hint={species} />)]).toEqual([[symbol], [symbol]]);
    clear();
  });

it("KARŞIT: klinikte ve hayvan sahibinde bilinmeyen tür pati kalır", () => {
  for (const profile of ["veterinarian", "pet_owner", null]) {
    const clear = setActiveProfile(profile);
    expect(drawn(<SpeciesIcon species="Tavşan" />)).toEqual(["PawPrint"]);
    clear();
  }
});
