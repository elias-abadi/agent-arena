import {NextRequest,NextResponse} from "next/server";
const base=process.env.NEXT_PUBLIC_API_BASE??"http://localhost:8000/v1";
export async function POST(req:NextRequest){const body=await req.json();const res=await fetch(`${base}/sandbox`,{method:"POST",headers:{"Content-Type":"application/json","X-Forwarded-For":req.headers.get("x-forwarded-for")??"web"},body:JSON.stringify(body)});return NextResponse.json(await res.json(),{status:res.status})}
