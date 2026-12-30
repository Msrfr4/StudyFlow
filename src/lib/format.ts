import { languageLocale, storedLanguage, translateText } from "../engine/i18n.js";

export function localDateKey(date = new Date()): string {
  const year=date.getFullYear();const month=String(date.getMonth()+1).padStart(2,"0");const day=String(date.getDate()).padStart(2,"0");
  return `${year}-${month}-${day}`;
}
export function formatDate(value?:string|null, options:Intl.DateTimeFormatOptions={month:"short",day:"numeric"}):string{
  if(!value)return storedLanguage()==="ar"?translateText("No date"):"No date";
  const date=/^\d{4}-\d{2}-\d{2}$/.test(value)?new Date(`${value}T12:00:00`):new Date(value);
  if(Number.isNaN(date.getTime()))return storedLanguage()==="ar"?translateText("No date"):"No date";
  return new Intl.DateTimeFormat(languageLocale(storedLanguage()),options).format(date);
}
export function formatTime(value?:string|null):string{
  if(!value)return "";const date=new Date(value);if(Number.isNaN(date.getTime()))return value;
  return new Intl.DateTimeFormat(languageLocale(storedLanguage()),{hour:"numeric",minute:"2-digit"}).format(date);
}
export function formatDuration(minutes:number):string{
  const safe=Math.max(0,Math.round(minutes));const h=Math.floor(safe/60);const m=safe%60;
  const ar=storedLanguage()==="ar";if(h&&m)return ar?`${h} س ${m} د`:`${h}h ${m}m`;if(h)return ar?`${h} س`:`${h}h`;return ar?`${m} د`:`${m}m`;
}
export function formatClock(seconds:number):string{
  const s=Math.max(0,Math.floor(seconds));const h=Math.floor(s/3600);const m=Math.floor((s%3600)/60);const r=s%60;
  return h?`${String(h).padStart(2,"0")}:${String(m).padStart(2,"0")}:${String(r).padStart(2,"0")}`:`${String(m).padStart(2,"0")}:${String(r).padStart(2,"0")}`;
}
export function daysUntil(value:string):number{
  const due=new Date(value);const now=new Date();due.setHours(0,0,0,0);now.setHours(0,0,0,0);return Math.ceil((due.getTime()-now.getTime())/86400000);
}
