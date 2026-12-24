import { requireOptionalNativeModule } from "expo";

// GPS-9: iOS background time (beginBackgroundTask) and the real build number. Missing on Android and in older builds → no-op.
export type BgRecord = { id: string; label: string; began: number; ended: number; reason: string };
type QcBg = {
  buildNumber(): string;
  begin(label: string): string | null;
  end(id: string, reason: string): void;
  isHeld(id: string): boolean;
  history(): string;
};
const mod = requireOptionalNativeModule<QcBg>("QcBg");

export const buildNumber = (): string => { try { return String(mod?.buildNumber() || ""); } catch { return ""; } };

export type BgHold = { id: string | null; held(): boolean; end(reason: "done" | "error"): void };
/** Every call is a separate hold: ending one never ends another. end() is safe to call twice. Never throws. */
export function holdBackground(label: string): BgHold {
  let id: string | null = null;
  try { id = mod?.begin(label) ?? null; } catch { id = null; }
  return {
    id,
    held: () => { try { return !!id && !!mod?.isHeld(id); } catch { return false; } },
    end: reason => { try { if (id) mod?.end(id, reason); } catch { /* iOS ends it at the expiration */ } },
  };
}
/** how the last holds ended (kept by the native side, survives the process) */
export function bgHistory(): BgRecord[] { try { const x = JSON.parse(mod?.history() || "[]"); return Array.isArray(x) ? (x as BgRecord[]) : []; } catch { return []; } }
