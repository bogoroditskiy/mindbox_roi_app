const { useMemo, useRef, useState, useEffect } = React;

// Mindbox — LTV & ROI Calculator v2.31-lite-js (no-logo)
// Упрощённая версия без логотипа и без зависимостей на файлы

// ===== helpers
const clamp01 = x => Math.max(0, Math.min(1, x));
const r1 = n => Math.round(n * 10) / 10;
const fmtInt = n => !isFinite(n) ? "—" : Math.round(n).toLocaleString("ru-RU");
const fmt1 = n => { if (!isFinite(n)) return "—"; const r=r1(n); const i=Math.abs(r-Math.round(r))<1e-9; return r.toLocaleString("ru-RU",{minimumFractionDigits:i?0:1,maximumFractionDigits:i?0:1}); };
const fmtMillions = n => { if (!isFinite(n)) return "—"; const v=n/1_000_000; const d=Math.abs(v)>=10?0:1; return `${v.toLocaleString("ru-RU",{minimumFractionDigits:d,maximumFractionDigits:d})}М`; };
// percentage formatter (missing earlier) — used across UI
const pctFmt = x => !isFinite(x) ? "—" : (()=>{ const r=r1(x*100); const i=Math.abs(r-Math.round(r))<1e-9; return i?`${Math.round(r)}%`:`${r.toFixed(1)}%`; })();

// ===== dependency graph for hover-highlighting
const DEPS = {
  revenue: ['orders','aov'],
  loyalRevenue: ['revenue','loyalShare'],
  grossProfit: ['revenue','margin'],
  ordersAuth: ['orders','authShare'],
  arpuYear: ['freq','aov'],
  arpuMonth: ['arpuYear'],
  ltvRevenue: ['arpuMonth','churnM'],
  ltvProfit: ['ltvRevenue','margin'],
  freq: ['active','ordersAuth'],
  retention12: ['active','customersTotal'],
  churnM: ['retention12'],
  churn12: ['retention12'],
  aovLoyal: ['loyalRevenue','ordersAuth'],
  onlineRevenue: ['revenue','onlineShare'],
  // effect box
  addedRevenue: ['revenue'],
  addedProfit: ['grossProfit'],
  roi: ['addedProfit','implCost','serviceAnnual'],
};
const expandDeps = (key, seen=new Set())=>{ if(!key||seen.has(key)) return seen; seen.add(key); const arr=DEPS[key]||[]; arr.forEach(k=>expandDeps(k,seen)); return seen; };

// ===== inputs
const DEF_INP = {
  currency:"₽", industry:"retail_fashion",
  customersTotal:1_000_000, active:400_000, aov:10_000, margin:0.3,
  ordersTotal:800_000, authOrdersShare:0.65, loyalRevenueShare:0.6,
  licenseCost:5_000_000, implCost:20_000_000,
  conservativeGrowthPct:0.05, mindboxGrowthPct:0.15, customersGrowthPct:0.03,
};

// ===== core math
function deriveKpis(inp){
  const retention12 = inp.customersTotal>0 ? clamp01(inp.active/inp.customersTotal) : 0;
  const churnM = 1 - Math.pow(clamp01(retention12), 1/12);
  const orders = inp.ordersTotal;
  const ordersAuth = Math.round(orders * clamp01(inp.authOrdersShare));
  const freq = ordersAuth>0 ? inp.active/ordersAuth : 0;
  const revenue = orders * inp.aov;
  const loyalRevenue = revenue * clamp01(inp.loyalRevenueShare);
  const aovLoyal = ordersAuth>0 ? (loyalRevenue/ordersAuth) : 0;
  const grossProfit = revenue * clamp01(inp.margin);
  const arpuYear = freq * inp.aov; const arpuMonth = arpuYear/12;
  const ltvRevenue = arpuMonth * (churnM>0 ? 1/churnM : Infinity);
  const ltvProfit = ltvRevenue * inp.margin;
  return { retention12, churn12:1-retention12, churnM, orders, ordersAuth, freq, revenue, loyalRevenue, grossProfit, arpuYear, arpuMonth, ltvRevenue, ltvProfit, aovLoyal, active: inp.active, customersTotal: inp.customersTotal };
}

