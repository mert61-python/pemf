// Author: mertaygn, cglrgrkn
/** useModule: kilit kapalıyken hep açık; bilgi geç gelince yeniden hesaplanır; bilgide olmayan modül açık kalır. */
import React from "react";
import { act, renderHook } from "@testing-library/react-native";
import { MODULE_IDS, type ModuleId } from "@/config/moduleCatalog";
import { ModuleLocksContext, useModule, type ModuleLock } from "@/hooks/useModule";

type Locks = Partial<Record<ModuleId, ModuleLock>> | null;
const LOCK: ModuleLock = { code: "module_not_licensed", reason: "expired", until: "2026-10-01" };

it.each(MODULE_IDS)("sağlayıcı yokken (2.4.5) %s açık", (id) => {
  expect(renderHook(() => useModule(id)).result.current).toEqual({ open: true, lock: null });
});

it("geç gelen bilgi: önce açık, gelince yalnız adı geçen modül kapanır, geri gidince yeniden açılır", () => {
  let publish: (l: Locks) => void = () => {};
  function Provider({ children }: { children: React.ReactNode }) {
    const [locks, setLocks] = React.useState<Locks>(null);
    publish = setLocks;
    return <ModuleLocksContext.Provider value={locks}>{children}</ModuleLocksContext.Provider>;
  }
  const { result } = renderHook(() => ({ yara: useModule("yara"), bobrek: useModule("bobrek") }), { wrapper: Provider });
  expect(result.current.yara.open).toBe(true);
  act(() => publish({ yara: LOCK }));
  expect(result.current).toEqual({ yara: { open: false, lock: LOCK }, bobrek: { open: true, lock: null } });
  act(() => publish({}));
  expect(result.current.yara).toEqual({ open: true, lock: null });
});
