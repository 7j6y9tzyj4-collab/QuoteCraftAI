import {supabaseAdmin} from "@/lib/supabaseAdmin";
import {resolveMode,paramsFor,type GeoDomain,type GeoMode,type GeoParams,type ModeRow} from "@/lib/geo-core";

// Server glue for the GPS 2.0 core (lib/geo-core): settings and best-effort diagnostics.
// Everything here fails SAFE: a missing table/column or a read error turns the new logic off,
// and a failed diagnostics write never affects the real shift handling.

export type GeoSetup={mode:GeoMode;params:GeoParams;shadowOuter:boolean;domain:GeoDomain};

/** Mode and parameters for one person (worker link token, or the owner) in one domain.
 *  No settings row → "shadow" (test mode). Settings unreadable (e.g. table not migrated yet) → "off". */
export async function geoSetup(userId:string,person:string|null,domain:GeoDomain="renovation"):Promise<GeoSetup>{
  const env=process.env.GEO_V2_MODE;
  let rows:ModeRow[]=[];let readOk=true;let shadowOuter=false;
  try{
    const {data,error}=await supabaseAdmin.from("geo_settings").select("domain,person,gps_mode,shadow_outer").eq("user_id",userId);
    if(error)readOk=false;else rows=(data||[]) as ModeRow[];
    const dom=(rows as {domain?:unknown;person?:unknown;shadow_outer?:unknown}[]).find(r=>r.domain===domain&&(r.person==null||r.person===""));
    const me=person?(rows as {domain?:unknown;person?:unknown;shadow_outer?:unknown}[]).find(r=>r.domain===domain&&r.person===person):undefined;
    shadowOuter=(me?.shadow_outer??dom?.shadow_outer)===true;
  }catch{readOk=false}
  const mode=readOk?resolveMode({rows,domain,person,envOverride:env,fallback:"shadow"}):"off";
  return {mode,params:paramsFor(domain),shadowOuter,domain};
}

/** Write new-logic diagnostics for one event. Separate from the GPS-0 write so a missing column never loses the GPS-0 data. */
export async function writeV2(token:string,eid:string,fields:Record<string,string|number|null>):Promise<void>{
  if(!Object.keys(fields).length)return;
  try{await supabaseAdmin.from("worker_geo_events").update(fields).eq("token",token).eq("eid",eid)}catch{}
}

