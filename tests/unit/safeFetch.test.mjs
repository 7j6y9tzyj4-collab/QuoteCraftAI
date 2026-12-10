// node --experimental-strip-types tests/unit/safeFetch.test.mjs  (runs offline: only checks rejections)
import assert from "node:assert/strict";
const {assertPublicUrl}=await import("../../lib/safeFetch.ts");
const bad=["http://example.com/a.png","https://127.0.0.1/x","https://[::1]/x","https://localhost/x","https://169.254.169.254/latest/meta-data","https://user:pw@example.com/","https://example.com:8443/x","https://10.0.0.5/","https://printer.local/"];
for(const u of bad){await assert.rejects(()=>assertPublicUrl(u),undefined,u)}
await assert.rejects(()=>assertPublicUrl("https://evil.com/x.ics",/(^|\.)google\.com$/),undefined,"allow-list");
console.log(`safeFetch: ${bad.length+1} rejection cases passed`);
