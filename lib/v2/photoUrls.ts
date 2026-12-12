// Object-URL lifecycle for photo previews (AI Estimate photos, worker receipts).
// Each URL is revoked exactly once: when its photo is removed, when the list is cleared, or when the screen closes.
// Adding more photos never touches the URLs that are already shown.
export type UrlApi = { create(file: Blob): string; revoke(url: string): void };
export type PhotoItem = { id: string; url: string; name: string };

export class PhotoUrlStore {
  private items: PhotoItem[] = [];
  private seq = 0;
  private closed = false;
  constructor(private api: UrlApi, private max = 12) {}
  list(): PhotoItem[] { return [...this.items]; }
  get size() { return this.items.length; }
  // Returns how many files were added (the rest did not fit under the limit or the store is closed).
  add(files: readonly Blob[]): number {
    if (this.closed) return 0;
    const room = Math.max(0, this.max - this.items.length);
    const take = files.slice(0, room);
    for (const f of take) this.items.push({ id: `ph${++this.seq}`, url: this.api.create(f), name: (f as { name?: string }).name || "" });
    return take.length;
  }
  remove(id: string): boolean {
    const i = this.items.findIndex(x => x.id === id);
    if (i < 0) return false;
    const [gone] = this.items.splice(i, 1);
    this.api.revoke(gone!.url);
    return true;
  }
  clear(): void { for (const x of this.items) this.api.revoke(x.url); this.items = []; }
  // Screen closed: release everything and refuse later additions (a late file-picker result must not leak a URL).
  dispose(): void { this.clear(); this.closed = true; }
}
