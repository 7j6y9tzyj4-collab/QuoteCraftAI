// GPS-1: the real phone code (mobile/geo.ts + geoStore.ts on SQLite) against the real worker-geo route.
// Separate processes: native modules and the database are replaced through tests/mobile/tsconfig.json.
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
const root=fileURLToPath(new URL("../..",import.meta.url));
const env={...process.env,TSX_TSCONFIG_PATH:"tests/mobile/tsconfig.json",NEXT_PUBLIC_SUPABASE_URL:"http://localhost",SUPABASE_SERVICE_ROLE_KEY:"test",NODE_NO_WARNINGS:"1"};
for(const f of ["tests/mobile/gps1_device.run.mjs","tests/mobile/gps1_legacy_orphan.run.mjs","tests/mobile/gps1_legacy_bind_error.run.mjs","tests/mobile/gps1_store_upgrade.run.mjs","tests/mobile/gps7b_owner.run.mjs"])
  process.stdout.write(execFileSync(process.execPath,["--import","tsx",f],{cwd:root,env,encoding:"utf8"}));
