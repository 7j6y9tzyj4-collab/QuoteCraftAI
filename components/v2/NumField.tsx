"use client";
import { useEffect, useState } from "react";
import { draftShows, parseDraft } from "@/lib/v2/numDraft";

// Decimal input that does not fight the keyboard: the typed text is kept as it is, the parent gets a number whenever
// the text is one, and the text is tidied up only when the field loses focus.
export default function NumField({ value, onValue, ...rest }: { value: number; onValue: (n: number) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type">) {
  const [text, setText] = useState(String(value));
  useEffect(() => { setText(cur => (draftShows(cur, value) ? cur : String(value))); }, [value]);   // value changed from outside
  return <input {...rest} inputMode="decimal" value={text}
    onChange={e => { setText(e.target.value); const n = parseDraft(e.target.value); if (n !== null) onValue(n); }}
    onBlur={e => { setText(String(value)); rest.onBlur?.(e); }} />;
}
