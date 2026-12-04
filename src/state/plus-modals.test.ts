import { afterEach, describe, expect, it, vi } from "vitest";
import { isPlusModalOpen, registerPlusModal, resetPlusModalsForTest, subscribePlusModals } from "./plus-modals";

afterEach(() => resetPlusModalsForTest());

describe("plus modal registry", () => {
  it("is open while any dialog is registered", () => {
    const closeJournal = registerPlusModal("journal");
    const closeOverview = registerPlusModal("overview");
    closeJournal();
    expect(isPlusModalOpen()).toBe(true);
    closeOverview();
    expect(isPlusModalOpen()).toBe(false);
  });

  it("tells listeners when it opens and closes, once per change", () => {
    const listener = vi.fn();
    const off = subscribePlusModals(listener);
    const close = registerPlusModal("map-note");
    close();
    close();
    expect(listener).toHaveBeenCalledTimes(2);
    off();
  });
});
