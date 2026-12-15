// Stage C: unit factors, exact by definition (1 in = 0.0254 m). Inches stay the canonical unit inside the engine;
// these convert at the edge only (Q7: imperial and metric, independent of the language).
export const IN_PER_FT = 12;
export const SQIN_PER_SQFT = 144;
export const CUIN_PER_CUFT = 1728;
export const M_PER_IN = 0.0254;
export const SQM_PER_SQIN = 0.00064516;
export const CUM_PER_CUIN = 0.000016387064;

export const toFt = (inches: number) => inches / IN_PER_FT;
export const toM = (inches: number) => inches * M_PER_IN;
export const toSqFt = (sqin: number) => sqin / SQIN_PER_SQFT;
export const toSqM = (sqin: number) => sqin * SQM_PER_SQIN;
export const toCuFt = (cuin: number) => cuin / CUIN_PER_CUFT;
export const toCuM = (cuin: number) => cuin * CUM_PER_CUIN;
