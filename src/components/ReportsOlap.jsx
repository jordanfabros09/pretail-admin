import { useMemo, useState } from "react";
import Card, { CardHeader } from "./ui/Card";
import Button from "./ui/Button";
import { Spinner, ErrorState } from "./ui/States";
import { isCompletedTransaction } from "../lib/monthlySales";
import { money, num } from "../lib/format";
import { toCsv, downloadCsv } from "../lib/csv";

const levels = ["Year", "Quarter", "Month"];
const names = { organization_1: "Electronics", organization_2: "Clothing", organization_3: "Furniture" };
const formatter = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit" });
export function salesMonth(value) {
  const raw = String(value ?? "");
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw.slice(0,7);
  const date = new Date(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw) ? raw : raw + "+08:00");
  if (!Number.isFinite(date.getTime())) return "";
  const parts = formatter.formatToParts(date);
  return parts.find(p=>p.type==="year").value+"-"+parts.find(p=>p.type==="month").value;
}
export function aggregateSales(records, level, measure) {
  const cells = new Map();
  for (const r of records) {
    const period = level==="Year" ? r.month.slice(0,4) : level==="Quarter" ? r.month.slice(0,4)+" Q"+Math.ceil(Number(r.month.slice(5))/3) : r.month;
    const key = JSON.stringify([r.org,period]);
    const cell = cells.get(key) || {sum:0,missing:false};
    if (measure==="count") cell.sum++;
    else if (Number.isFinite(r.amount)) cell.sum+=r.amount;
    else cell.missing=true;
    cells.set(key,cell);
  }
  return cells;
}
export function normalizeSales(rows) {
  return (rows || []).filter(r=>isCompletedTransaction(r.status)).map(r=>({
    org:r.organization_name || names[r.source] || r.organization_id || "Unknown organization",
    month:salesMonth(r.transaction_date),
    amount:Number(r.total_amount ?? r.total ?? NaN)
  })).filter(r=>/^\d{4}-(0[1-9]|1[0-2])$/.test(r.month));
}
export default function ReportsOlap({history,from,to,months,setMonths}) {
  const [level,setLevel]=useState("Year");
  const [org,setOrg]=useState("all");
  const [year,setYear]=useState("all");
  const [measure,setMeasure]=useState("revenue");
  const [pivot,setPivot]=useState(false);
  const records=useMemo(()=>normalizeSales(history.data?.data),[history.data]);
  const organizations=[...new Set(records.map(r=>r.org))].sort();
  const years=[...new Set(records.map(r=>r.month.slice(0,4)))].sort();
  const selected=records.filter(r=>(org==="all"||r.org===org)&&(year==="all"||r.month.startsWith(year+"-")));
  const cells=aggregateSales(selected,level,measure);
  const periods=[...new Set([...cells.keys()].map(k=>JSON.parse(k)[1]))].sort();
  const groups=organizations.filter(o=>org==="all"||o===org);
  const value=(o,p)=>{const c=cells.get(JSON.stringify([o,p]));return !c||c.missing?null:c.sum;};
  const rows=pivot?periods:groups, columns=pivot?groups:periods;
  const display=v=>v==null?"—":measure==="count"?num(v):money(v);
  const total=measure==="count"?selected.length:selected.every(r=>Number.isFinite(r.amount))?selected.reduce((s,r)=>s+r.amount,0):null;
  const exportRows=()=>downloadCsv("olap-sales.csv",toCsv(rows,[{header:pivot?"Period":"Organization",value:r=>r},...columns.map(c=>({header:c,value:r=>value(pivot?c:r,pivot?r:c)??"Unavailable"}))]));
  const selectClass="w-full rounded-lg border border-line bg-surface p-2 text-ink";
  const field=(label,val,change,options)=><label className="text-ink-muted">{label}<select className={selectClass} value={val} onChange={e=>change(e.target.value)}>{options.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>;
  if(history.error)return <ErrorState message={history.error} onRetry={history.reload}/>;
  return <Card className="flex flex-col gap-4 p-5">
    <CardHeader title="OLAP Analytics" subtitle={"Completed sales · "+from+" to "+to} action={<Button onClick={exportRows} disabled={history.loading||!selected.length}>Export OLAP CSV</Button>}/>
    {!!history.data?.warnings?.length && <p role="alert" className="text-warning">Partial source coverage: {history.data.warnings.join(" · ")}</p>}
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
      {field("History",String(months),v=>{setMonths(Number(v));setYear("all");},[["12","1 year"],["36","3 years"],["60","5 years"]])}
      {field("Organization",org,setOrg,[["all","All organizations"],...organizations.map(o=>[o,o])])}
      {field("Year",year,setYear,[["all","All years"],...years.map(y=>[y,y])])}
      {field("Time grouping",level,setLevel,levels.map(l=>[l,l]))}
      {field("Measure",measure,setMeasure,[["revenue","Sales revenue"],["count","Transactions"]])}
    </div>
    <div className="flex flex-wrap gap-2">
      <Button disabled={level==="Year"} onClick={()=>setLevel(levels[levels.indexOf(level)-1])}>Roll-up</Button>
      <Button disabled={level==="Month"} onClick={()=>setLevel(levels[levels.indexOf(level)+1])}>Drill-down</Button>
      <Button onClick={()=>setPivot(!pivot)}>Pivot</Button>
      <Button onClick={()=>{setOrg("all");setYear("all");setLevel("Year");setMeasure("revenue");setPivot(false);}}>Reset</Button>
    </div>
    <p className="text-ink-muted text-xs">Slice by organization or year; combine filters to dice. Roll-up and drill-down change time grouping. A dash means no observed records or unavailable amounts. Refreshes every minute while this tab is open.</p>
    {history.loading?<Spinner label="Loading sales history…" />:!selected.length?<p className="text-ink-muted">No completed sales match the selected filters.</p>:<>
      <div className="rounded-lg bg-surface p-3"><p className="text-ink-muted text-xs">Selected {measure==="count"?"transactions":"revenue"}</p><b className="text-ink text-xl">{display(total)}</b></div>
      <div className="overflow-x-auto"><table className="w-full text-sm text-ink"><thead><tr><th className="p-3 text-left">{pivot?"Period":"Organization"}</th>{columns.map(c=><th key={c} className="p-3 text-right whitespace-nowrap">{c}</th>)}</tr></thead><tbody>{rows.map(r=><tr key={r} className="border-t border-line"><th className="p-3 text-left whitespace-nowrap">{r}</th>{columns.map(c=><td key={c} className="p-3 text-right whitespace-nowrap tabular-nums">{display(value(pivot?c:r,pivot?r:c))}</td>)}</tr>)}</tbody></table></div>
    </>}
  </Card>;
}
