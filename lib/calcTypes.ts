import type {Unit} from "./types";

export type CalcDifficulty="basic"|"standard"|"difficult";

export type CalcTask={
  id:string;
  category:string;
  name:string;
  unit:Unit;
  laborRate:number;
  materialRate:number;
  finishRate?:number;
  suppliesPct:number;
  suppliesFixed:number;
  minPrice:number;
  difficultyMultipliers:{basic:number;standard:number;difficult:number};
  lowMult:number;
  highMult:number;
  notes:string;
  source:string;
};

export type CalcItem={
  id:string;
  taskId:string;
  name:string;
  category:string;
  unit:Unit;
  quantity:number;
  difficulty:CalcDifficulty;
  laborRate:number;
  materialRate:number;
  finishRate?:number;
  suppliesPct:number;
  suppliesFixed:number;
  minPrice:number;
  difficultyMultipliers:{basic:number;standard:number;difficult:number};
  lowMult:number;
  highMult:number;
  notes:string;
  note?:string;
  confidence?:number;
  /** опційна позиція: показується окремо, в загальну суму не входить */
  optional?:boolean;
  /** ставку праці введено вручну в цьому рядку (прайс не змінюється) */
  laborOwn?:boolean;
  /** оздоблення змінене вручну в цьому рядку */
  finishOwn?:boolean;
  /** Good/Better/Best: у яких варіантах є цей рядок (0,1,2); нема — у всіх */
  tiers?:number[];
};

export type CalcTotals={
  labor:number;
  materials:number;
  supplies:number;
  finish:number;
  lineTotal:number;
  low:number;
  high:number;
};

export type CalcDraft={/** id явно вибраного клієнта */clientId?:string;
  /** id збереженого естімейту калькулятора (якщо збережений) */
  savedId?:string;
  shareToken?:string;
  /** copy group: id of the estimate the chain of copies started from (a copy of a copy inherits it). Kept in the saved
   *  JSON, never edited; lets price history count copies once even after a rename or the deletion of the original. */
  copyOf?:string;
  /** planned crew hours (people × days × hours a day), owner-only; old estimates have none */
  hoursPlan?:import("./laborPlan").HoursPlan;
  items:CalcItem[];
  client:string;
  project:string;
  locationMultiplier:number;
  notes:string;
  discountType?:"percent"|"amount";
  discountValue?:number;
  includeFinish?:boolean;
  /** депозит, % від суми */
  depositPct?:number;
  /** плата за закупівлю й доставку матеріалів, % від матеріалів (нові естімейти — 15; старі — нема) */
  matFeePct?:number;
  /** підтверджені приблизні розміри з фото — естімейт попередній */
  measurementNotes?:string;
  /** три варіанти Good / Better / Best */
  tiers?:import("./tiers").Tiers;
};

/** збережений естімейт з калькулятора */
export type SavedCalc=CalcDraft&{id:string;updatedAt:string;total:number;/** незмінний id клієнта */clientId?:string};

export type CalcAIItem={
  taskId:string;
  description:string;
  quantity:number;
  unit:Unit;
  difficulty:CalcDifficulty;
  note:string|null;
  confidence:number;
  /** ціна праці, яку власник назвав у тексті */
  statedPrice?:number|null;
  statedPriceType?:"per_unit"|"total"|null;
  /** робота входить у суму, названу для іншого рядка — праця 0 */
  includedInStated?:boolean;
  /** власник сказав «optional / if needed / якщо клієнт захоче» */
  optional?:boolean|null;
};
