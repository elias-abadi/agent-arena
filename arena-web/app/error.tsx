"use client";
import { ErrorState } from "@/components/ui";
export default function Error({reset}:{error:Error;reset:()=>void}){return <div className="container-shell py-24"><ErrorState>Could not reach the Arena API. <button onClick={reset} className="ml-3 underline">Retry</button></ErrorState></div>}
