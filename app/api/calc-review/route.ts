import OpenAI from "openai";
import {aiGuard} from "@/lib/aiGuard";
import {getLessons,lessonsPrompt} from "@/lib/lessons";
import {sanitizeText} from "@/lib/aiSanitize";
import {SYSTEM,reviewData} from "@/lib/calcReview";
import {NextRequest,NextResponse} from "next/server";

export const runtime="nodejs";
export const maxDuration=60;

export async function POST(req:NextRequest){
  const _ai=await aiGuard(req,"calc-review",0.006);if(!_ai.ok)return _ai.res;
  try{
    if(!process.env.OPENAI_API_KEY)return NextResponse.json({error:"OPENAI_API_KEY is not configured."},{status:503});
    const b=await req.json();
    const en=b?.lang==="en";
    const data=reviewData(b);
    if(!data.lines.length)return NextResponse.json({items:[]});
    const client=new OpenAI({apiKey:process.env.OPENAI_API_KEY});
    const rulesText=sanitizeText(lessonsPrompt(await getLessons(_ai.userId,30),"review"),[String(b?.client||"")]);
    const c=await client.chat.completions.create({
      model:process.env.OPENAI_REVIEW_MODEL||process.env.OPENAI_MODEL||"gpt-4.1-mini",temperature:0,
      messages:[{role:"system",content:en?SYSTEM.replace(/in Ukrainian/g,"in English").replace(/short Ukrainian instruction/g,"short English instruction"):SYSTEM},...(rulesText?[{role:"system" as const,content:rulesText}]:[]),{role:"user",content:JSON.stringify(data)}],
      response_format:{type:"json_schema",json_schema:{name:"review",strict:true,schema:{type:"object",additionalProperties:false,properties:{
        items:{type:"array",items:{type:"object",additionalProperties:false,properties:{kind:{type:"string",enum:["missing_scope","quantity_mismatch","sequence","reminder"]},level:{type:"string",enum:["high","medium"]},line:{type:"string"},text:{type:"string"},fix:{type:"string"}},required:["kind","level","line","text","fix"]}}
      },required:["items"]}}}
    });
    return NextResponse.json(JSON.parse(c.choices[0]?.message?.content||'{"items":[]}'));
  }catch(e){return NextResponse.json({error:e instanceof Error?e.message:"Server error"},{status:500})}
}
