"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { PhotoUrlStore, type PhotoItem } from "@/lib/v2/photoUrls";

// React wrapper around PhotoUrlStore: previews survive later additions; URLs are revoked on remove / clear / unmount.
export function usePhotoUrls(max = 12) {
  const ref = useRef<PhotoUrlStore | null>(null);
  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const store = useCallback(() => (ref.current ??= new PhotoUrlStore({ create: f => URL.createObjectURL(f), revoke: u => URL.revokeObjectURL(u) }, max)), [max]);
  useEffect(() => () => { ref.current?.dispose(); ref.current = null; }, []);
  const add = useCallback((files: FileList | File[] | null) => { const n = store().add(Array.from(files || [])); setPhotos(store().list()); return n; }, [store]);
  const remove = useCallback((id: string) => { store().remove(id); setPhotos(store().list()); }, [store]);
  const clear = useCallback(() => { store().clear(); setPhotos([]); }, [store]);
  return { photos, add, remove, clear };
}
