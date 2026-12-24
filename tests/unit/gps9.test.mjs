// GPS-9: departures delivered without opening the app — the real phone code against the real worker-geo route.
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
const root=fileURLToPath(new URL("../..",import.meta.url));
const env={...process.env,TSX_TSCONFIG_PATH:"tests/mobile/tsconfig.json",NEXT_PUBLIC_SUPABASE_URL:"http://localhost",SUPABASE_SERVICE_ROLE_KEY:"test",NODE_NO_WARNINGS:"1"};
for(const f of ["tests/mobile/gps9_device.run.mjs","tests/mobile/gps9_latency.run.mjs"])
  process.stdout.write(execFileSync(process.execPath,["--import","tsx",f],{cwd:root,env,encoding:"utf8"}));