// ===== uplifts + ROI helpers
function sCurve(g){ const z=[]; for(let i=0;i<12;i++){ const t=i/11; const x=(t-0.5)*6; z.push(1/(1+Math.exp(-x))); } const min=Math.min(...z), mean=z.reduce((a,b)=>a+b,0)/z.length; const B=1/(mean-min), A=-min*B; return z.map(v=>(A+B*v)*g); }
const monthlyUpliftsBAU = g=>sCurve(g), monthlyUpliftsMB = g=>sCurve(g);
function simulateAddedProfitYear(base){ const baseOrdersM=base.ordersTotal/12; const baseProfitPerOrder=base.aov*base.margin; const baseProfitM=baseOrdersM*baseProfitPerOrder; const bau=sCurve(clamp01(base.conservativeGrowthPct)); const mb=sCurve(clamp01(base.mindboxGrowthPct)); return Array.from({length:12},(_,i)=> baseProfitM*(mb[i]-bau[i])); }
function findBreakevenMonth(added, licenseMonthly, impl, horizon=36){ let cum=0; for(let m=1;m<=Math.max(horizon,added.length);m++){ cum+=added[(m-1)%12]; const costs=impl+licenseMonthly*m; if(cum>=costs) return m; } return Infinity; }

// ===== UI atoms
const SectionToggle=({label,on,set})=> (<label className="inline-flex items-center gap-2 text-sm text-slate-600 select-none"><input type="checkbox" className="accent-green-600" checked={on} onChange={e=>set(e.target.checked)} />{label}</label>);
const LabeledSelect=({label,value,onChange,options})=> (
  <label className="text-sm"><div className="text-slate-500 mb-1">{label}</div>
    <select value={value} onChange={e=>onChange(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-green-500 focus:ring-offset-2 focus:ring-offset-white">{options.map(o=> <option key={o.value} value={o.value}>{o.label}</option>)}</select>
  </label>
);
const LabeledNumber=({label,value,onChange,step=1})=> (
  <label className="text-sm"><div className="text-slate-500 mb-1">{label}</div>
    <input type="number" step={step} value={Number.isFinite(value)?value:0} onChange={e=>onChange(parseFloat(e.target.value))} className="w-full rounded-xl border border-slate-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-green-500 focus:ring-offset-2 focus:ring-offset-white" />
  </label>
);
const ArrowIcon=({up})=> (<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-slate-500">{up? <polyline points="18 15 12 9 6 15"/> : <polyline points="6 9 12 15 18 9"/>}</svg>);
const Collapsible=({title,open,onToggle,children})=>{
  const ref=useRef(null); const [mh,setMh]=useState(0);
  useEffect(()=>{ if(ref.current) setMh(ref.current.scrollHeight+8); },[children,open]);
  return (
    <div className="mt-6">
      <button onClick={onToggle} className="w-full inline-flex items-center gap-2 text-slate-900 font-semibold select-none">
        {open? <ArrowIcon up/>:<ArrowIcon/>}
        <span>{title}</span>
      </button>
      <div className="transition-all duration-300 overflow-hidden" style={{maxHeight: open? mh: 0}}>
        <div ref={ref} className="pt-2 pr-2 pb-2 pl-1"><div className="pr-1 pb-1">{children}</div></div>
      </div>
    </div>
  );
};
const LevelBox=({title,children})=> (<div className="rounded-xl border border-slate-200 p-3"><div className="text-slate-500 text-xs mb-2">{title}</div><div className="space-y-1">{children}</div></div>);

// ===== ScenarioCard
const ScenarioCard=({title,data,currency,show1,show2,show3,showOnline,onlineSharePct,hoverKey,setHoverKey})=>{
  const renderValue = (key)=>{
    const val = data[key];
    if (["retention12","churn12","margin","churnM"].includes(key)) return pctFmt(val);
    if (key === "freq") return fmt1(val);
    return (key==="aov"||key==="aovLoyal"||key==="revenue"||key==="loyalRevenue"||key==="grossProfit"||key==="ltvRevenue"||key==="ltvProfit"||key==="arpuYear"||key==="arpuMonth") ? `${fmtInt(val)}\u00a0${currency}` : fmtInt(val);
  };
  const deps = useMemo(()=>expandDeps(hoverKey),[hoverKey]);
  const Row = ({idKey,label, value, pctRightOfLabel}) => {
    const isSelf = hoverKey===idKey;
    const isSource = hoverKey && deps.has(idKey) && !isSelf;
    const cls = isSelf? 'bg-green-50 ring-1 ring-green-300' : (isSource? 'bg-yellow-50 ring-1 ring-yellow-300' : '');
    return (
      <div className={`flex items-baseline justify-between py-1 px-2 rounded-lg transition-colors ${cls}`}
           onMouseEnter={()=>setHoverKey && setHoverKey(idKey)} onMouseLeave={()=>setHoverKey && setHoverKey(null)}>
        <div className="text-sm text-slate-700 flex items-baseline gap-1">
          <span>{label}</span>
          {pctRightOfLabel!=null && <span className="text-sm text-slate-700">({pctFmt(pctRightOfLabel)})</span>}
        </div>
        <div className="font-semibold text-slate-900 whitespace-nowrap">{value}</div>
      </div>
    );
  };
  const revenueVal = data.revenue; const loyalVal = data.loyalRevenue;
  const showOnlineRow = !!showOnline; const onlineShare = Math.max(0, Math.min(100, Number(onlineSharePct||0)))/100; const onlineVal = revenueVal * onlineShare;
  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm p-5 space-y-3 w-[380px] md:w-[420px]">
      <div className="text-slate-900 font-semibold text-lg">{title}</div>
      {show1 && (
        <LevelBox title="Метрики 1 уровня">
          <Row idKey="revenue" label="Выручка за период" value={`${fmtInt(revenueVal)}\u00a0${currency}`} pctRightOfLabel={1} />
          {showOnlineRow && <Row idKey="onlineRevenue" label="Выручка онлайна" value={`${fmtInt(onlineVal)}\u00a0${currency}`} pctRightOfLabel={revenueVal>0? (onlineVal/revenueVal): 0} />}
          <Row idKey="loyalRevenue" label="Выручка лояльных" value={`${fmtInt(loyalVal)}\u00a0${currency}`} pctRightOfLabel={revenueVal>0? (loyalVal/revenueVal): 0} />
          <Row idKey="grossProfit" label="Валовая прибыль" value={renderValue('grossProfit')} />
          <Row idKey="orders" label="Количество заказов" value={renderValue('orders')} />
        </LevelBox>
      )}
      {show2 && (
        <LevelBox title="Метрики 2 уровня — C‑Level">
          <Row idKey="aov" label="Средний чек" value={renderValue('aov')} />
          <Row idKey="aovLoyal" label="Средний чек лояльных" value={renderValue('aovLoyal')} />
          <Row idKey="freq" label="Частота покупок" value={renderValue('freq')} />
          <Row idKey="retention12" label="Удержание 12м" value={renderValue('retention12')} />
          <Row idKey="churn12" label="Отток 12м" value={renderValue('churn12')} />
          <Row idKey="margin" label="Маржинальность" value={renderValue('margin')} />
          <Row idKey="ltvRevenue" label="LTV по выручке" value={renderValue('ltvRevenue')} />
          <Row idKey="ltvProfit" label="LTV по прибыли" value={renderValue('ltvProfit')} />
        </LevelBox>
      )}
      {show3 && (
        <LevelBox title="Метрики 3 уровня — Маркетинг">
          <Row idKey="customersTotal" label="Клиенты" value={fmtInt(data.customersTotal)} />
          <Row idKey="active" label="Клиенты, активные" value={fmtInt(data.active)} />
          <Row idKey="orders" label="Заказы всего" value={fmtInt(data.orders)} />
          <Row idKey="ordersAuth" label="Заказы авторизованные" value={fmtInt(data.ordersAuth)} />
          <Row idKey="arpuYear" label="ARPU за период" value={renderValue('arpuYear')} />
          <Row idKey="arpuMonth" label="ARPU/мес" value={renderValue('arpuMonth')} />
          <Row idKey="churnM" label="Отток/мес" value={renderValue('churnM')} />
        </LevelBox>
      )}
    </div>
  );
};

const GrowthChart=({containerWidth,baseRevenueM,consUplifts,mbUplifts,breakevenMonths,currency})=>{
  const W=containerWidth, H=300, padL=64, padR=28, padT=28, padB=44;
  const months=Array.from({length:12},(_,i)=>i+1);
  const consM=months.map((_,i)=> baseRevenueM*(1+consUplifts[i]));
  const mbM=months.map((_,i)=> baseRevenueM*(1+mbUplifts[i]));
  const maxY=Math.max(...consM,...mbM)*1.15;
  const x=i=> padL+(W-padL-padR)*(i/11); const y=v=> (H-padB)-(H-padT-padB)*(v/maxY);
  const toPath=arr=> arr.map((v,i)=> `${i?'L':'M'}${x(i)},${y(v)}`).join(' ');
  const breakevenX= breakevenMonths===Infinity ? null : x(Math.min(11,Math.max(0,breakevenMonths-1)));
  const [hi,setHi]=useState(null);
  const onMove=e=>{ const rect=e.currentTarget.getBoundingClientRect(); const px=e.clientX-rect.left; const t=(px-padL)/(W-padL-padR); const idx=Math.round(t*11); setHi(Math.max(0,Math.min(11,idx))); };
  const ticks=[0,0.25,0.5,0.75,1];
  return (
    <svg width={W} height={H} className="block" onMouseMove={onMove} onMouseLeave={()=>setHi(null)}>
      <rect x={0} y={0} width={W} height={H} fill="white" />
      {ticks.map((t,i)=>{ const yy=y(maxY*t); return <line key={i} x1={padL} y1={yy} x2={W-padR} y2={yy} stroke="#e5e7eb" strokeDasharray="4 4"/>; })}
      {ticks.map((t,i)=>{ const yy=y(maxY*t); return <text key={`yl${i}`} x={8} y={yy+4} fontSize={11} fill="#6b7280">{fmtMillions(maxY*t)}\u00a0{currency}</text>; })}
      {months.map((m,i)=> <text key={i} x={x(i)} y={H-8} textAnchor="middle" fontSize={11} fill="#6b7280">{m}</text>)}
      <path d={toPath(consM)} fill="none" stroke="#f59e0b" strokeWidth={2.5} />
      <path d={toPath(mbM)} fill="none" stroke="#10b981" strokeWidth={2.5} />
      {breakevenX!==null && (<g><line x1={breakevenX} y1={padT} x2={breakevenX} y2={H-padB} stroke="#94a3b8" strokeDasharray="6 4" /><circle cx={breakevenX} cy={y(mbM[Math.min(11,Math.max(0,breakevenMonths-1))])} r={4} fill="#10b981" /></g>)}
      {hi!==null && (<g><line x1={x(hi)} y1={padT} x2={x(hi)} y2={H-padB} stroke="#cbd5e1" /><circle cx={x(hi)} cy={y(consM[hi])} r={4} fill="#f59e0b" /><circle cx={x(hi)} cy={y(mbM[hi])} r={4} fill="#10b981" /><g transform={`translate(${Math.min(W-280,Math.max(64,x(hi)+8))},${Math.max(padT+10,y(Math.max(consM[hi],mbM[hi]))-64)})`}><rect x={0} y={0} width={260} height={72} rx={10} ry={10} fill="white" stroke="#e5e7eb" /><text x={12} y={20} fontSize={13} fill="#6b7280">Месяц {hi+1}</text><text x={12} y={38} fontSize={13} fill="#6b7280">Конс.: <tspan fill="#111827" fontWeight={600}>{fmtInt(consM[hi])}\u00a0{currency}</tspan></text><text x={12} y={56} fontSize={13} fill="#6b7280">Mindbox: <tspan fill="#111827" fontWeight={600}>{fmtInt(mbM[hi])}\u00a0{currency}</tspan></text></g></g>)}
    </svg>
  );
};

function App(){
  const [inp,setInp]=useState(DEF_INP);
  const [showL1,setShowL1]=useState(true); const [showL2,setShowL2]=useState(true); const [showL3,setShowL3]=useState(true);
  const [showFact,setShowFact]=useState(true); const [showBAU,setShowBAU]=useState(true);
  const [openLoy,setOpenLoy]=useState(false); const [openOnl,setOpenOnl]=useState(false); const [openCost,setOpenCost]=useState(false); const [openFrc,setOpenFrc]=useState(false);
  const [chOffline,setChOffline]=useState(true); const [chWeb,setChWeb]=useState(true); const [chApp,setChApp]=useState(false);
  const [hoverKey,setHoverKey]=useState(null);

  const [form,setForm]=useState({
    currency: inp.currency, industry: inp.industry,
    customersTotal: inp.customersTotal, active: inp.active, aov: inp.aov, margin: inp.margin,
    ordersTotal: inp.ordersTotal, authOrdersSharePct: inp.authOrdersShare*100, loyalRevenueSharePct: inp.loyalRevenueShare*100,
    licenseCost: inp.licenseCost, implCost: inp.implCost,
    conservativeGrowthPct: inp.conservativeGrowthPct*100, mindboxGrowthPct: inp.mindboxGrowthPct*100, customersGrowthPct: inp.customersGrowthPct*100,
    avgConversionPct: 2.5, cac: 1000, onlineSharePct: 40,
  });

  const apply=()=> setInp({
    currency: form.currency, industry: form.industry,
    customersTotal: form.customersTotal, active: form.active, aov: form.aov, margin: form.margin,
    ordersTotal: form.ordersTotal, authOrdersShare: clamp01(form.authOrdersSharePct/100), loyalRevenueShare: clamp01(form.loyalRevenueSharePct/100),
    licenseCost: form.licenseCost, implCost: form.implCost,
    conservativeGrowthPct: clamp01(form.conservativeGrowthPct/100), mindboxGrowthPct: clamp01(form.mindboxGrowthPct/100), customersGrowthPct: clamp01(form.customersGrowthPct/100),
  });

  const draftInputs = useMemo(()=> ({
    currency: form.currency, industry: form.industry,
    customersTotal: form.customersTotal, active: form.active, aov: form.aov, margin: form.margin,
    ordersTotal: form.ordersTotal, authOrdersShare: clamp01(form.authOrdersSharePct/100), loyalRevenueShare: clamp01(form.loyalRevenueSharePct/100),
    licenseCost: form.licenseCost, implCost: form.implCost,
    conservativeGrowthPct: clamp01(form.conservativeGrowthPct/100), mindboxGrowthPct: clamp01(form.mindboxGrowthPct/100), customersGrowthPct: clamp01(form.customersGrowthPct/100),
  }), [form]);

  const scen = useMemo(()=>{
    const ly=deriveKpis(draftInputs); const g=clamp01(draftInputs.customersGrowthPct);
    const consInp={...draftInputs, ordersTotal:Math.round(draftInputs.ordersTotal*(1+draftInputs.conservativeGrowthPct)), customersTotal:Math.round(draftInputs.customersTotal*Math.pow(1+g,12)), active:Math.round(draftInputs.active*Math.pow(1+g,12))};
    const mbInp={...draftInputs, ordersTotal:Math.round(draftInputs.ordersTotal*(1+draftInputs.mindboxGrowthPct)), customersTotal:Math.round(draftInputs.customersTotal*Math.pow(1+g,12)), active:Math.round(draftInputs.active*Math.pow(1+g*1.2,12))};
    const cons=deriveKpis(consInp), mb=deriveKpis(mbInp);
    return { ly:{...ly,active:draftInputs.active,customersTotal:draftInputs.customersTotal}, cons:{...cons,active:consInp.active,customersTotal:consInp.customersTotal}, mb:{...mb,active:mbInp.active,customersTotal:mbInp.customersTotal} };
  },[draftInputs]);

  const addedRevenue=Math.max(0,scen.mb.revenue-scen.cons.revenue);
  const addedProfit=Math.max(0,scen.mb.grossProfit-scen.cons.grossProfit);
  const serviceAnnual=draftInputs.licenseCost*12;
  const roi=(serviceAnnual+draftInputs.implCost)>0 ? (addedProfit/(serviceAnnual+draftInputs.implCost)) : 0;

  const consUplifts=useMemo(()=> monthlyUpliftsBAU(draftInputs.conservativeGrowthPct),[draftInputs.conservativeGrowthPct]);
  const mbUplifts=useMemo(()=> monthlyUpliftsMB(draftInputs.mindboxGrowthPct),[draftInputs.mindboxGrowthPct]);
  const addedProfitByMonth=useMemo(()=> simulateAddedProfitYear(draftInputs),[draftInputs]);
  const breakevenMonths=useMemo(()=> findBreakevenMonth(addedProfitByMonth,draftInputs.licenseCost,draftInputs.implCost,36),[addedProfitByMonth,draftInputs.licenseCost,draftInputs.implCost]);

  const sRef=useRef(null); const [sl,setSl]=useState(0); const [smax,setSmax]=useState(0); const [chartW,setChartW]=useState(1308);
  const recalc=()=>{ const el=sRef.current; if(!el) return; setSmax(Math.max(0,el.scrollWidth-el.clientWidth)); setSl(el.scrollLeft); setChartW(1308); };
  useEffect(()=>{ recalc(); const r=()=>recalc(); window.addEventListener('resize',r); return()=>window.removeEventListener('resize',r); },[]);

  return (
    <div className="min-h-screen bg-gradient-to-b from-white to-slate-50">
      <header className="sticky top-0 z-10 bg-white/80 backdrop-blur border-b border-slate-100">
        <div className="max-w-7xl mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="font-semibold text-slate-900">Калькулятор окупаемости</div>
          </div>
          <div className="hidden md:flex items-center gap-4">
            <SectionToggle label="Метрики 1 уровня" on={showL1} set={setShowL1} />
            <SectionToggle label="Метрики 2 уровня" on={showL2} set={setShowL2} />
            <SectionToggle label="Метрики 3 уровня" on={showL3} set={setShowL3} />
            <SectionToggle label="Прошлый год (факт)" on={showFact} set={setShowFact} />
            <SectionToggle label="Консервативный рост" on={showBAU} set={setShowBAU} />
          </div>
        </div>
        <div className="border-t border-slate-100 bg-white/70">
          <div className="max-w-7xl mx-auto px-4 py-2 flex items-center gap-3">
            <div className="text-xs text-slate-500 shrink-0">Горизонтальная прокрутка</div>
            <input type="range" min={0} max={smax} value={sl} onChange={e=>{ const v=parseFloat(e.target.value); const el=sRef.current; if(!el) return; el.scrollLeft=v; setSl(v); }} className="hscroll" />
          </div>
        </div>
      </header>

      <style>{`input[type="range"].hscroll{-webkit-appearance:none;appearance:none;width:100%;background:transparent}input[type="range"].hscroll::-webkit-slider-runnable-track{height:6px;background:#e2e8f0;border-radius:9999px}input[type="range"].hscroll::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:16px;height:16px;margin-top:-5px;border-radius:9999px;background:#94a3b8;border:2px solid #fff;box-shadow:0 1px 2px rgba(0,0,0,.15)}`}</style>

      <div className="overflow-x-auto" ref={sRef} onScroll={recalc}>
        <div className="inline-flex items-start gap-6 min-w-max px-6 py-6">
          {/* Вводные данные */}
          <div className="w-[560px] shrink-0 space-y-6">
            <div className="rounded-2xl border border-slate-200 bg-white shadow-sm p-5">
              <div className="flex items-center justify-between mb-3"><div className="text-slate-900 font-semibold text-2xl">Вводные данные</div></div>

              {/* Данные бизнеса */}
              <div className="text-slate-900 font-semibold mt-2">Данные бизнеса</div>
              <div className="flex items-center gap-4 mt-2 text-sm">
                <label className="inline-flex items-center gap-2"><input type="checkbox" className="accent-green-600" checked={chOffline} onChange={e=>setChOffline(e.target.checked)} />Розница</label>
                <label className="inline-flex items-center gap-2"><input type="checkbox" className="accent-green-600" checked={chWeb} onChange={e=>setChWeb(e.target.checked)} />Сайт</label>
                <label className="inline-flex items-center gap-2"><input type="checkbox" className="accent-green-600" checked={chApp} onChange={e=>setChApp(e.target.checked)} />Приложение</label>
              </div>
              <div className="grid grid-cols-2 gap-3 mt-2">
                <LabeledSelect label="Валюта" value={form.currency} onChange={v=>setForm(s=>({...s,currency:v}))} options={[{label:'₽ — рубль',value:'₽'},{label:'₸ — тенге',value:'₸'},{label:'сум — сум',value:'сум'}]} />
                <LabeledSelect label="Индустрия" value={form.industry} onChange={v=>setForm(s=>({...s,industry:v}))} options={[{label:'Одежда и обувь',value:'retail_fashion'},{label:'Косметика',value:'beauty'},{label:'Ювелирные товары',value:'jewelry'},{label:'Продукты питания',value:'grocery'},{label:'Кафе / ресторан',value:'hoReCa'}]} />
                <LabeledNumber label="База клиентов" value={form.customersTotal} onChange={v=>setForm(s=>({...s,customersTotal:v}))} />
                <LabeledNumber label={`Активные: с заказом за 12м`} value={form.active} onChange={v=>setForm(s=>({...s,active:v}))} />
                <LabeledNumber label="Количество заказов" value={form.ordersTotal} onChange={v=>setForm(s=>({...s,ordersTotal:v}))} />
                <LabeledNumber label="Средний чек" value={form.aov} onChange={v=>setForm(s=>({...s,aov:v}))} />
                <LabeledNumber label="Маржа (доля)" value={form.margin} step={0.01} onChange={v=>setForm(s=>({...s,margin:v}))} />
              </div>

              <Collapsible title="Данные лояльности" open={openLoy} onToggle={()=>setOpenLoy(v=>!v)}>
                <div className="grid grid-cols-2 gap-3">
                  <LabeledNumber label="Доля авторизованных заказов, %" value={form.authOrdersSharePct} step={0.1} onChange={v=>setForm(s=>({...s,authOrdersSharePct:v}))} />
                  <LabeledNumber label="Доля выручки лояльных, %" value={form.loyalRevenueSharePct} step={0.1} onChange={v=>setForm(s=>({...s,loyalRevenueSharePct:v}))} />
                </div>
              </Collapsible>

              <Collapsible title="Данные онлайна" open={openOnl} onToggle={()=>setOpenOnl(v=>!v)}>
                <div className="grid grid-cols-2 gap-3">
                  <LabeledNumber label="Средняя конверсия в заказ, %" value={form.avgConversionPct} step={0.1} onChange={v=>setForm(s=>({...s,avgConversionPct:v}))} />
                  <LabeledNumber label="CAC (стоимость привлечения)" value={form.cac} step={1} onChange={v=>setForm(s=>({...s,cac:v}))} />
                  <LabeledNumber label="Доля онлайна в бизнесе, %" value={form.onlineSharePct} step={0.1} onChange={v=>setForm(s=>({...s,onlineSharePct:v}))} />
                </div>
              </Collapsible>

              <Collapsible title="Затраты" open={openCost} onToggle={()=>setOpenCost(v=>!v)}>
                <div className="grid grid-cols-2 gap-3">
                  <LabeledNumber label="Стоимость Mindbox (за период, мес.)" value={form.licenseCost} onChange={v=>setForm(s=>({...s,licenseCost:v}))} />
                  <LabeledNumber label="Внедрение (разово)" value={form.implCost} onChange={v=>setForm(s=>({...s,implCost:v}))} />
                </div>
              </Collapsible>

              <Collapsible title="Прогноз" open={openFrc} onToggle={()=>setOpenFrc(v=>!v)}>
                <div className="grid grid-cols-2 gap-3">
                  <LabeledNumber label="Консервативный рост, %" value={form.conservativeGrowthPct} step={0.1} onChange={v=>setForm(s=>({...s,conservativeGrowthPct:v}))} />
                  <LabeledNumber label="Прогноз роста с Mindbox, %" value={form.mindboxGrowthPct} step={0.1} onChange={v=>setForm(s=>({...s,mindboxGrowthPct:v}))} />
                  <LabeledNumber label="Ежемесячный прирост базы клиентов, %" value={form.customersGrowthPct} step={0.1} onChange={v=>setForm(s=>({...s,customersGrowthPct:v}))} />
                </div>
              </Collapsible>

              <div className="mt-4 flex justify-end"><button onClick={apply} className="px-4 py-2 rounded-xl bg-green-600 text-white font-medium hover:bg-green-700 active:translate-y-[1px]">Применить</button></div>
            </div>
          </div>

          {/* Столбцы */}
          {showFact && (
            <ScenarioCard title={`Прошлый год (факт)`} data={{...deriveKpis(draftInputs), aov: draftInputs.aov, margin: draftInputs.margin}} currency={draftInputs.currency} show1={showL1} show2={showL2} show3={showL3} showOnline={chWeb||chApp} onlineSharePct={form.onlineSharePct} hoverKey={hoverKey} setHoverKey={setHoverKey} />
          )}
          {showBAU && (
            <ScenarioCard title={`Консервативный рост`} data={{...deriveKpis({...draftInputs, ordersTotal: Math.round(draftInputs.ordersTotal*(1+draftInputs.conservativeGrowthPct))}), aov: draftInputs.aov, margin: draftInputs.margin}} currency={draftInputs.currency} show1={showL1} show2={showL2} show3={showL3} showOnline={chWeb||chApp} onlineSharePct={form.onlineSharePct} hoverKey={hoverKey} setHoverKey={setHoverKey} />
          )}
          <ScenarioCard title={`Следующий год, с Mindbox`} data={{...deriveKpis({...draftInputs, ordersTotal: Math.round(draftInputs.ordersTotal*(1+draftInputs.mindboxGrowthPct))}), aov: draftInputs.aov, margin: draftInputs.margin}} currency={draftInputs.currency} show1={showL1} show2={showL2} show3={showL3} showOnline={chWeb||chApp} onlineSharePct={form.onlineSharePct} hoverKey={hoverKey} setHoverKey={setHoverKey} />

          {/* Эффект */}
          <div className="inline-block align-top rounded-2xl border-2 border-green-600 bg-white shadow-sm p-5 space-y-3 w-[380px] md:w-[420px]">
            <div className="text-slate-900 font-semibold text-lg">Эффект от Mindbox</div>
            <LevelBox title="Итоги">
              <div className="flex items-baseline justify-between py-1 px-2 rounded-lg"><div className="text-sm text-slate-700">Добавленная выручка</div><div className="font-semibold whitespace-nowrap">{fmtInt(addedRevenue)}\u00a0{draftInputs.currency}</div></div>
              <div className="flex items-baseline justify-between py-1 px-2 rounded-lg"><div className="text-sm text-slate-700">Добавленная вал. прибыль</div><div className="font-semibold whitespace-nowrap">{fmtInt(addedProfit)}\u00a0{draftInputs.currency}</div></div>
              <div className="flex items-baseline justify-between py-1 px-2 rounded-lg"><div className="text-sm text-slate-700">Затраты на сервис (год)</div><div className="font-semibold whitespace-nowrap">{fmtInt(serviceAnnual)}\u00a0{draftInputs.currency}</div></div>
              <div className="flex items-baseline justify-between py-1 px-2 rounded-lg"><div className="text-sm text-slate-700">Затраты на внедрение</div><div className="font-semibold whitespace-nowrap">{fmtInt(draftInputs.implCost)}\u00a0{draftInputs.currency}</div></div>
              <div className="flex items-baseline justify-between py-1 px-2 rounded-lg"><div className="text-sm text-slate-700">Выход на окупаемость (мес)</div><div className="font-semibold whitespace-nowrap">{Number.isFinite(breakevenMonths)? breakevenMonths : '—'}</div></div>
              <div className="flex items-baseline justify-between py-1 px-2 rounded-lg"><div className="text-sm text-slate-700">ROI, %</div><div className="font-semibold whitespace-nowrap">{pctFmt(roi)}</div></div>
            </LevelBox>
          </div>
        </div>

        {/* График */}
        <div className="pb-10" style={{marginLeft:608}}>
          <div className="rounded-2xl border border-slate-200 bg-white shadow-sm p-5 overflow-hidden" style={{width:1308}}>
            <div className="text-slate-900 font-semibold mb-3">Рост выручки по месяцам</div>
            <GrowthChart containerWidth={chartW} baseRevenueM={(draftInputs.ordersTotal/12)*draftInputs.aov} consUplifts={consUplifts} mbUplifts={mbUplifts} breakevenMonths={breakevenMonths} currency={draftInputs.currency} />
            <div className="flex items-center gap-6 justify-end mt-3 text-sm text-slate-600">
              <div className="flex items-center gap-2"><span className="inline-block w-2.5 h-2.5 rounded-full" style={{background:'#f59e0b'}}></span>Консервативный рост</div>
              <div className="flex items-center gap-2"><span className="inline-block w-2.5 h-2.5 rounded-full" style={{background:'#10b981'}}></span>Следующий год, с Mindbox</div>
            </div>
          </div>
        </div>
      </div>

      <footer className="max-w-7xl mx-auto px-4 pb-8 text-xs text-slate-400">v2.31‑lite‑js — без логотипа.</footer>
    </div>
  );
}

// --- Dev console sanity checks ---
(function tests(){
  try {
    const base = deriveKpis(DEF_INP);
    console.assert(base.revenue === DEF_INP.ordersTotal * DEF_INP.aov, 'revenue must be orders*aov');
    const g=0.2; const mean = sCurve(g).reduce((a,b)=>a+b,0)/12; console.assert(Math.abs(mean-g)<1e-6,'S-curve mean ≈ g');
    const demo = Array.from({length:12},(_,i)=>1_000_000+i*10_000); const m=findBreakevenMonth(demo,100_000,500_000); console.assert(Number.isFinite(m),'breakeven finite');
    console.assert(pctFmt(0.15)==='15%' && pctFmt(0.123)==='12.3%','pctFmt works');
  } catch(e) {}
})();

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(<App />);
