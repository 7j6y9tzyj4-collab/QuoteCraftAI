// Регіон за ZIP: штат → відносний коефіцієнт вартості робіт. Базовий прайс програми — під Чикаго (Illinois).
// Джерело факторів: зведена таблиця relative construction costs by state (national = 1.00), грубі орієнтири.
export const STATE_COST:Record<string,[string,number]>={
  AL:["Alabama",0.88],AK:["Alaska",1.25],AZ:["Arizona",0.86],AR:["Arkansas",0.80],CA:["California",1.15],CO:["Colorado",0.91],CT:["Connecticut",1.18],DE:["Delaware",1.05],
  DC:["Washington, D.C.",1.02],FL:["Florida",0.85],GA:["Georgia",0.88],HI:["Hawaii",1.20],ID:["Idaho",0.88],IL:["Illinois",1.10],IN:["Indiana",0.90],IA:["Iowa",0.97],
  KS:["Kansas",0.90],KY:["Kentucky",0.87],LA:["Louisiana",0.82],ME:["Maine",0.86],MD:["Maryland",0.93],MA:["Massachusetts",1.18],MI:["Michigan",1.03],MN:["Minnesota",1.06],
  MS:["Mississippi",0.80],MO:["Missouri",0.95],MT:["Montana",0.91],NE:["Nebraska",0.88],NV:["Nevada",0.95],NH:["New Hampshire",0.93],NJ:["New Jersey",1.11],NM:["New Mexico",0.88],
  NY:["New York",1.18],NC:["North Carolina",0.80],ND:["North Dakota",0.92],OH:["Ohio",0.92],OK:["Oklahoma",0.83],OR:["Oregon",1.08],PA:["Pennsylvania",0.96],RI:["Rhode Island",1.07],
  SC:["South Carolina",0.86],SD:["South Dakota",0.89],TN:["Tennessee",0.85],TX:["Texas",0.82],UT:["Utah",0.89],VT:["Vermont",0.85],VA:["Virginia",0.85],WA:["Washington",1.05],
  WV:["West Virginia",0.93],WI:["Wisconsin",0.99],WY:["Wyoming",0.90],
};
export const BASE_STATE="IL";
// перші 3 цифри ZIP → штат
const R:[number,number,string][]=[[10,27,"MA"],[28,29,"RI"],[30,38,"NH"],[39,49,"ME"],[50,54,"VT"],[55,55,"MA"],[56,59,"VT"],[60,69,"CT"],[70,89,"NJ"],[100,149,"NY"],[150,196,"PA"],[197,199,"DE"],
  [200,200,"DC"],[201,201,"VA"],[202,205,"DC"],[206,219,"MD"],[220,246,"VA"],[247,268,"WV"],[270,289,"NC"],[290,299,"SC"],[300,319,"GA"],[320,349,"FL"],[350,369,"AL"],[370,385,"TN"],
  [386,397,"MS"],[398,399,"GA"],[400,427,"KY"],[430,459,"OH"],[460,479,"IN"],[480,499,"MI"],[500,528,"IA"],[530,549,"WI"],[550,567,"MN"],[570,577,"SD"],[580,588,"ND"],[590,599,"MT"],
  [600,629,"IL"],[630,658,"MO"],[660,679,"KS"],[680,693,"NE"],[700,714,"LA"],[716,729,"AR"],[730,732,"OK"],[733,733,"TX"],[734,749,"OK"],[750,799,"TX"],[800,816,"CO"],[820,831,"WY"],
  [832,838,"ID"],[840,847,"UT"],[850,865,"AZ"],[870,884,"NM"],[885,885,"TX"],[889,898,"NV"],[900,961,"CA"],[967,968,"HI"],[970,979,"OR"],[980,994,"WA"],[995,999,"AK"]];
export function zipState(zip:string):string|null{const z=String(zip||"").replace(/\D/g,"");if(z.length<3)return null;const p=Number(z.slice(0,3));const r=R.find(([a,b])=>p>=a&&p<=b);return r?r[2]:null}
/** коефіцієнт відносно базового прайсу (Чикаго/Illinois = 1) */
export function regionFactor(st:string|null):number{if(!st||!STATE_COST[st])return 1;return Math.round(STATE_COST[st][1]/STATE_COST[BASE_STATE][1]*100)/100}
export const roundRate=(x:number)=>x>=20?Math.round(x):Math.round(x*4)/4;
