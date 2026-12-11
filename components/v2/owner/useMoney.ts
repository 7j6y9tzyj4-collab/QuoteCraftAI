"use client";
import { useSyncExternalStore } from "react";
import { moneyStore } from "@/lib/v2/moneyStore";

/** The owner's project money for this visit; re-renders when any screen changes it. */
export function useMoney() {
  return useSyncExternalStore(moneyStore.subscribe, moneyStore.snapshot, moneyStore.snapshot);
}
