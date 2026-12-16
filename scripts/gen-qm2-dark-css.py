#!/usr/bin/env python3
"""Generates the inline-colour remap part of app/qm2-dark.css.
Many screens set light colours in inline styles. In the dark theme those exact colours are remapped by matching the
serialised style attribute (the browser writes `background: rgb(r, g, b)`), so no component code has to change.
Usage: python3 scripts/gen-qm2-dark-css.py  (rewrites the block between the GENERATED markers)"""
import re,sys
D="html[data-qm-dark]"
BG={
 "var(--card)":["fff","ffffff","fcfcfd","fcfcff","fffc"],
 "var(--card-2)":["f9fafb","f8fafc","f8faff","eef2f7","f2f2f7","f2f4f7","eaecf0","f4f6f8","f3f5f8","e4e7ec","f5f5f7","e5e5ea","f1f5f9","f3f4f6","fafafa","f7f7f8","f0f0f0","efeff4"],
 "rgba(255,159,10,.18)":["fffaeb","fff7ed","fffcf5","fef0c7","fffbeb","fef3c7","fff4ed"],
 "rgba(48,209,88,.18)":["ecfdf3","f6fef9","d1fadf","f0fdf4","dcfae6"],
 "rgba(255,69,58,.18)":["fff0ee","fef3f2","fee4e2","fff1f0","fef2f2"],
 "rgba(10,132,255,.18)":["eff6ff","eef4ff","eff8ff","f5f8ff","f0f9ff","f5faff","e6f4fe","dbeafe","d1e9ff","e0f2fe","e9efff","e8f0fe","eaf2ff"],
 "rgba(191,90,242,.18)":["f4f3ff","f5f3ff","fdf4ff","ebe9fe"],
}
FG={
 "var(--text)":["101828","1d1d1f","000","000000","111827","1f2937","0f172a","182230"],
 "var(--text-2)":["344054","475467","636366","667085","98a2b3","8e8e93","6b7280","4b5563","6b6b70","374151"],
 "#FF6961":["b42318","c5221f","c93400","d92d20","912018","b91c1c","dc2626"],
 "#FFB340":["b54708","9a5700","93370d","dc6803","b45309","92400e","9a3412","c2410c"],
 "#30D158":["067647","1b7a34","079455","027a48","15803d","166534"],
 "#409CFF":["175cd3","2f6df6","2563eb","1d4ed8","0066cc","0071e3","1570ef","007aff","1e40af"],
 "#BF8BFF":["6941c6","5925dc","7a5af8","6d28d9"],
}
BR={
 "var(--sep)":["d0d5dd","eaecf0","e4e7ec","d1d1d6","f2f4f7","f2f2f7","e5e5ea","e5e7eb","d1d5db"],
 "rgba(48,209,88,.45)":["abefc6","a6f4c5"],
 "rgba(255,159,10,.45)":["fedf89","fec84b","fed7aa","fde68a"],
 "rgba(255,69,58,.45)":["fda29b","fecdca"],
 "rgba(10,132,255,.45)":["b2ccff","c7d7fe","b2ddff","dbe4ff","c7d2fe","bfdbfe"],
 "rgba(191,90,242,.45)":["d9d6fe"],
}
def rgb(h):
    if len(h) in(3,4):h="".join(c*2 for c in h)
    r,g,b=int(h[0:2],16),int(h[2:4],16),int(h[4:6],16)
    if len(h)==8:return f"rgba({r}, {g}, {b}, {round(int(h[6:8],16)/255,3)})".replace("0.8)","0.8)")
    return f"rgb({r}, {g}, {b})"
out=[]
for to,hs in BG.items():
    sel=[f'{D} [style*="background: {rgb(h)}"], {D} [style*="background-color: {rgb(h)}"]' for h in hs]
    out.append(", ".join(sel)+f" {{ background-color: {to} !important; }}")
for to,hs in FG.items():
    sel=[f'{D} [style^="color: {rgb(h)}"], {D} [style*="; color: {rgb(h)}"]' for h in hs]
    out.append(", ".join(sel)+f" {{ color: {to} !important; }}")
for to,hs in BR.items():
    sel=[f'{D} [style*="solid {rgb(h)}"], {D} [style*="dashed {rgb(h)}"], {D} [style*="-color: {rgb(h)}"]' for h in hs]
    out.append(", ".join(sel)+f" {{ border-color: {to} !important; }}")
p="app/qm2-dark.css";s=open(p).read();a="/* GENERATED:BEGIN */";b="/* GENERATED:END */"
s=s[:s.index(a)+len(a)]+"\n"+"\n".join(out)+"\n"+s[s.index(b):];open(p,"w").write(s);print(len(out),"rules")
