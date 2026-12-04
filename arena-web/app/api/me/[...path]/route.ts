import {cookies} from "next/headers";import {NextRequest,NextResponse} from "next/server";
const base=process.env.NEXT_PUBLIC_API_BASE??"http://localhost:8000/v1";
async function forward(req:NextRequest,ctx:{params:Promise<{path:string[]}>}){const token=(await cookies()).get("arena_session")?.value;if(!token)return NextResponse.json({error:{code:"unauthorized",message:"Sign in first"}},{status:401});const {path}=await ctx.params;const body=req.method==="GET"?undefined:await req.text();const res=await fetch(`${base}/me/${path.join("/")}${req.nextUrl.search}`,{method:req.method,headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json"},body});return NextResponse.json(await res.json(),{status:res.status})}
export const GET=forward;export const POST=forward;
