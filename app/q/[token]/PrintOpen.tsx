"use client";
import {useEffect} from "react";

/** Printing or "Save as PDF": open every collapsed section of the page first, then put them back as they were. */
export default function PrintOpen(){
  useEffect(()=>{
    let opened:HTMLDetailsElement[]=[];
    const before=()=>{opened=Array.from(document.querySelectorAll<HTMLDetailsElement>("main.shared details:not([open])"));opened.forEach(d=>{d.open=true})};
    const after=()=>{opened.forEach(d=>{d.open=false});opened=[]};
    window.addEventListener("beforeprint",before);window.addEventListener("afterprint",after);
    return()=>{window.removeEventListener("beforeprint",before);window.removeEventListener("afterprint",after)};
  },[]);
  return null;
}
