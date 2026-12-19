// expo-sqlite double on node:sqlite (in-memory), same async API subset as used by mobile/geoStore.ts
import {DatabaseSync} from "node:sqlite";
const open=new Map<string,DatabaseSync>();
export function __reset(){for(const d of open.values())d.close();open.clear()}
const norm=(p:unknown[])=>p.map(v=>typeof v==="boolean"?(v?1:0):v===undefined?null:v) as any[];
class Db{
  constructor(private d:DatabaseSync){}
  async execAsync(sql:string){this.d.exec(sql)}
  async runAsync(sql:string,...p:unknown[]){const r=this.d.prepare(sql).run(...norm(p));return {lastInsertRowId:Number(r.lastInsertRowid),changes:Number(r.changes)}}
  async getAllAsync<T>(sql:string,...p:unknown[]):Promise<T[]>{return this.d.prepare(sql).all(...norm(p)) as T[]}
  async getFirstAsync<T>(sql:string,...p:unknown[]):Promise<T|null>{return (this.d.prepare(sql).get(...norm(p)) as T)??null}
  private chain:Promise<void>=Promise.resolve();
  async withExclusiveTransactionAsync(fn:(tx:Db)=>Promise<void>){
    const run=async()=>{this.d.exec("BEGIN IMMEDIATE");try{await fn(this);this.d.exec("COMMIT")}catch(e){this.d.exec("ROLLBACK");throw e}};
    const p=this.chain.then(run,run);this.chain=p.catch(()=>{});return p;
  }
}
export async function openDatabaseAsync(name:string){let d=open.get(name);if(!d){d=new DatabaseSync(":memory:");open.set(name,d)}return new Db(d)}
export type SQLiteDatabase=Db;
