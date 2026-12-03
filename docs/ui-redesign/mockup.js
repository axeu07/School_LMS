/* ACADMAXIS school admin mockup v2. Sample data only; nothing is saved. */
const $=(s,r=document)=>r.querySelector(s), $$=(s,r=document)=>[...r.querySelectorAll(s)];
const ic=(n,c="")=>`<svg class="i ${c}"><use href="#${n}"/></svg>`;
const inr=n=>"₹"+n.toLocaleString("en-IN");
const ini=n=>n.trim().split(/\s+/).map(w=>w[0]||"").join("").slice(0,2).toUpperCase();
const CHI={ok:"ok",warn:"clock",bad:"alert",info:"info",idle:"pause"};
const chip=(k,t,i)=>`<span class="chip ${k}">${ic(i||CHI[k])}${t}</span>`;
const frame=$("#frame");

/* ---------- sample data ---------- */
const FN=["Aarav","Ananya","Ishaan","Kiara","Meera","Reyansh","Siya","Vihaan","Kabir","Myra","Arjun","Anaya","Aadhya","Avni","Dev","Riya","Rohan","Tara","Yash","Zoya","Nikhil","Pari","Samar","Diya"];
const LN=["Sharma","Rawat","Negi","Bhandari","Iyer","Dobhal","Gusain","Joshi","Bisht","Thapa","Semwal","Panwar","Chauhan","Nautiyal","Rana","Uniyal"];
const GN=["Neha","Vikram","Rekha","Sunil","Lakshmi","Pooja","Manoj","Asha","Deepa","Rajesh","Kavita","Anil"];
const ST=[];
for(let i=0;i<1240;i++){
  const ln=LN[(i*11+3+(i/16|0))%16], cls=1+(i%12), r=(i*37+11)%100, f=(i*53+7)%100;
  ST.push({id:i,name:FN[(i*5+(i/24|0))%24]+" "+ln,no:"ST-"+String(i+1).padStart(4,"0"),cls,sec:"ABC"[(i/12|0)%3],
    guardian:GN[(i*7)%12]+" "+ln,att:r<11?74+(i%11):88+((i*7)%12),fee:f<8?"overdue":f<19?"due":"paid",
    st:i%47===46?"withdrawn":"enrolled",late:[23,23,54,84][i%4],bal:[12000,18000,34000,42500][(cls/4|0)%4]});
}
const FEE={paid:["ok","Paid"],due:["warn","Due 10 Dec"],overdue:["bad","Overdue"]};
const feeChip=s=>chip(FEE[s.fee][0],s.fee==="overdue"?s.late+" days late":FEE[s.fee][1]);
const stChip=s=>s.st==="enrolled"?chip("ok","Enrolled"):chip("idle","Withdrawn");
const cnt=fn=>ST.filter(fn).length;

const LEAVES=[
  {id:1,who:"Ishaan Negi",role:"student",cls:"Class 6 · B",type:"Family emergency",from:"3 Dec",to:"4 Dec",days:2,reason:"Travelling to support a grandparent who is in hospital in Haridwar.",by:"Parent",sub:"20 Nov",status:"pending"},
  {id:2,who:"Tara Chauhan",role:"student",cls:"Class 9 · A",type:"Medical",from:"7 Dec",to:"9 Dec",days:3,reason:"Minor surgery, doctor's note attached.",by:"Parent",sub:"1 Dec",status:"pending",clash:"Mid-term examinations start on 8 Dec, inside this leave."},
  {id:3,who:"Kabir Bisht",role:"student",cls:"Class 7 · C",type:"Sports event",from:"27 Nov",to:"28 Nov",days:2,reason:"District under-14 football trials.",by:"Student",sub:"18 Nov",status:"approved"},
  {id:4,who:"Zoya Rana",role:"student",cls:"Class 10 · A",type:"Family function",from:"12 Dec",to:"12 Dec",days:1,reason:"Wedding in the family.",by:"Parent",sub:"30 Nov",status:"rejected"},
  {id:5,who:"Leena Das",role:"teacher",cls:"Mathematics",type:"Casual leave",from:"5 Dec",to:"5 Dec",days:1,reason:"Personal work at the bank.",by:"Teacher",sub:"2 Dec",status:"pending",clash:"Parent–teacher meetings are on 5 Dec. Leena has 11 slots booked."},
  {id:6,who:"Arvind Rao",role:"teacher",cls:"Science",type:"Medical",from:"24 Nov",to:"26 Nov",days:3,reason:"Viral fever.",by:"Teacher",sub:"23 Nov",status:"approved"},
];
const EXAMS=[
  {id:0,name:"Unit Test 1",date:"15 Sep 2026",max:50,published:true,sheets:[["Mathematics","Leena Das",1],["Science","Arvind Rao",1],["English","Maya Pinto",1],["Hindi","Suresh Negi",1],["Social Science","Farah Khan",1]]},
  {id:1,name:"Mid-term Examination",date:"8 Dec 2026",max:100,published:false,sheets:[["Mathematics","Leena Das",1],["Science","Arvind Rao",1],["English","Maya Pinto",0],["Hindi","Suresh Negi",1],["Social Science","Farah Khan",0]]},
];
const KINDS={exam:["Exam","var(--c2)"],holiday:["Holiday","var(--c3)"],event:["Event","var(--c1)"],meet:["Meeting","var(--c4)"]};
const EVENTS=[{d:5,t:"Parent–teacher meetings",k:"meet",w:"All classes, 9:00 to 13:00"},{d:8,t:"Mid-term: Mathematics",k:"exam",w:"Classes 6 to 10"},{d:9,t:"Mid-term: Science",k:"exam",w:"Classes 6 to 10"},{d:10,t:"Mid-term: English",k:"exam",w:"Classes 6 to 10"},{d:10,t:"Reading circle",k:"event",w:"Library, proposed by Maya Pinto"},{d:11,t:"Mid-term: Hindi",k:"exam",w:"Classes 6 to 10"},{d:12,t:"Mid-term: Social Science",k:"exam",w:"Classes 6 to 10"},{d:15,t:"Annual Sports Day",k:"event",w:"Whole school, main ground"},{d:19,t:"Staff meeting",k:"meet",w:"Staff room, 14:30"},{d:24,t:"Winter break begins",k:"holiday",w:"School closed until 3 Jan"},{d:25,t:"Christmas",k:"holiday",w:"Public holiday"}];
const SCHOOLS={
  gh:{name:"Greenwood Hills School",city:"Dehradun",brand:"#07592f",accent:"#ffeb00",logo:"greenwood-hills-logo.png",code:"GHS26"},
  cg:{name:"Cedar Grove College",city:"Bengaluru",brand:"#5b398f",accent:"#ffc93c",code:"CGC26"},
  rb:{name:"Riverbend Academy",city:"Haridwar",brand:"#1d4f8c",accent:"#7dd3fc",code:"RBA26"},
};

/* ---------- state ---------- */
const S={screen:"plan",school:"gh",theme:{...SCHOOLS.gh},q:"",f:{cls:"",sec:"",fee:"",st:"",low:false},sort:{k:"name",d:1},page:1,sel:new Set(),
  feeTab:"overview",feeRange:"this",attRange:"6w",inv:{status:"overdue",cls:"",q:"",page:1},leaveTab:"student",leaveF:"pending",attAll:false,attLow:false,
  exam:1,calOff:new Set()};
let W={};

/* ---------- theme: the only part that differs per school ---------- */
const hex=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16));
const shade=(h,k)=>"#"+hex(h).map(v=>Math.round(v*k).toString(16).padStart(2,"0")).join("");
const lum=h=>{const[r,g,b]=hex(h).map(v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4});return .2126*r+.7152*g+.0722*b};
const contrast=(a,b)=>{const[x,y]=[lum(a),lum(b)].sort((p,q)=>q-p);return (x+.05)/(y+.05)};
function applyTheme(){
  const t=S.theme;
  frame.style.setProperty("--brand",t.brand);frame.style.setProperty("--brand-strong",shade(t.brand,.7));
  frame.style.setProperty("--accent",t.accent);frame.style.setProperty("--accent-ink",lum(t.accent)>.4?"#1c1c10":"#fff");
  const logo=c=>t.logo?`<img class="${c}" src="${t.logo}" alt="">`:`<span class="logo-tile ${c}">${ini(t.name)}</span>`;
  $("#logo-side").innerHTML=logo("");$("#logo-top").innerHTML=logo("tlogo");
  $("#school-name").textContent=t.name;$("#school-city").textContent=t.city;
}

/* ---------- navigation ---------- */
const TABS=[["plan","Plan"],["dash","Dashboard"],["students","Students"],["form","Add form"],["fees","Fees"],["attendance","Attendance"],["leave","Leave"],["exams","Exams"],["calendar","Calendar"],["branding","Branding"],["kit","Kit"]];
const TPL={"Academic years":"Records list",Classes:"Records list",Subjects:"Records list",Timetable:"Workspace",Teachers:"Records list",Parents:"Records list","Bulk import":"Step form",Announcements:"Records list",Communication:"Workspace",Performance:"Overview",Marketing:"Overview",Settings:"Form and settings","Data and privacy":"Workspace","Audit log":"Records list"};
const NAV=[{id:"dash",t:"Dashboard",i:"home"},
  {t:"Academics",i:"book",items:[["Academic years"],["Classes"],["Subjects"],["Timetable"]]},
  {t:"People",i:"students",open:1,items:[["Students","students"],["Teachers"],["Parents"],["Bulk import"]]},
  {t:"Operations",i:"attend",open:1,count:3,items:[["Attendance","attendance"],["Leave","leave"],["Exams and results","exams"],["Calendar","calendar"],["Announcements"],["Communication"]]},
  {id:"fees",t:"Fees",i:"wallet"},
  {t:"Insights",i:"chart",items:[["Performance"],["Marketing"]]},
  {t:"Administration",i:"sliders",items:[["Branding","branding"],["Settings"],["Data and privacy"],["Audit log"]]}];
function drawNav(){
  const cur=S.screen;
  $("#nav").innerHTML=NAV.map(g=>g.id?`<a href="#" data-go="${g.id}" ${cur===g.id?'aria-current="page"':""}>${ic(g.i,"duo")}<span>${g.t}</span></a>`:
    `<details ${g.open||g.items.some(x=>x[1]===cur)?"open":""}><summary>${ic(g.i,"duo")}<span>${g.t}</span>${g.count?`<span class="count">${g.count}</span>`:""}${ic("right","sm chev")}</summary><div class="sub">${
      g.items.map(([t,id])=>id?`<a href="#" data-go="${id}" ${cur===id?'aria-current="page"':""}><span>${t}</span></a>`:`<a href="#" class="off" data-act="na" data-t="${t} uses the ${TPL[t]} layout"><span>${t}</span></a>`).join("")}</div></details>`).join("");
  $("#botnav").innerHTML=[["dash","home","Home"],["students","students","Students"],["fees","wallet","Fees"],["attendance","attend","Attendance"]].map(([id,i,t])=>`<a href="#" data-go="${id}" ${cur===id?'aria-current="page"':""}>${ic(i,"lg duo")}${t}</a>`).join("")+`<a href="#" data-act="palette">${ic("menu","lg")}More</a>`;
  $("#mtabs").innerHTML=TABS.map(([id,t])=>`<button data-go="${id}" aria-selected="${id===cur}">${t}</button>`).join("");
}
function go(id,keep){
  if(id==="form"){go("students");ACT.wizard();return}
  const doc=id==="plan"||id==="kit";
  S.screen=id;$("#s-plan").hidden=id!=="plan";$("#s-kit").hidden=id!=="kit";$("#stage").hidden=doc;$("#mwidth").style.visibility=doc?"hidden":"visible";
  closeOv();$("#npop").classList.remove("on");drawNav();
  if(doc){scrollTo(0,0);return}
  const p=$("#page"),y=p.scrollTop;p.classList.toggle("still",!!keep);
  p.innerHTML=SCREEN[id]();(AFTER[id]||(()=>{}))();dds();p.scrollTop=keep?y:0;
  if(!keep){countUp();scrollTo(0,0)}
}
const redraw=()=>go(S.screen,true);

/* ---------- small builders ---------- */
let sid=0;
function spark(v,color="var(--chart-1)"){
  const id="sg"+(++sid),mx=Math.max(...v),mn=Math.min(...v),p=v.map((y,i)=>`${(i/(v.length-1)*100).toFixed(1)} ${(34-(y-mn)/(mx-mn||1)*26).toFixed(1)}`).join(" L");
  return `<svg class="spark" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:${color};stop-opacity:.3"/><stop offset="1" style="stop-color:${color};stop-opacity:0"/></linearGradient></defs><path d="M${p} L100 40 L0 40z" fill="url(#${id})"/><path d="M${p}" fill="none" style="stroke:${color}" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}
const kpi=o=>{const tag=o.go?`a href="#" data-go="${o.go}"`:"div";return `<${tag} class="card kpi"><div class="l"><span class="ic ${o.k||""}">${ic(o.i,"duo")}</span>${o.l}${o.d?`<span class="delta ${o.dir||"up"}">${o.d}</span>`:""}</div><div class="v num">${o.v}</div><div class="f">${o.f||""}</div>${o.s?spark(o.s,o.k==="bad"?"var(--red)":undefined):""}</${o.go?"a":"div"}>`};
const N=(n,d=0)=>`<span data-n="${n}" data-d="${d}">${Number(n).toLocaleString("en-IN",{minimumFractionDigits:d,maximumFractionDigits:d})}</span>`;
const head=(crumb,title,acts="")=>`<div class="phead"><h1><span class="grp">${crumb[0]}</span><span class="sl">/</span>${title}</h1><div class="acts">${acts}</div></div>`;
const card=(title,body,right="",cls="")=>`<section class="card"><div class="chead"><h2>${title}</h2>${right}</div><div class="cbody ${cls}">${body}</div></section>`;
const segm=(act,cur,opts)=>`<div class="segm">${opts.map(([v,t])=>`<button data-act="${act}" data-v="${v}" aria-pressed="${v===cur}">${t}</button>`).join("")}</div>`;
const seg=(act,cur,opts)=>`<div class="seg">${opts.map(o=>{const[v,t]=Array.isArray(o)?o:[o,o];return `<button data-act="${act}" data-v="${v}" aria-pressed="${String(v)===String(cur)}">${t}</button>`}).join("")}</div>`;
const more=(t,go)=>`<a class="link" href="#" data-go="${go}">${t}${ic("right","sm")}</a>`;
const hb=rows=>`<div class="hb">${rows.map(r=>`<span>${r.l}</span><span class="track" data-tip="${r.tip||r.l+"\n"+r.t}"><i class="${r.k||""}" style="width:${r.w}%"></i>${r.m!=null?`<u style="left:${r.m}%"></u>`:""}</span><span class="val num">${r.t}${r.flag?ic("alert","sm"):""}</span>`).join("")}</div>`;
function cols(data,max){return `<div class="cols">${data.map(([m,b,c],i)=>{const rest=b-c;return `<div class="c${rest<.6?" full":""}" style="animation-delay:${i*40}ms" data-tip="${m}\nCollected ₹${c} L\nStill to collect ₹${rest.toFixed(1)} L"><i class="a" style="height:${c/max*100}%"></i>${rest>=.6?`<i class="b" style="height:${rest/max*100}%"></i>`:""}</div>`}).join("")}</div><div class="xlab">${data.map(d=>`<span>${d[0]}</span>`).join("")}</div>`}
function line(vals,labels,min,max,target){
  const n=vals.length,X=i=>(i+.5)*(600/n),Y=v=>150-(v-min)/(max-min)*150,p=vals.map((v,i)=>`${X(i).toFixed(1)} ${Y(v).toFixed(1)}`).join(" L"),step=(max-min)/3;
  return `<div class="line">${[0,1,2,3].map(k=>`<span class="y" style="top:${k*33.33}%">${Math.round(max-k*step)}</span>`).join("")}
  <svg viewBox="0 0 600 150" preserveAspectRatio="none"><path d="M0 0H600M0 50H600M0 100H600M0 150H600" style="stroke:var(--line)" stroke-width="1" vector-effect="non-scaling-stroke"/><path d="M0 ${Y(target)}H600" style="stroke:var(--ink)" stroke-opacity=".5" stroke-width="1.5" vector-effect="non-scaling-stroke"/><path d="M${p} L${X(n-1)} 150 L${X(0)} 150z" style="fill:var(--chart-1)" opacity=".12"/><path class="ln" d="M${p}" fill="none" style="stroke:var(--chart-1)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>
  <span class="tgt" style="top:${Y(target)/1.5}%">Target ${target}%</span><span class="end" style="left:${X(n-1)/6}%;top:${Y(vals[n-1])/1.5}%"></span>
  <div class="hit">${vals.map((v,i)=>`<span data-tip="${labels[i]}\n${v}%"></span>`).join("")}</div></div><div class="xlab" style="margin-left:30px">${labels.map((l,i)=>`<span>${n>8&&i%2?"":l}</span>`).join("")}</div>`;
}
const ring=(pct,label)=>`<div class="ring"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="42"/><circle class="on" cx="50" cy="50" r="42" stroke-dasharray="264" stroke-dashoffset="${264-264*pct/100}"/></svg><b class="num">${label}</b></div>`;
function countUp(){$$("#page [data-n]").forEach(el=>{const to=+el.dataset.n,d=+el.dataset.d,t0=performance.now();(function tick(t){const k=Math.min(1,(t-t0)/700),e=1-(1-k)**3;el.textContent=(to*e).toLocaleString("en-IN",{minimumFractionDigits:d,maximumFractionDigits:d});if(k<1)requestAnimationFrame(tick)})(t0)})}
function toast(t,i="ok"){const el=document.createElement("div");el.className="toast";el.innerHTML=ic(i)+t;$("#toasts").append(el);setTimeout(()=>el.remove(),2600)}
function show(html,pos="center"){const o=$("#ov");o.className="ov on "+pos;o.innerHTML=html;dds()}
function dds(){$$("select",frame).forEach(sel=>{
  if(!sel.dataset.dd){sel.dataset.dd=1;sel.hidden=true;const h=sel.parentNode,f=h.classList.contains("fsel"),k=f?h.firstChild.textContent.trim():"";if(f)h.firstChild.remove();h.classList.add("ddh");
    const m=document.createElement("span");m.className="menu dd";m.innerHTML=`<button type="button" data-menu aria-haspopup="listbox">${k?`<span class="k">${k}</span>`:""}<b></b>${ic("down","sm")}</button><div class="pop" role="listbox">${[...sel.options].map(o=>`<button type="button" role="option" data-ddv="${o.value}">${o.textContent}${ic("check","sm")}</button>`).join("")}</div>`;sel.after(m)}
  const m=sel.nextElementSibling,o=sel.options[sel.selectedIndex];$("b",m).textContent=o?o.textContent:"";$$("[data-ddv]",m).forEach(b=>b.setAttribute("aria-selected",b.dataset.ddv===sel.value))})}
function closeOv(){const o=$("#ov");o.className="ov";o.innerHTML=""}
const xbtn=`<button class="btn icon ghost sm" data-close aria-label="Close">${ic("x")}</button>`;

/* ---------- screens ---------- */
const SCREEN={},AFTER={};
const FEEDATA={this:[["Apr",42,41],["May",12,11.5],["Jun",8,7.6],["Jul",44,40],["Aug",10,8.8],["Sep",9,7.5],["Oct",43,36],["Nov",11,7.2],["Dec",9,3.1]],last:[["Apr",39,38.6],["May",11,10.8],["Jun",8,7.9],["Jul",40,39],["Aug",9,8.7],["Sep",9,8.6],["Oct",40,38],["Nov",10,9.1],["Dec",8,6.9]]};
const feeCard=()=>card("Fee collection by month",`<div class="headline"><b class="num">${S.feeRange==="this"?"₹1.63 Cr":"₹1.66 Cr"}</b><span>collected of ${S.feeRange==="this"?"₹1.88 Cr":"₹1.74 Cr"} billed</span></div><div class="legend"><span><i style="background:var(--chart-1)"></i>Collected</span><span><i style="background:var(--chart-rest)"></i>Still to collect</span></div>${cols(FEEDATA[S.feeRange],44)}`,segm("feeRange",S.feeRange,[["this","This year"],["last","Last year"]]),"fill");
const ATT={"6w":[[93.1,94,92.4,91.2,93.6,94.2],["27 Oct","3 Nov","10 Nov","17 Nov","24 Nov","1 Dec"]],"3m":[[95.1,94.6,94.9,93.8,94.4,93.9,93.1,94,92.4,91.2,93.6,94.2],["8 Sep","15 Sep","22 Sep","29 Sep","6 Oct","13 Oct","27 Oct","3 Nov","10 Nov","17 Nov","24 Nov","1 Dec"]]};

SCREEN.dash=()=>{
  const od=cnt(s=>s.fee==="overdue"),t=S.theme,qa=[["userplus","Add student","wizard"],["rupee","Record payment","pay"],["attend","Mark attendance","goto","attendance"],["megaphone","Publish notice","na","Notice form opens as a step form"],["award","New exam","goto","exams"],["calendar","Add event","goto","calendar"]];
  const days=["20 Nov","23","24","25","26","27","30","1 Dec","2","3"],hc=[["6 · B",82],["9 · A",86],["7 · C",88],["11 · B",90],["10 · A",93],["8 · A",95],["5 · B",96],["12 · A",97]];
  return `<section class="hero">${t.logo?`<img class="wm" src="${t.logo}" alt="">`:""}
    <div><p class="eyebrow">Thursday, 3 December 2026 · Term 2, week 9</p><h1>Good evening, <em>Nisha</em></h1><p>Attendance is above target and 87% of fees are in.</p>
    <div class="tags"><a class="tag" href="#" data-go="fees" style="text-decoration:none"><b>${od}</b>fee invoices overdue</a><a class="tag" href="#" data-go="leave" style="text-decoration:none"><b>3</b>leave requests</a><a class="tag" href="#" data-go="exams" style="text-decoration:none"><b>1</b>exam awaiting marks</a></div></div>
    <div class="qa">${qa.map(([i,l,a,v])=>`<button data-act="${a}" ${a==="goto"?`data-v="${v}"`:a==="na"?`data-t="${v}"`:""}><span>${ic(i,"duo")}</span>${l}</button>`).join("")}</div></section>
  <div class="grid g4">
    ${kpi({go:"students",i:"students",l:"Students",d:"+18",v:N(1240),f:"87 seats open",s:[1198,1204,1210,1215,1222,1231,1240]})}
    ${kpi({go:"attendance",i:"attend",l:"Attendance today",d:"+0.6",v:N(94.2,1)+"%",f:"72 absent, 9 on leave",s:[93.1,94,92.4,91.2,93.6,94.2]})}
    ${kpi({go:"fees",i:"wallet",l:"Fees collected",d:"+4%",v:N(87)+"%",f:`<span class="bar"><i style="width:87%"></i></span>₹1.63 Cr of ₹1.88 Cr`})}
    ${kpi({go:"fees",i:"alert",k:"bad",l:"Overdue fees",d:"+₹1.1 L",dir:"down",v:"₹"+N(14.2,1)+" L",f:od+" invoices past due",s:[9.8,10.4,11.9,12.2,13.1,13.6,14.2]})}
  </div>
  <div class="grid g21">
    ${card("Needs attention",`<div class="rows">${[["bad","wallet",od+" fee invoices overdue","₹14.2 L past the due date","Remind","remind"],["warn","leave","3 leave requests waiting","2 students, 1 teacher","Review","goto","leave"],["warn","pencil","Mid-term marks not entered","2 of 5 mark sheets pending","Open","goto","exams"],["warn","attend","Class 6 · B attendance at 82%","Below the 90% target for 2 weeks","View","goto","attendance"],["info","megaphone","Reading circle proposed","Event on 10 Dec waits for approval","Approve","approveEvent"]].map(([k,i,a,b,l,act,v])=>`<div class="row"><span class="sig ${k}">${ic(i,"duo")}</span><div class="tx"><b>${a}</b><small>${b}</small></div><button class="btn sm fix" data-act="${act}" ${v?`data-v="${v}"`:""}>${l}</button></div>`).join("")}</div>`,chip("bad","5 open"))}
    ${feeCard()}
  </div>
  <div class="grid g21">
    ${card("Attendance by class, last 10 school days",`<div class="heat" style="--n:10"><span></span>${days.map(d=>`<span class="h">${d}</span>`).join("")}${hc.map(([c,b],r)=>`<span>${c}</span>`+days.map((d,k)=>{const v=Math.min(100,b+((r*7+k*13)%9)-4);return `<i style="--v:${Math.max(6,(v-74)/26*100)}" data-tip="Class ${c}\n${d.includes(" ")?d:d+(k<7?" Nov":" Dec")}: ${v}%"></i>`}).join("")).join("")}</div><div class="ramp">75%<i></i>100%<span class="sp"></span>Lowest 8 of 36 sections</div>`,more("Attendance","attendance"))}
    ${card("Today at school",`<div style="display:flex;gap:16px;align-items:center;margin-bottom:8px">${ring(94,"64/68")}<div><b style="font-size:15px">Staff present</b><br><span style="color:var(--muted)">3 on leave, 1 not marked</span></div></div>
      <div class="rows"><div class="row"><span class="sig">${ic("clock","duo")}</span><div class="tx"><b>Period 5 of 8 is running</b><small>34 classes in session</small></div>${chip("ok","On time")}</div>
      <div class="row"><span class="sig warn">${ic("teacher","duo")}</span><div class="tx"><b>1 class has no teacher</b><small>Class 9 · A, period 6, Science</small></div><button class="btn sm fix" data-act="na" data-t="Opens the substitute picker">Assign</button></div>
      <div class="row"><span class="sig warn">${ic("attend","duo")}</span><div class="tx"><b>2 classes not marked</b><small>Class 3 · B, Class 11 · C</small></div><button class="btn sm fix" data-act="toastv" data-v="Reminder sent to 2 class teachers">Remind</button></div></div>`)}
  </div>
  <div class="grid g2">
    ${card("Attendance trend",`<div class="headline"><b class="num">94.2%</b><span>this week</span>${chip("ok","Above target")}</div>${line(...ATT[S.attRange],85,100,90)}`,segm("attRange",S.attRange,[["6w","6 weeks"],["3m","3 months"]]))}
    ${card("Average score by class",hb([["Class 6",72,75],["Class 7",78,74],["Class 8",82,80],["Class 9",69,73],["Class 10",84,81]].map(([l,v,p])=>({l,w:v,m:p,t:v+"%",k:v<p?"warn":"",flag:v<p,tip:`${l}\nThis term ${v}%\nLast term ${p}%`})))+`<p class="note">The line marks last term. Amber means the class dropped.</p>`,more("Results","exams"))}
  </div>
  <div class="grid g2">
    ${card("Coming up",`<div class="rows">${EVENTS.filter(e=>e.d>=5).slice(0,4).map(e=>`<div class="row"><span class="date"><small>DEC</small><b>${e.d}</b></span><div class="tx"><b>${e.t}</b><small>${e.w}</small></div>${chip(e.d-3<=2?"info":"idle","In "+(e.d-3)+" days","calendar")}</div>`).join("")}</div>`,more("Calendar","calendar"))}
    ${card("Recent activity",`<div class="rows feed">${[["ok","rupee","Payment of ₹34,000 recorded","Meera Iyer, Class 10 · A, by front office","12 min"],["","userplus","Siya Gusain admitted","Class 8 · A","1 h"],["info","megaphone","Notice published: Sports Day kit","Sent to 1,186 guardians","3 h"],["ok","award","Unit Test 1 results published","Classes 6 to 10","Yesterday"]].map(([k,i,a,b,t])=>`<div class="row"><span class="sig ${k}">${ic(i,"duo")}</span><div class="tx"><b>${a}</b><small>${b}</small></div><time>${t}</time></div>`).join("")}</div>`)}
  </div>`;
};

/* students */
SCREEN.students=()=>`${head(["People","Students"],"Students",`<button class="btn" data-act="na" data-t="Import uses the Step form layout">${ic("upload")}<span>Import</span></button><button class="btn primary" data-act="wizard">${ic("plus")}<span>Add student</span></button>`)}
  <div class="tabs"><button aria-selected="true">Directory <span class="n num">${ST.length.toLocaleString("en-IN")}</span></button><button aria-selected="false">Enrolments <span class="n num">${(ST.length+12).toLocaleString("en-IN")}</span></button></div>
  <section class="card" id="st-card"><div class="views" id="st-views"></div>
  <div class="toolwrap"><div class="tool"><label class="tsearch">${ic("search")}<span class="sr">Search</span><input id="st-q" placeholder="Name or student number" value="${S.q}"></label>
    <label class="fsel">Class<select data-f="cls"><option value="">All</option>${Array.from({length:12},(_,i)=>`<option>${i+1}</option>`).join("")}</select></label>
    <label class="fsel">Section<select data-f="sec"><option value="">All</option><option>A</option><option>B</option><option>C</option></select></label>
    <label class="fsel">Fees<select data-f="fee"><option value="">All</option><option value="paid">Paid</option><option value="due">Due</option><option value="overdue">Overdue</option></select></label>
    <button class="btn" data-act="moreFilters">${ic("filter")}<span>More</span><b class="badge" id="st-more" hidden></b></button><span class="sp"></span>
    <div class="menu"><button class="btn" data-menu>${ic("download")}<span>Export</span>${ic("down","sm")}</button><div class="pop">${["Excel","CSV","Print or PDF"].map(t=>`<button data-act="export" data-v="${t}">${ic(t[0]==="P"?"print":"download")}${t}</button>`).join("")}</div></div></div><div class="selbar" id="st-bulk"></div></div>
  <div class="tw"><table class="cards" id="st-table"><thead><tr><th style="width:36px"><input type="checkbox" id="st-all" aria-label="Select page"></th>${[["name","Student"],["cls","Class"]].map(([k,t])=>`<th><button data-act="sort" data-v="${k}">${t}${ic("sort","sm")}</button></th>`).join("")}<th class="c-guardian">Guardian</th><th class="c-att"><button data-act="sort" data-v="att">Attendance${ic("sort","sm")}</button></th><th class="c-fee">Fees</th><th class="c-st">Status</th><th class="r">Actions</th></tr></thead><tbody id="st-body"></tbody></table></div>
  <div class="tfoot" id="st-foot"></div></section>`;
AFTER.students=drawStudents;
function stRows(){const f=S.f,q=S.q.trim().toLowerCase(),{k,d}=S.sort;
  return ST.filter(s=>(!q||s.name.toLowerCase().includes(q)||s.no.toLowerCase().includes(q))&&(!f.cls||s.cls==f.cls)&&(!f.sec||s.sec===f.sec)&&(!f.fee||s.fee===f.fee)&&(!f.st||s.st===f.st)&&(!f.low||s.att<85))
    .sort((a,b)=>d*(k==="name"?a.name.localeCompare(b.name):k==="cls"?(a.cls-b.cls||a.sec.localeCompare(b.sec)):a.att-b.att)||a.id-b.id)}
function drawStudents(){
  if(!$("#st-body"))return;
  const rows=stRows(),per=10,pages=Math.max(1,Math.ceil(rows.length/per));S.page=Math.min(Math.max(1,S.page),pages);
  const sl=rows.slice((S.page-1)*per,S.page*per),f=S.f,fmt=n=>n.toLocaleString("en-IN");
  $("#st-body").innerHTML=sl.length?sl.map(s=>`<tr data-sid="${s.id}" class="${S.sel.has(s.id)?"sel":""}"><td class="x"><input type="checkbox" data-sel="${s.id}" ${S.sel.has(s.id)?"checked":""} aria-label="Select ${s.name}"></td>
    <td><div class="who"><span class="avatar">${ini(s.name)}</span><div><b>${s.name}</b><small>${s.no}<span class="pc"> · Class ${s.cls} · ${s.sec}</span></small></div></div></td>
    <td class="x">Class ${s.cls} · ${s.sec}</td><td class="x c-guardian">${s.guardian}</td>
    <td class="x c-att"><div class="mini"><span class="bar"><i class="${s.att<80?"bad":s.att<85?"warn":""}" style="width:${s.att}%"></i></span><span class="num">${s.att}%</span></div></td>
    <td class="c-fee">${feeChip(s)}</td><td class="x c-st">${stChip(s)}</td>
    <td class="x"><div class="ra"><button class="btn icon sm" aria-label="View" data-act="student" data-v="${s.id}">${ic("eye")}</button><button class="btn icon sm" aria-label="Edit" data-act="na" data-t="Edit opens the same step form, filled in">${ic("pencil")}</button><button class="btn icon sm" aria-label="More" data-act="na" data-t="More: message guardian, change section, withdraw">${ic("more")}</button></div></td></tr>`).join("")
    :`<tr><td colspan="8"><div class="empty">No students match these filters. <button class="link" data-act="clearF">Clear filters</button></div></td></tr>`;
  $("#st-foot").innerHTML=`<span>Showing ${rows.length?(S.page-1)*per+1:0}–${Math.min(S.page*per,rows.length)} of ${fmt(rows.length)}</span><span class="sp"></span><button class="btn sm" data-act="pg" data-v="-1" ${S.page===1?"disabled":""}>Previous</button><span class="num">Page ${S.page} of ${pages}</span><button class="btn sm" data-act="pg" data-v="1" ${S.page===pages?"disabled":""}>Next</button>`;
  const none=!f.cls&&!f.sec&&!f.fee&&!f.st&&!f.low&&!S.q;
  $("#st-views").innerHTML=[["all","All",ST.length,"",none],["overdue","Fee overdue",cnt(s=>s.fee==="overdue"),"var(--red)",f.fee==="overdue"],["low","Low attendance",cnt(s=>s.att<85),"var(--amber)",f.low],["withdrawn","Withdrawn",cnt(s=>s.st==="withdrawn"),"var(--faint)",f.st==="withdrawn"]]
    .map(([v,t,n,c,on])=>`<button class="view" data-act="view" data-v="${v}" aria-pressed="${!!on}">${c?`<i class="d" style="background:${c}"></i>`:""}${t}<b class="num">${fmt(n)}</b></button>`).join("");
  $$("#st-card .fsel").forEach(l=>{const s=$("select",l);s.value=f[s.dataset.f];l.classList.toggle("on",!!s.value)});
  const m=(f.st?1:0)+(f.low?1:0),b=$("#st-more");b.hidden=!m;b.textContent=m;
  const n=S.sel.size;$("#st-card").classList.toggle("picking",n>0);
  if(n)$("#st-bulk").innerHTML=`<button class="btn icon sm ghost" data-act="clearSel" aria-label="Clear selection">${ic("x")}</button><b><span class="num">${fmt(n)}</span> selected</b>${n<rows.length?`<button class="link" data-act="selAll">Select all ${fmt(rows.length)}</button>`:""}<span class="sp"></span><button class="btn sm" data-act="toastv" data-v="Message drafted to ${fmt(n)} guardians">${ic("chat")}<span>Message guardians</span></button><button class="btn sm" data-act="export" data-v="Excel">${ic("download")}<span>Export</span></button>`;
  $$("#st-table th button").forEach(b=>{const on=b.dataset.v===S.sort.k;b.classList.toggle("on",on);$("use",b).setAttribute("href",on?(S.sort.d>0?"#up":"#down"):"#sort")});
  const all=sl.length>0&&sl.every(s=>S.sel.has(s.id));$("#st-all").checked=all;$("#st-all").indeterminate=!all&&sl.some(s=>S.sel.has(s.id));
  dds();
}
function filterPane(){const f=S.f;return `<div class="panel narrow"><div class="oh"><h2>More filters</h2>${xbtn}</div><div class="ob">
  <div class="fld"><label>Academic year</label><label class="inp">${ic("calendar")}<select><option>2026–27</option><option>2025–26</option></select></label></div>
  <div class="fld"><span class="lab">Enrolment</span>${seg("mfSt",f.st,[["","All"],["enrolled","Enrolled"],["withdrawn","Withdrawn"]])}</div>
  <div class="fld"><label class="sw"><input type="checkbox" data-mf="low" ${f.low?"checked":""}>Attendance below 85%</label></div>
  <p class="note">Class, Section and Fees are on the table bar because they are used most.</p></div>
  <div class="of"><button class="btn ghost" data-act="clearF">Clear all</button><span class="sp"></span><button class="btn primary" data-close>Show ${stRows().length.toLocaleString("en-IN")} students</button></div></div>`}
/* student profile: centred, tabbed */
const STABS=[["overview","Overview"],["attendance","Attendance"],["fees","Fees"],["results","Results"],["family","Family"],["activity","Activity"]];
const tile=(l,v,c="")=>`<div class="box tile"><small>${l}</small><b class="num">${v}</b>${c}</div>`;
const kv=rows=>`<dl class="kv lined">${rows.map(([k,v])=>`<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>`;
const teacherOf=s=>SECTIONS[(s.cls-1)*3+"ABC".indexOf(s.sec)].teacher;
const grade=p=>p>=91?"A1":p>=81?"A2":p>=71?"B1":p>=61?"B2":p>=51?"C1":p>=41?"C2":p>=33?"D":"E";
const stuMarks=(s,x)=>EXAMS[x].sheets.map(([sub,t,done],i)=>{const pct=48+((s.id*13+i*29+x*7)%50);return {sub,t,done,pct,avg:58+((s.cls*7+i*11+x*5)%24),m:Math.round(pct*EXAMS[x].max/100)}});
const SDAYS=(()=>{const out=[],d=new Date(2026,11,3);while(out.length<20){if(d.getDay()%6)out.unshift(d.getDate()+" "+["Nov","Dec"][d.getMonth()-10]);d.setDate(d.getDate()-1)}return out})();
const stuDays=s=>SDAYS.map((_,i)=>{const r=(s.id*7+i*13)%100;return r<100-s.att?(r%3?"a":"h"):""});
const mail=n=>n.toLowerCase().replace(/\s+/g,".")+"@example.com";
const STU={
  overview:s=>{const mk=stuMarks(s,0),avg=Math.round(mk.reduce((a,m)=>a+m.pct,0)/mk.length),lv=s.id%4;
    return `<div class="tiles">${tile("Attendance this term",s.att+"%",s.att<85?chip("warn","Below target","alert"):chip("ok","On target"))}${tile("Fee balance",s.fee==="paid"?"₹0":inr(s.bal),feeChip(s))}${tile("Unit Test 1",avg+"%",chip("info","Grade "+grade(avg),"award"))}${tile("Leave this year",lv+(lv===1?" day":" days"),chip("idle",lv?"All approved":"None taken","leave"))}</div>
    <div class="two split"><div><div class="sect">Details</div>${kv([["Student number",s.no],["Class",`Class ${s.cls} · ${s.sec}`],["Class teacher",teacherOf(s)],["Roll number",1+s.id%36],["Academic year","2026–27"],["Admitted on",`${1+s.id%9} Apr ${2026-((s.cls-1)%5)}`],["Enrolment",stChip(s)]])}</div>
    <div><div class="sect">Primary guardian</div><div class="rows"><div class="row"><span class="avatar">${ini(s.guardian)}</span><div class="tx"><b>${s.guardian}</b><small>Parent · primary contact</small></div><button class="btn icon sm" aria-label="Email" data-act="toastv" data-v="Email draft opened">${ic("mail")}</button><button class="btn icon sm" aria-label="Message" data-act="toastv" data-v="Message draft opened">${ic("chat")}</button></div></div>
    <div class="sect">Latest</div><div class="rows feed">${[[s.fee==="paid"?"ok":"bad","wallet",s.fee==="paid"?`Term 2 fee of ${inr(s.bal)} paid`:`Term 2 fee of ${inr(s.bal)} not paid`,s.fee==="paid"?"By UPI, receipt sent":"Tuition, "+(s.fee==="overdue"?s.late+" days late":"due 10 Dec"),"fees"],[s.att<85?"warn":"ok","attend",`Attendance at ${s.att}%`,s.att<85?"Below the 90% target":"On target this term","attendance"],["info","award",`Unit Test 1: ${avg}%, grade ${grade(avg)}`,"Published 22 Sep","results"]].map(([k,i,a,b,t])=>`<div class="row"><span class="sig ${k}">${ic(i,"duo")}</span><div class="tx"><b>${a}</b><small>${b}</small></div><button class="btn icon sm ghost" aria-label="Open" data-act="stuTab" data-v="${t}">${ic("right")}</button></div>`).join("")}</div></div></div>`},
  attendance:s=>{const days=stuDays(s),total=142,ab=Math.round(total*(100-s.att)/100),late=s.id%6,lv=s.id%4,mon=["Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"].map((m,i)=>[m,Math.min(100,Math.max(60,s.att+((s.id+i*5)%9)-4))]),miss=days.map((k,i)=>[k,SDAYS[i]]).filter(d=>d[0]).reverse().slice(0,3);
    return `<div class="tiles">${tile("Present",total-ab,chip("ok",s.att+"% of days"))}${tile("Absent",ab,ab>14?chip("bad","Above limit","alert"):chip("idle","Within limit"))}${tile("Late",late,chip(late>3?"warn":"idle","After 8:15","clock"))}${tile("On leave",lv,chip("info","Approved","leave"))}</div>
    <div class="two split"><div><div class="sect">By month</div><div class="mcols" style="--t:75">${mon.map(([m,v])=>`<div data-tip="${m}\n${v}% present"><span class="v num">${v}</span><i class="${v<85?"warn":""}" style="--h:${(v-60)*2.5}"></i></div>`).join("")}<u></u></div><div class="mlab">${mon.map(([m])=>`<span>${m}</span>`).join("")}</div><p class="note">Dashed line: 90% target. Scale starts at 60%.</p></div>
    <div><div class="sect">Last 20 school days</div><div class="strip">${days.map((k,i)=>`<i class="${k}" data-tip="${SDAYS[i]}\n${k==="a"?"Absent":k==="h"?"Half day":"Present"}"></i>`).join("")}</div><div class="legend" style="margin-top:8px"><span><i style="background:var(--chart-1)"></i>Present</span><span><i style="background:var(--amber)"></i>Half day</span><span><i style="background:var(--red)"></i>Absent</span></div>
    <div class="sect">Days missed lately</div><div class="rows">${miss.map(([k,d],i)=>`<div class="row"><span class="date"><small>${d.split(" ")[1].toUpperCase()}</small><b>${d.split(" ")[0]}</b></span><div class="tx"><b>${k==="a"?"Absent":"Half day"}</b><small>${i%2&&lv?"Leave approved, medical":"No leave filed"}</small></div>${i%2&&lv?chip("info","On leave","leave"):chip("bad","No leave filed","alert")}</div>`).join("")||`<div class="empty" style="padding:18px 0">No days missed in the last 20.</div>`}</div></div></div>`},
  fees:s=>{const b=s.bal,paid=s.fee==="paid",inv=[["Term 2",s.fee==="due"?"10 Dec":"10 Sep",s.id+900,paid],["Term 1","10 Jun",s.id+100,true]];
    return `<div class="tiles t3">${tile("Billed, 2026–27",inr(b*2))}${tile("Paid",inr(paid?b*2:b),chip("ok",paid?"2 of 2 invoices":"1 of 2 invoices"))}${tile("Balance",paid?"₹0":inr(b),feeChip(s))}</div>
    <div class="sect">Invoices</div><div class="tw flat"><table><thead><tr><th>Invoice</th><th>For</th><th class="r">Amount</th><th>Due</th><th>Status</th><th class="r">Actions</th></tr></thead><tbody>${inv.map(([t,due,no,ok])=>`<tr><td><b>INV-${String(no).padStart(4,"0")}</b></td><td>Tuition · ${t}</td><td class="r num">${inr(b)}</td><td>${due}</td><td>${ok?chip("ok","Paid"):feeChip(s)}</td><td><div class="ra">${ok?`<button class="btn sm fix" data-act="toastv" data-v="Receipt opened">Receipt</button>`:`<button class="btn sm fix" data-act="pay" data-v="${s.id}">Record</button>`}</div></td></tr>`).join("")}</tbody></table></div>
    <div class="sect">Payments</div><div class="rows">${(paid?[["2 Sep","UPI"],["6 Jun","Bank transfer"]]:[["6 Jun","Bank transfer"]]).map(([d,m],i)=>`<div class="row"><span class="sig ok">${ic("rupee","duo")}</span><div class="tx"><b class="num">${inr(b)}</b><small>${m} · receipt RC-${String(s.id*2+i+300).padStart(4,"0")}</small></div><time>${d} 2026</time></div>`).join("")}</div>`},
  results:s=>{const x=S.stu.exam,E=EXAMS[x],mk=stuMarks(s,x),done=mk.filter(m=>m.done),tot=done.reduce((a,m)=>a+m.m,0),pct=Math.round(tot/(done.length*E.max)*100),av=Math.round(done.reduce((a,m)=>a+m.avg,0)/done.length);
    return `<div class="rowline">${seg("stuExam",x,EXAMS.map(e=>[e.id,e.name]))}<span class="sp"></span>${E.published?chip("ok","Published"):chip("warn","Marks pending","clock")}</div>
    <div class="tiles t3">${tile("Total",`${tot}<small class="of2">/${done.length*E.max}</small>`)}${tile("Score",pct+"%",chip("info","Grade "+grade(pct),"award"))}${tile("Class average",av+"%",chip(pct>=av?"ok":"warn",pct>=av?`${pct-av} points above`:`${av-pct} points below`,pct>=av?"trend":"alert"))}</div>
    <div class="sect">By subject</div>${hb(mk.map(m=>m.done?{l:m.sub,w:m.pct,m:m.avg,t:`${m.m}/${E.max}`,tip:`${m.sub}\n${m.m} of ${E.max}, grade ${grade(m.pct)}\nClass average ${m.avg}%`,k:m.pct<50?"warn":""}:{l:m.sub,w:0,t:"Pending",tip:`${m.sub}\nMarks not entered yet by ${m.t}`}))}<p class="note">The small line on each bar is the class average.</p>`},
  family:s=>{const ln=s.guardian.split(" ")[1],g2=GN[(s.id*7+5)%12]+" "+ln,sib=ST.filter(x=>x.guardian===s.guardian&&x.id!==s.id).slice(0,3),card=(n,r,pr,i)=>`<div class="box gcard"><div class="who"><span class="avatar">${ini(n)}</span><div><b>${n}</b><small>${r}</small></div>${pr?chip("ok","Primary contact"):""}</div>${kv([["Phone",`+91 98100 ${String(10000+s.id*7+i).slice(-5)}`],["Email",mail(n)],["Can pick up","Yes"]])}<div class="gact"><button class="btn sm fix" data-act="toastv" data-v="Email draft opened">${ic("mail")}Email</button><button class="btn sm fix" data-act="toastv" data-v="Message draft opened">${ic("chat")}Message</button></div></div>`;
    return `<div class="two">${card(s.guardian,"Parent",1,0)}${card(g2,"Parent",0,3)}</div>
    <div class="sect">Brothers and sisters at this school</div><div class="rows">${sib.map(x=>`<div class="row"><span class="avatar">${ini(x.name)}</span><div class="tx"><b>${x.name}</b><small>${x.no} · Class ${x.cls} · ${x.sec}</small></div>${feeChip(x)}<button class="btn sm fix" data-act="student" data-v="${x.id}">Open</button></div>`).join("")||`<div class="empty" style="padding:18px 0">None at this school.</div>`}</div>`},
  activity:s=>{const b=inr(s.bal);return `<div class="rows feed tline">${[...(s.fee==="overdue"?[["bad","send","Fee reminder sent to "+s.guardian,"Term 2 tuition, "+b,"1 Dec"]]:[]),...(s.fee==="paid"?[["ok","rupee","Payment of "+b+" recorded","Term 2 tuition, by front office","2 Sep"]]:[]),["info","award","Unit Test 1 result published","Visible to the family","22 Sep"],["","attend","Attendance report sent","Monthly report for August","1 Sep"],["ok","rupee","Payment of "+b+" recorded","Term 1 tuition, by front office","6 Jun"],["","link",s.guardian+" linked as parent","Primary contact","4 Apr"],["","class",`Enrolled in Class ${s.cls} · ${s.sec}`,"Academic year 2026–27","4 Apr"],["","userplus","Student record created",s.no,"4 Apr"]].map(([k,i,a,b2,t])=>`<div class="row"><span class="sig ${k}">${ic(i,"duo")}</span><div class="tx"><b>${a}</b><small>${b2}</small></div><time>${t} 2026</time></div>`).join("")}</div>`},
};
function studentModal(){const s=ST.find(x=>x.id===S.stu.id),rows=stRows(),ix=rows.findIndex(x=>x.id===s.id);
  return `<div class="modal stu"><div class="phero"><span class="avatar">${ini(s.name)}</span><div class="ph-t"><b>${s.name}</b><small>${s.no} · Class ${s.cls} · ${s.sec} · Class teacher ${teacherOf(s)}</small><div class="ph-c">${stChip(s)}${feeChip(s)}</div></div><button class="btn sm" data-act="toastv" data-v="Message draft opened">${ic("chat")}<span>Message</span></button><button class="btn sm" data-act="na" data-t="Edit opens the same step form, filled in">${ic("pencil")}<span>Edit</span></button><button class="btn icon sm" data-close aria-label="Close">${ic("x")}</button></div>
  <div class="tabs stabs" role="tablist">${STABS.map(([k,t])=>`<button role="tab" data-act="stuTab" data-v="${k}" aria-selected="${k===S.stu.tab}">${t}</button>`).join("")}</div>
  <div class="ob" id="stu-body">${STU[S.stu.tab](s)}</div>
  <div class="of">${ix>=0?`<span class="num" style="color:var(--muted)">${ix+1} of ${rows.length.toLocaleString("en-IN")}</span>`:""}<span class="sp"></span><button class="btn sm fix" data-act="stuNav" data-v="-1" ${ix<=0?"disabled":""}>${ic("left","sm")}Previous</button><button class="btn sm fix" data-act="stuNav" data-v="1" ${ix<0||ix>=rows.length-1?"disabled":""}>Next${ic("right","sm")}</button></div></div>`}
function openStudent(id,tab){S.stu={id:+id,tab:tab||"overview",exam:0};show(studentModal())}

/* fees */
SCREEN.fees=()=>{
  const od=cnt(s=>s.fee==="overdue"),due=cnt(s=>s.fee==="due"),tab=S.feeTab;let body="";
  if(tab==="overview")body=`<div class="grid g4">${kpi({i:"receipt",l:"Billed",v:"₹"+N(1.88,2)+" Cr",f:ST.length.toLocaleString("en-IN")+" invoices"})}${kpi({i:"ok",l:"Collected",d:"+4%",v:"₹"+N(1.63,2)+" Cr",f:`<span class="bar"><i style="width:87%"></i></span>87%`})}${kpi({i:"clock",k:"warn",l:"Not yet due",v:"₹"+N(11.1,1)+" L",f:due+" invoices"})}${kpi({i:"alert",k:"bad",l:"Overdue",v:"₹"+N(14.2,1)+" L",f:od+" invoices",s:[9.8,10.4,11.9,12.2,13.1,13.6,14.2]})}</div>
    <div class="grid g21">${feeCard()}${card("How old is the overdue money",`<div class="headline"><b class="num">₹6.3 L</b><span>is more than 30 days late</span></div>`+hb([["Not yet due",11.1,"rest"],["1–30 days late",7.9,"warn"],["31–60 days late",4.1,"warn"],["Over 60 days late",2.2,"bad"]].map(([l,v,k])=>({l,w:v/11.1*100,k,t:"₹"+v+" L"}))),"","fill")}</div>
    <div class="grid g2">${card("Collection by class",hb([["Class 6",71],["Class 9",78],["Class 11",81],["Class 7",84],["Class 10",86]].map(([l,v])=>({l,w:v,t:v+"%",k:v<80?"warn":"",flag:v<80})))+`<p class="note">Lowest five first.</p>`)}
    ${card("How families pay",`<div class="headline"><b class="num">62%</b><span>of payments are online</span></div><div class="stack">${[["UPI",41,"var(--c1)"],["Bank transfer",21,"var(--c2)"],["Cash",24,"var(--c3)"],["Cheque",14,"var(--c4)"]].map(([l,v,c])=>`<i style="width:${v}%;background:${c}" data-tip="${l}\n${v}% of payments"></i>`).join("")}</div><div class="mix">${[["UPI",41,"var(--c1)"],["Bank transfer",21,"var(--c2)"],["Cash",24,"var(--c3)"],["Cheque",14,"var(--c4)"]].map(([l,v,c])=>`<span><i style="background:${c}"></i></span><span>${l}</span><small class="num">₹${(1.63*v).toFixed(1)} L</small><b class="num">${v}%</b>`).join("")}</div>`)}</div>
    ${card("Longest overdue",`<div class="rows">${ST.filter(s=>s.fee==="overdue").sort((a,b)=>b.late-a.late).slice(0,4).map(s=>`<div class="row"><span class="avatar">${ini(s.name)}</span><div class="tx"><b>${s.name}</b><small>Class ${s.cls} · ${s.sec} · ${inr(s.bal)}</small></div>${feeChip(s)}<button class="btn sm fix" data-act="pay" data-v="${s.id}">Record</button></div>`).join("")}</div>`,`<button class="link" data-act="feeTab" data-v="invoices">All invoices${ic("right","sm")}</button>`)}`;
  if(tab==="invoices")body=`<section class="card" id="inv-card"><div class="views" id="inv-views"></div><div class="tool"><label class="tsearch">${ic("search")}<span class="sr">Search</span><input id="inv-q" placeholder="Student or invoice number" value="${S.inv.q}"></label><label class="fsel">Class<select data-inv="cls"><option value="">All</option>${Array.from({length:12},(_,i)=>`<option>${i+1}</option>`).join("")}</select></label><span class="sp"></span><div class="menu"><button class="btn" data-menu>${ic("download")}<span>Export</span>${ic("down","sm")}</button><div class="pop">${["Excel","CSV","Print or PDF"].map(t=>`<button data-act="export" data-v="${t}">${ic("download")}${t}</button>`).join("")}</div></div></div>
    <div class="tw"><table class="cards"><thead><tr><th>Student</th><th>Invoice</th><th>Due</th><th class="r">Balance</th><th>Status</th><th class="r">Actions</th></tr></thead><tbody id="inv-body"></tbody></table></div><div class="tfoot" id="inv-foot"></div></section>`;
  if(tab==="payments")body=`<section class="card"><div class="tw" style="border-top:0;border-radius:18px"><table class="cards"><thead><tr><th>Date</th><th>Student</th><th>Paid by</th><th class="r">Amount</th><th>Receipt</th><th class="r">Actions</th></tr></thead><tbody>${ST.filter(s=>s.fee==="paid").slice(0,8).map((s,i)=>`<tr><td class="x">${3-(i>>1)} Dec</td><td><div class="who"><span class="avatar">${ini(s.name)}</span><div><b>${s.name}</b><small>Class ${s.cls} · ${s.sec}</small></div></div></td><td class="x">${["UPI","Cash","Bank transfer","Cheque"][i%4]}</td><td class="r num"><b>${inr(s.bal)}</b></td><td class="x">RC-${2400+i}</td><td class="wide"><div class="ra"><button class="btn sm fix" data-act="toastv" data-v="Receipt RC-${2400+i} downloaded">Receipt</button></div></td></tr>`).join("")}</tbody></table></div></section>`;
  if(tab==="structure")body=`<div class="grid g4">${[["Classes 1–3",12000,6000],["Classes 4–7",18000,7500],["Classes 8–11",34000,8500],["Class 12",42500,8500]].map(([c,t,a])=>`<section class="card"><div class="chead"><h2>${c}</h2></div><div class="cbody"><dl class="kv"><dt>Tuition, per term</dt><dd class="num">${inr(t)}</dd><dt>Annual development</dt><dd class="num">${inr(a)}</dd><dt>Terms</dt><dd>2</dd></dl></div></section>`).join("")}</div>`;
  if(tab==="gateway")body=card("Razorpay",`<dl class="kv" style="max-width:420px"><dt>Status</dt><dd>${chip("ok","Connected")}</dd><dt>Mode</dt><dd>${chip("info","Test mode")}</dd><dt>Last webhook</dt><dd>3 Dec, 16:42</dd></dl>`);
  return `${head(["Finance","Fees"],"Fees and payments",`<button class="btn" data-act="remind">${ic("send")}<span>Remind overdue</span></button><button class="btn primary" data-act="pay">${ic("rupee")}<span>Record payment</span></button>`)}
  <div class="tabs">${[["overview","Overview"],["invoices","Invoices",ST.length],["payments","Payments"],["structure","Fee structure"],["gateway","Gateway"]].map(([v,t,n])=>`<button data-act="feeTab" data-v="${v}" aria-selected="${v===tab}">${t}${n?` <span class="n num">${n.toLocaleString("en-IN")}</span>`:""}</button>`).join("")}</div>${body}`;
};
AFTER.fees=drawInv;
function drawInv(){
  if(!$("#inv-body"))return;const f=S.inv,q=f.q.trim().toLowerCase(),per=8;
  const rows=ST.filter(s=>(!f.status||s.fee===f.status)&&(!f.cls||s.cls==f.cls)&&(!q||s.name.toLowerCase().includes(q)||("inv-"+(s.id+900)).includes(q))).sort((a,b)=>(a.fee==="overdue"?-a.late:0)-(b.fee==="overdue"?-b.late:0));
  const pages=Math.max(1,Math.ceil(rows.length/per));f.page=Math.min(Math.max(1,f.page),pages);
  $("#inv-body").innerHTML=rows.slice((f.page-1)*per,f.page*per).map(s=>`<tr><td><div class="who"><span class="avatar">${ini(s.name)}</span><div><b>${s.name}</b><small>Class ${s.cls} · ${s.sec}</small></div></div></td><td class="x">INV-${String(s.id+900).padStart(4,"0")}<br><small style="color:var(--muted)">Tuition · Term 2</small></td><td class="x">${s.fee==="overdue"?["10 Nov","10 Nov","10 Oct","10 Sep"][s.id%4]:"10 Dec"}</td><td class="r num"><b>${s.fee==="paid"?"₹0":inr(s.bal)}</b></td><td class="wide">${feeChip(s)}</td><td class="wide"><div class="ra">${s.fee==="paid"?`<button class="btn sm fix" data-act="toastv" data-v="Receipt downloaded">Receipt</button>`:`<button class="btn sm fix" data-act="pay" data-v="${s.id}">Record</button><button class="btn icon sm" aria-label="Remind" data-act="toastv" data-v="Reminder sent to ${s.guardian}">${ic("send")}</button>`}</div></td></tr>`).join("")||`<tr><td colspan="6"><div class="empty">No invoices match.</div></td></tr>`;
  $("#inv-foot").innerHTML=`<span>Showing ${rows.length?(f.page-1)*per+1:0}–${Math.min(f.page*per,rows.length)} of ${rows.length.toLocaleString("en-IN")}</span><span class="sp"></span><button class="btn sm" data-act="invPg" data-v="-1" ${f.page===1?"disabled":""}>Previous</button><span class="num">Page ${f.page} of ${pages}</span><button class="btn sm" data-act="invPg" data-v="1" ${f.page===pages?"disabled":""}>Next</button>`;
  $("#inv-views").innerHTML=[["","All",ST.length,""],["overdue","Overdue",cnt(s=>s.fee==="overdue"),"var(--red)"],["due","Due",cnt(s=>s.fee==="due"),"var(--amber)"],["paid","Paid",cnt(s=>s.fee==="paid"),"var(--chart-1)"]].map(([v,t,n,c])=>`<button class="view" data-act="invView" data-v="${v}" aria-pressed="${f.status===v}">${c?`<i class="d" style="background:${c}"></i>`:""}${t}<b class="num">${n.toLocaleString("en-IN")}</b></button>`).join("");
  const s=$("#inv-card select");s.value=f.cls;s.parentNode.classList.toggle("on",!!f.cls);
}
function payModal(s){return `<div class="modal"><div class="oh"><h2>Record payment</h2>${xbtn}</div><div class="ob">
  <div class="box tint" style="display:flex;gap:12px;align-items:center;margin-bottom:16px"><span class="avatar">${ini(s.name)}</span><div style="flex:1"><b>${s.name}</b><br><small style="color:var(--muted)">Class ${s.cls} · ${s.sec} · INV-${String(s.id+900).padStart(4,"0")} · Tuition Term 2</small></div><div style="text-align:right"><small style="color:var(--muted)">Balance</small><br><b class="num" style="font-size:17px">${inr(s.bal)}</b></div></div>
  <div class="two"><div class="fld"><label>Amount</label><label class="inp">${ic("rupee")}<input value="${s.bal.toLocaleString("en-IN")}"></label></div><div class="fld"><label>Date</label><label class="inp">${ic("calendar")}<input value="3 Dec 2026"></label></div></div>
  <div class="fld"><span class="lab">Paid by</span>${seg("segOnly","Cash",["Cash","Cheque","Bank transfer","UPI"])}</div>
  <label class="sw"><input type="checkbox" checked>Send the receipt to ${s.guardian}</label></div>
  <div class="of"><button class="btn" data-close>Cancel</button><button class="btn primary" data-act="paySave" data-v="${s.id}">${ic("check")}Save payment</button></div></div>`}
function remindModal(){const od=cnt(s=>s.fee==="overdue"),skip=Math.round(od*.3);return `<div class="modal"><div class="oh"><h2>Remind ${od} families</h2>${xbtn}</div><div class="ob"><div class="fld"><span class="lab">Send by</span>${seg("segOnly","WhatsApp",["WhatsApp","SMS","Email"])}</div><div class="box"><dl class="kv"><dt>Overdue invoices</dt><dd class="num">${od}</dd><dt>Total overdue</dt><dd class="num">₹14.2 L</dd><dt>Reminded in the last 7 days</dt><dd class="num">${skip} (skipped)</dd></dl></div></div><div class="of"><button class="btn" data-close>Cancel</button><button class="btn primary" data-act="toastv" data-v="${od-skip} reminders sent" data-closeafter>${ic("send")}Send ${od-skip} reminders</button></div></div>`}

/* attendance */
const TEACH=["Leena Das","Arvind Rao","Maya Pinto","Suresh Negi","Farah Khan","Ritu Bhatt","Nitin Joshi","Geeta Rawat","Imran Ali","Sonal Mehta","Kiran Bisht","Pallavi Rana"];
const SECTIONS=[];for(let c=1;c<=12;c++)for(const s of "ABC"){const m=ST.filter(x=>x.cls===c&&x.sec===s&&x.st==="enrolled"),k=SECTIONS.length,p=Math.min(100,Math.round(m.reduce((a,x)=>a+x.att,0)/m.length+((k*5)%7)-3)),ab=Math.round(m.length*(100-p)/100);SECTIONS.push({c,s,n:m.length,p:(c===6&&s==="B")?82:p,ab:(c===6&&s==="B")?6:ab,late:(k*3)%4,teacher:TEACH[k%12],marked:!((c===3&&s==="B")||(c===11&&s==="C"))})}
SCREEN.attendance=()=>{
  const rows=SECTIONS.filter(x=>!S.attLow||x.p<90).sort((a,b)=>a.marked-b.marked||a.p-b.p),show=S.attAll?rows:rows.slice(0,9),abs=ST.filter(s=>s.att<80).slice(0,5);
  return `${head(["Operations","Attendance"],"Attendance",`<div class="segm"><button data-act="na" data-t="Shows the day before">${ic("left","sm")}</button><button aria-pressed="true">Thu, 3 Dec</button><button data-act="na" data-t="Tomorrow has no records yet">${ic("right","sm")}</button></div><button class="btn" data-act="export" data-v="Excel">${ic("download")}<span>Export</span></button>`)}
  <div class="grid g5">${kpi({i:"ok",l:"Present",v:N(1159),f:"94.2% of enrolled",s:[93.1,94,92.4,91.2,93.6,94.2]})}${kpi({i:"no",k:"bad",l:"Absent",v:N(72),f:"41 with no leave filed"})}${kpi({i:"clock",k:"warn",l:"Late",v:N(14),f:"After 8:15"})}${kpi({i:"leave",k:"info",l:"On leave",v:N(9),f:"Approved"})}${kpi({i:"alert",k:"warn",l:"Not marked",v:N(2),f:"Classes waiting"})}</div>
  <div class="grid g21"><section class="card"><div class="chead" style="padding-bottom:12px"><h2>By class today</h2><label class="sw" style="font-size:13px"><input type="checkbox" data-att="low" ${S.attLow?"checked":""}>Below target only</label></div>
    <div class="tw"><table class="cards"><thead><tr><th>Class</th><th>Class teacher</th><th>Present</th><th class="r">Absent</th><th class="r">Late</th><th>Status</th><th class="r">Actions</th></tr></thead><tbody>${show.map(x=>`<tr><td><b>Class ${x.c} · ${x.s}</b><span class="pc"><br><small style="color:var(--muted)">${x.teacher}</small></span></td><td class="x">${x.teacher}</td><td class="wide">${x.marked?`<div class="mini"><span class="bar"><i class="${x.p<85?"bad":x.p<90?"warn":""}" style="width:${x.p}%"></i></span><span class="num">${x.p}%</span></div>`:`<span style="color:var(--faint)">No record yet</span>`}</td><td class="r num x">${x.marked?x.ab:"–"}</td><td class="r num x">${x.marked?x.late:"–"}</td><td>${x.marked?(x.p<90?chip("warn","Below target","alert"):chip("ok","Marked")):chip("idle","Not marked")}</td><td class="x"><div class="ra">${x.marked?`<button class="btn sm fix" data-act="na" data-t="Opens the class register in a drawer">View</button>`:`<button class="btn sm fix" data-act="toastv" data-v="Reminder sent to ${x.teacher}">Remind</button>`}</div></td></tr>`).join("")}</tbody></table></div>
    <div class="tfoot"><span>Showing ${show.length} of ${rows.length} sections, lowest first</span><span class="sp"></span>${rows.length>9?`<button class="btn sm" data-act="attAll">${S.attAll?"Show fewer":"Show all"}</button>`:""}</div></section>
  <div style="display:flex;flex-direction:column;gap:14px;min-width:0">${card("Absent 3 days or more",`<div class="rows">${abs.map(s=>`<div class="row"><span class="avatar">${ini(s.name)}</span><div class="tx"><b>${s.name}</b><small>Class ${s.cls} · ${s.sec} · ${3+s.id%3} days in a row</small></div>${s.id%2?chip("info","On leave","leave"):chip("bad","No leave filed")}<button class="btn icon sm" aria-label="Contact guardian" data-act="toastv" data-v="Message drafted to ${s.guardian}">${ic("chat")}</button></div>`).join("")}</div>`)}
    ${card("Whole school, November",`<div class="heat" style="--n:7;grid-template-columns:repeat(7,minmax(0,1fr))">${["M","T","W","T","F","S","S"].map(d=>`<span class="h">${d}</span>`).join("")}${Array.from({length:36},(_,i)=>{const d=i-5,wk=i%7>4;return d<1||d>30?"<span></span>":wk?`<i style="--v:0;opacity:.4" data-tip="${d} Nov\nWeekend"></i>`:`<i style="--v:${Math.max(8,(88+((d*7)%9)-78)/22*100)}" data-tip="${d} Nov\n${88+((d*7)%9)}%"></i>`}).join("")}</div><div class="ramp">88%<i></i>97%</div>`)}</div></div>`;
};

/* leave */
SCREEN.leave=()=>{
  const all=LEAVES.filter(l=>l.role===S.leaveTab),rows=all.filter(l=>!S.leaveF||l.status===S.leaveF),c=k=>all.filter(l=>l.status===k).length,pend=r=>LEAVES.filter(l=>l.role===r&&l.status==="pending").length;
  const stc={pending:chip("warn","Pending"),approved:chip("ok","Approved"),rejected:chip("bad","Rejected","no")};
  return `${head(["Operations","Leave"],"Leave",`<button class="btn" data-act="goto" data-v="calendar">${ic("calendar")}<span>Leave calendar</span></button>`)}
  <div class="tabs">${[["student","Students"],["teacher","Teachers"]].map(([v,t])=>`<button data-act="leaveTab" data-v="${v}" aria-selected="${S.leaveTab===v}">${t} <span class="n num">${pend(v)}</span></button>`).join("")}</div>
  <div class="grid g4">${kpi({i:"clock",k:"warn",l:"Waiting for you",v:N(pend("student")+pend("teacher")),f:"Oldest is 13 days"})}${kpi({i:"ok",l:"Approved this month",v:N(LEAVES.filter(l=>l.status==="approved").length+12),f:"31 leave days"})}${kpi({i:"no",k:"bad",l:"Rejected",v:N(LEAVES.filter(l=>l.status==="rejected").length),f:"This month"})}${kpi({i:"teacher",k:"info",l:"Teachers out today",v:N(3),f:"2 covered, 1 open"})}</div>
  <section class="card"><div class="views">${[["pending","Pending",c("pending"),"var(--amber)"],["approved","Approved",c("approved"),"var(--chart-1)"],["rejected","Rejected",c("rejected"),"var(--red)"],["","All",all.length,""]].map(([v,t,n,col])=>`<button class="view" data-act="leaveF" data-v="${v}" aria-pressed="${S.leaveF===v}">${col?`<i class="d" style="background:${col}"></i>`:""}${t}<b class="num">${n}</b></button>`).join("")}</div>
  <div class="tw" style="margin-top:14px"><table class="cards"><thead><tr><th>${S.leaveTab==="student"?"Student":"Teacher"}</th><th>Leave</th><th>Dates</th><th>Reason</th><th>Asked on</th><th>Status</th><th class="r">Actions</th></tr></thead><tbody>${rows.map(l=>`<tr><td><div class="who"><span class="avatar">${ini(l.who)}</span><div><b>${l.who}</b><small>${l.cls}</small></div></div></td><td class="x">${l.type}</td><td class="wide"><b>${l.from}${l.from!==l.to?" – "+l.to:""}</b> <small style="color:var(--muted)">${l.days} day${l.days>1?"s":""}</small>${l.clash&&l.status==="pending"?" "+chip("warn","Clash","alert"):""}</td><td class="x" style="max-width:240px;overflow:hidden;text-overflow:ellipsis" data-tip="${l.reason}">${l.reason}</td><td class="x">${l.sub}</td><td>${stc[l.status]}</td><td class="wide"><div class="ra"><button class="btn sm fix" data-act="leaveOpen" data-v="${l.id}">${l.status==="pending"?"Review":"View"}</button></div></td></tr>`).join("")||`<tr><td colspan="7"><div class="empty">Nothing here. ${S.leaveF==="pending"?"You are all caught up.":""}</div></td></tr>`}</tbody></table></div></section>`;
};
function leaveModal(l){return `<div class="modal"><div class="oh"><h2>Leave request</h2>${l.status==="pending"?chip("warn","Pending"):l.status==="approved"?chip("ok","Approved"):chip("bad","Rejected","no")}${xbtn}</div><div class="ob">
  <div class="box tint" style="display:flex;gap:12px;align-items:center;margin-bottom:14px"><span class="avatar">${ini(l.who)}</span><div style="flex:1"><b>${l.who}</b><br><small style="color:var(--muted)">${l.cls} · asked by ${l.by} on ${l.sub}</small></div><div style="text-align:right"><b>${l.from}${l.from!==l.to?" – "+l.to:""}</b><br><small style="color:var(--muted)">${l.days} day${l.days>1?"s":""} · ${l.type}</small></div></div>
  ${l.clash?`<div class="warnbox">${ic("alert")}<span>${l.clash}</span></div>`:""}
  <div class="sect">Reason</div><p>${l.reason}</p>
  <div class="sect">${l.role==="teacher"?"Cover":"This term"}</div><dl class="kv">${l.role==="teacher"?`<dt>Periods to cover</dt><dd>5</dd><dt>Substitute</dt><dd>Not chosen yet</dd><dt>Casual leave left</dt><dd>4 of 8 days</dd>`:`<dt>Attendance</dt><dd>91%</dd><dt>Leave already taken</dt><dd>3 days</dd><dt>Class teacher</dt><dd>Recommended</dd>`}</dl>
  ${l.status==="pending"?`<div class="fld" style="margin:16px 0 0"><label>Note to ${l.by.toLowerCase()} (optional)</label><textarea class="inp" placeholder="Shown with the decision"></textarea></div>`:""}</div>
  <div class="of">${l.status==="pending"?`<button class="btn danger" data-act="leaveDo" data-v="${l.id}" data-s="rejected">Reject</button><span class="sp"></span><button class="btn" data-close>Later</button><button class="btn primary" data-act="leaveDo" data-v="${l.id}" data-s="approved">${ic("check")}Approve</button>`:`<button class="btn" data-close>Close</button>`}</div></div>`}

/* exams */
SCREEN.exams=()=>{
  const e=EXAMS[S.exam],subs=e.sheets.map(s=>s[0]),sample=ST.filter(s=>s.cls===8&&s.sec==="A").slice(0,7);
  const grade=p=>p>90?["A1","ok"]:p>80?["A2","ok"]:p>70?["B1","info"]:p>60?["B2","info"]:p>50?["C1","warn"]:p>40?["C2","warn"]:["D","bad"];
  const dist=[["A1",38],["A2",61],["B1",74],["B2",52],["C1",31],["C2",14],["D",6],["E",2]],mx=74;
  return `${head(["Operations","Exams and results"],"Exams and results",`<button class="btn primary" data-act="na" data-t="New exam opens as a step form: details, classes, subjects, review">${ic("plus")}<span>New exam</span></button>`)}
  <div class="grid g4">${kpi({i:"award",l:"Exams this year",v:N(EXAMS.length),f:"2026–27"})}${kpi({i:"ok",l:"Published",v:N(EXAMS.filter(x=>x.published).length),f:"Visible to families"})}${kpi({i:"pencil",k:"warn",l:"Mark sheets pending",v:N(EXAMS.reduce((a,x)=>a+x.sheets.filter(s=>!s[2]).length,0)),f:"Across all exams"})}${kpi({i:"trend",l:"Pass rate",d:"+2%",v:N(96)+"%",f:"Unit Test 1",s:[91,93,92,94,96]})}</div>
  <div class="grid g2">${EXAMS.map(x=>{const done=x.sheets.filter(s=>s[2]).length,all=done===x.sheets.length;return `<section class="card"><div class="chead"><h2>${x.name}</h2>${x.published?chip("ok","Published"):all?chip("info","Ready to publish"):chip("warn","Marks pending")}</div><div class="cbody"><div class="f" style="display:flex;gap:10px;align-items:center;color:var(--muted);font-size:13px;margin-bottom:10px">${x.date} · ${x.max} marks<span class="bar"><i style="width:${done/x.sheets.length*100}%"></i></span><b class="num" style="color:var(--ink)">${done}/${x.sheets.length}</b></div>
    <div class="rows">${x.sheets.map((s,i)=>`<div class="row" style="padding:7px 0"><div class="tx"><b>${s[0]}</b><small>${s[1]}</small></div>${s[2]?chip("ok","Entered"):`${chip("warn","Pending")}<button class="btn sm fix" data-act="sheet" data-v="${x.id}" data-i="${i}">Mark done</button>`}</div>`).join("")}</div></div>
    <div class="of" style="border-radius:0 0 18px 18px"><button class="btn" data-act="exam" data-v="${x.id}">Result sheet</button><button class="btn ${x.published?"":"primary"}" data-act="publish" data-v="${x.id}" ${!x.published&&!all?"disabled":""} ${!x.published&&!all?'data-tip="Enter all marks first"':""}>${x.published?"Unpublish":"Publish results"}</button></div></section>`}).join("")}</div>
  <div class="grid g12">${card("Grades, "+e.name,`<div class="headline"><b class="num">B1</b><span>is the most common grade</span></div><div class="cols" style="min-height:130px">${dist.map(([g,n],i)=>`<div class="c full" style="animation-delay:${i*40}ms" data-tip="Grade ${g}\n${n} students"><i class="a" style="height:${n/mx*100}%;${g==="D"||g==="E"?"background:var(--red)":""}"></i></div>`).join("")}</div><div class="xlab">${dist.map(d=>`<span>${d[0]}</span>`).join("")}</div>`,"","fill")}
  <section class="card"><div class="chead" style="padding-bottom:12px"><h2>Result sheet</h2><label class="fsel">Exam<select data-exam>${EXAMS.map(x=>`<option value="${x.id}" ${x.id===S.exam?"selected":""}>${x.name}</option>`).join("")}</select></label><label class="fsel">Class<select><option>8 · A</option><option>8 · B</option></select></label><button class="btn" data-act="export" data-v="Print or PDF">${ic("print")}<span>Print</span></button></div>
  <div class="tw"><table class="cards"><thead><tr><th>Student</th>${subs.map(s=>`<th class="r">${s.slice(0,4)}</th>`).join("")}<th class="r">Total</th><th>Grade</th></tr></thead><tbody>${sample.map((s,r)=>{const m=subs.map((_,i)=>e.sheets[i][2]?Math.round(e.max*(.55+((s.id*7+i*13+r)%43)/100)):null),got=m.filter(v=>v!=null),tot=got.reduce((a,b)=>a+b,0),p=got.length?tot/(got.length*e.max)*100:0,g=grade(p);return `<tr><td><div class="who"><span class="avatar">${ini(s.name)}</span><div><b>${s.name}</b><small>${s.no}</small></div></div></td>${m.map(v=>`<td class="r num x">${v??'<span style="color:var(--faint)">–</span>'}</td>`).join("")}<td class="r num"><b>${tot}</b><small style="color:var(--muted)">/${got.length*e.max}</small></td><td>${got.length?chip(g[1],g[0],"award"):chip("idle","No marks")}</td></tr>`}).join("")}</tbody></table></div></section></div>`;
};

/* calendar */
const CEV=[
  {d:5,t:"Parent–teacher meetings",k:"meet",tm:"9:00",w:"All classes, 9:00 to 13:00"},
  {d:8,to:12,t:"Mid-term examinations",k:"exam",w:"Classes 6 to 10, one paper a day, 9:00 to 12:00"},
  ...[["Mathematics",8],["Science",9],["English",10],["Hindi",11],["Social Science",12]].map(([t,d])=>({d,t,k:"exam",tm:"9:00",paper:1,w:"Mid-term paper, Classes 6 to 10"})),
  {d:10,t:"Reading circle",k:"event",tm:"11:00",w:"Library, proposed by Maya Pinto",pend:1},
  {d:15,t:"Annual Sports Day",k:"event",tm:"8:30",w:"Whole school, main ground"},
  {d:19,t:"Staff meeting",k:"meet",tm:"14:30",w:"Staff room"},
  {d:21,t:"Mid-term report cards",k:"event",w:"Sent to families, all classes"},
  {d:24,to:34,t:"Winter break",k:"holiday",w:"School closed, reopens Mon 4 Jan"},
  {d:25,t:"Christmas",k:"holiday",w:"Public holiday"},
  {d:32,t:"New Year's Day",k:"holiday",w:"Public holiday"}];
const dlab=n=>n<1?(30+n)+" Nov":n>31?(n-31)+" Jan":n+" Dec";
const WD=["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
const inDays=n=>n===0?"Today":n===1?"Tomorrow":`In ${n} days`;
function calWeek(w,ev){const ws=w*7,we=ws+6,items=ev.filter(e=>e.d<=we&&(e.to??e.d)>=ws).map(e=>({e,s:Math.max(e.d,ws),x:Math.min(e.to??e.d,we)})).sort((a,b)=>((b.x-b.s)-(a.x-a.s))||a.s-b.s),lanes=[[],[],[]],more=Array(7).fill(0);
  items.forEach(it=>{const l=lanes.findIndex(L=>L.every(o=>o.x<it.s||o.s>it.x));if(l<0)for(let d=it.s;d<=it.x;d++)more[d-ws]++;else{it.l=l;lanes[l].push(it)}});
  const off=d=>d%7===6||ev.some(e=>e.k==="holiday"&&e.to&&d>=e.d&&d<=e.to);
  return `<div class="wk">${Array.from({length:7},(_,c)=>{const d=ws+c,out=d<1||d>31;return `<div class="dc ${out?"out":""} ${off(d)?"off":""} ${d===3?"today":""}" style="grid-column:${c+1}"><span class="dn">${d===1?"1 Dec":d===32?"1 Jan":dlab(d).split(" ")[0]}${d===3?"<small>Today</small>":""}</span><button class="qadd" data-act="na" data-t="Add event on ${dlab(d)}: opens the short event form with this date filled in" aria-label="Add event on ${dlab(d)}">${ic("plus","sm")}</button></div>`}).join("")}
  ${items.filter(it=>it.l!=null).map(it=>{const e=it.e,span=e.to!=null,cl=e.d<ws,cr=(e.to??e.d)>we;return `<button class="evb ${span?"span":""} ${cl?"cl":""} ${cr?"cr":""} ${e.pend?"pend":""}" style="--k:${KINDS[e.k][1]};grid-column:${it.s-ws+1}/${it.x-ws+2};grid-row:${it.l+2}" data-act="cev" data-v="${CEV.indexOf(e)}" data-tip="${e.t}\n${span?dlab(e.d)+" – "+dlab(e.to):dlab(e.d)+(e.tm?", "+e.tm:"")}${e.pend?"\nWaiting for approval":""}">${span?"":e.tm?`<span class="tm num">${e.tm}</span>`:""}<span class="tt">${e.t}${span?` <small>${dlab(e.d)} – ${dlab(e.to)}</small>`:""}</span></button>`}).join("")}
  ${more.map((n,c)=>n?`<button class="evmore" style="grid-column:${c+1}" data-act="calView" data-v="agenda">+${n} more</button>`:"").join("")}</div>`}
SCREEN.calendar=()=>{
  const ev=CEV.filter(e=>!S.calOff.has(e.k)),next=CEV.filter(e=>!e.paper&&(e.to??e.d)>=3&&e.d>=3).sort((a,b)=>a.d-b.d).slice(0,4),view=S.calView||"month";
  const ag=ev.filter(e=>!e.paper||S.calOff.has("exam")===false).filter(e=>(e.to??e.d)>=1&&e.d<=34).sort((a,b)=>a.d-b.d||(a.to?-1:1)),wk=[...new Set(ag.map(e=>Math.floor(Math.max(e.d,0)/7)))];
  return `${head(["Operations","Calendar"],"Calendar",`<div class="segm"><button data-act="na" data-t="Shows November 2026" aria-label="Previous month">${ic("left","sm")}</button><button aria-pressed="true">December 2026</button><button data-act="na" data-t="Shows January 2027" aria-label="Next month">${ic("right","sm")}</button></div><button class="btn hide-sm" data-act="toastv" data-v="Showing today">Today</button><button class="btn primary" data-act="na" data-t="Add event opens as a short form in a modal">${ic("plus")}<span>Add event</span></button>`)}
  <div class="nextup">${next.map(e=>`<button class="nu" style="--k:${KINDS[e.k][1]}" data-act="cev" data-v="${CEV.indexOf(e)}"><span class="date"><small>${dlab(e.d).split(" ")[1].toUpperCase()}</small><b>${dlab(e.d).split(" ")[0]}</b></span><span class="tx"><small>${inDays(e.d-3)}${e.tm?" · "+e.tm:""}</small><b>${e.t}</b></span><i></i></button>`).join("")}</div>
  <section class="card calcard"><div class="calbar"><div class="rowx">${Object.entries(KINDS).map(([k,[t,c]])=>`<button class="tfilter" style="--k:${c}" data-act="calKind" data-v="${k}" aria-pressed="${!S.calOff.has(k)}"><i></i>${t}</button>`).join("")}</div><span class="sp"></span><span class="calsum">17 school days · 5 exam days · 11 days off</span>${segm("calView",view,[["month","Month"],["agenda","Agenda"]])}</div>
  ${view==="month"?`<div class="calm"><div class="dows">${WD.map(d=>`<span>${d}</span>`).join("")}</div>${Array.from({length:5},(_,w)=>calWeek(w,ev)).join("")}</div>`
  :`<div class="agenda">${wk.map(w=>`<div class="agw"><div class="agh">Week of ${dlab(w*7)}</div>${ag.filter(e=>Math.floor(Math.max(e.d,0)/7)===w).map(e=>`<button class="agr ${e.pend?"pend":""}" style="--k:${KINDS[e.k][1]}" data-act="cev" data-v="${CEV.indexOf(e)}"><span class="date"><small>${WD[((e.d%7)+7)%7].toUpperCase()}</small><b>${dlab(e.d).split(" ")[0]}</b></span><i></i><span class="tx"><b>${e.t}</b><small>${e.to?dlab(e.d)+" – "+dlab(e.to)+" · ":""}${e.tm?e.tm+" · ":""}${e.w}</small></span>${e.pend?chip("warn","Waiting for approval","clock"):e.d===3?chip("info","Today"):e.d>3?`<span class="muted num">${inDays(e.d-3)}</span>`:chip("idle","Done")}</button>`).join("")}</div>`).join("")||`<div class="empty">No events for the chosen types.</div>`}</div>`}
  </section>`;
};
function calModal(e){const span=e.to!=null;return `<div class="modal"><div class="oh"><span class="kdot" style="--k:${KINDS[e.k][1]}"></span><h2>${e.t}</h2>${e.pend?chip("warn","Waiting for approval","clock"):""}${xbtn}</div><div class="ob"><dl class="kv lined"><dt>When</dt><dd>${span?dlab(e.d)+" – "+dlab(e.to)+` <small class="muted">${e.to-e.d+1} days</small>`:`${WD[((e.d%7)+7)%7]} ${dlab(e.d)} 2026${e.tm?", "+e.tm:""}`}</dd><dt>Type</dt><dd>${KINDS[e.k][0]}</dd><dt>Details</dt><dd>${e.w}</dd><dt>Who sees it</dt><dd>${e.k==="meet"&&e.t.startsWith("Staff")?"Staff":"Staff and families"}</dd><dt>Reminder</dt><dd>2 days before</dd></dl>${span&&e.k==="exam"?`<div class="sect">Papers</div><div class="rows">${CEV.filter(p=>p.paper).map(p=>`<div class="row"><span class="date"><small>${WD[p.d%7].toUpperCase()}</small><b>${p.d}</b></span><div class="tx"><b>${p.t}</b><small>${p.tm} · ${p.w}</small></div></div>`).join("")}</div>`:""}</div>
  <div class="of">${e.pend?`<button class="btn danger" data-act="toastv" data-v="Reading circle declined. Maya Pinto notified." data-closeafter>Decline</button><span class="sp"></span><button class="btn primary" data-act="toastv" data-v="Reading circle approved and shown to families" data-closeafter>${ic("check")}Approve</button>`:`<button class="btn danger" data-act="toastv" data-v="Asks to confirm in a small dialog, not a browser pop-up" data-closeafter>${ic("trash")}Remove</button><span class="sp"></span><button class="btn" data-close>Close</button><button class="btn primary" data-act="na" data-t="Edit opens the event form">${ic("pencil")}Edit</button>`}</div></div>`}
function eventModal(e){return `<div class="modal"><div class="oh"><h2>${e.t}</h2>${xbtn}</div><div class="ob"><dl class="kv"><dt>Date</dt><dd>${e.d} December 2026</dd><dt>Type</dt><dd><span class="tfilter" style="--k:${KINDS[e.k][1]};height:26px;padding:0 9px;font-size:12px"><i></i>${KINDS[e.k][0]}</span></dd><dt>Details</dt><dd>${e.w}</dd><dt>Reminders</dt><dd>2 days before, to guardians</dd></dl></div><div class="of"><button class="btn danger" data-act="toastv" data-v="Asks to confirm in a small dialog, not a browser pop-up" data-closeafter>${ic("trash")}Remove</button><span class="sp"></span><button class="btn" data-close>Close</button><button class="btn primary" data-act="na" data-t="Edit opens the event form">${ic("pencil")}Edit</button></div></div>`}

/* branding */
SCREEN.branding=()=>{
  const t=S.theme,cr=contrast(t.brand,"#ffffff"),mains=["#07592f","#1d4f8c","#5b398f","#7a1f2b","#0f766e","#b45309","#be123c","#1f2937"],accs=["#ffeb00","#ffc93c","#7dd3fc","#fda4af","#a7f3d0"];
  const logo=c=>t.logo?`<img src="${t.logo}" alt="">`:`<span class="logo-tile">${ini(t.name)}</span>`;
  return `${head(["Administration","Branding"],"Branding",`<button class="btn" data-act="school" data-v="${S.school}">Reset</button><button class="btn primary" data-act="toastv" data-v="Branding saved for ${t.name}">${ic("check")}<span>Save changes</span></button>`)}
  <div class="grid g2"><div style="display:flex;flex-direction:column;gap:14px;min-width:0">
    ${card("School",`<p class="note" style="margin:0 0 10px">One LMS, many schools. Pick one to see the whole portal change.</p><div class="schools">${Object.entries(SCHOOLS).map(([k,s])=>`<button data-act="school" data-v="${k}" aria-pressed="${S.school===k}">${s.logo?`<img src="${s.logo}" alt="">`:`<span class="logo-tile" style="--k:${s.brand}">${ini(s.name)}</span>`}<span><b style="display:block;line-height:1.2">${s.name}</b><small style="color:var(--muted)">${s.city} · ${s.code}</small></span></button>`).join("")}</div>`)}
    ${card("Colours",`<div class="fld"><span class="lab">Main colour</span><div class="swatches">${mains.map(c=>`<button class="swatch" style="--k:${c}" data-act="brand" data-v="${c}" aria-pressed="${t.brand===c}" aria-label="${c}"></button>`).join("")}<label class="swatch" style="--k:conic-gradient(red,yellow,lime,cyan,blue,magenta,red);position:relative;overflow:hidden" data-tip="Pick any colour"><input type="color" id="brand-custom" value="${t.brand}" style="position:absolute;inset:0;opacity:0;width:100%;height:100%;cursor:pointer"></label></div>
      <small>${cr>=4.5?chip("ok","White text reads well, "+cr.toFixed(1)+":1"):chip("bad","Too light for white text, "+cr.toFixed(1)+":1")}</small></div>
      <div class="fld"><span class="lab">Accent colour</span><div class="swatches">${accs.map(c=>`<button class="swatch" style="--k:${c}" data-act="accent" data-v="${c}" aria-pressed="${t.accent===c}" aria-label="${c}"></button>`).join("")}</div><small>Used for the active menu marker, counts and quick actions.</small></div>
      <div class="two"><div class="fld" style="margin:0"><span class="lab">Sidebar</span>${seg("side",frame.dataset.side,[["dark","School colour"],["light","White"]])}</div><div class="fld" style="margin:0"><span class="lab">Appearance</span>${seg("modeSet",frame.dataset.mode,[["light","Light"],["dark","Dark"]])}</div></div>`)}
  </div>
  ${card("Preview",`<div class="two" style="align-items:start"><div class="signin"><div class="band">${logo()}</div><div class="in"><h3>${t.name}</h3><div class="fld"><label class="inp">${ic("mail")}<input placeholder="Email or student number"></label></div><div class="fld"><label class="inp">${ic("lock")}<input placeholder="Password" type="password"></label></div><button class="btn primary" style="width:100%">Sign in</button></div></div>
    <div><div class="sect">Parts in this theme</div><div class="rowx" style="margin-bottom:12px"><button class="btn primary">${ic("plus")}Add student</button><button class="btn">Export</button><button class="btn ghost">View all</button></div>
    <div class="rowx" style="margin-bottom:12px">${chip("ok","Paid")}${chip("warn","Pending")}${chip("bad","Overdue")}${chip("info","Draft")}${chip("idle","Withdrawn")}</div>
    <div class="rowx" style="margin-bottom:14px;color:var(--brand-text)">${["home","students","wallet","attend","award","calendar","megaphone"].map(i=>ic(i,"lg duo")).join("")}</div>
    <div class="box tint"><b>What a school can change</b><p class="note" style="margin-top:4px">Logo, main colour, accent, sidebar style. Layout, icons, greys and status colours stay the same for everyone.</p></div></div></div>`)}</div>`;
};

/* add student: step form */
const WSTEPS=[["Student","Name and number"],["Class","Class, section, status"],["Guardian","Who to contact"],["Review","Check and save"]];
function wizard(){
  const w=W,n=w.step,seats=s=>cnt(x=>x.cls==w.cls&&x.sec===s&&x.st==="enrolled");let body="";
  if(n===0)body=`<div class="fld"><label for="w-name">Full name</label><label class="inp">${ic("user")}<input id="w-name" data-w="name" value="${w.name}" placeholder="e.g. Kabir Bisht" autocomplete="off"></label></div>
    <div class="fld"><label for="w-no">Student number</label><label class="inp">${ic("receipt")}<input id="w-no" data-w="no" value="${w.no}">${chip("info","Next free")}</label><small>Filled in for you. Change it if your school uses its own numbers.</small></div>
    <div class="box tint" style="display:flex;gap:10px;align-items:center">${ic("upload")}<span style="flex:1">Adding many students? Use Bulk import instead.</span></div>`;
  if(n===1)body=`<div class="fld"><span class="lab">Class</span>${seg("wCls",w.cls,Array.from({length:12},(_,i)=>i+1))}</div>
    <div class="fld"><span class="lab">Section</span><div class="pick">${"ABC".split("").map(s=>{const k=seats(s),left=36-k;return `<button data-act="wSec" data-v="${s}" aria-pressed="${w.sec===s}"><b>Section ${s}</b><small>${TEACH[(w.cls*3+s.charCodeAt(0))%12]}</small><span class="bar"><i class="${left<3?"warn":""}" style="width:${k/36*100}%"></i></span><small>${left>0?left+" of 36 seats left":"Full"}</small></button>`}).join("")}</div></div>
    <div class="fld" style="margin:0"><span class="lab">Enrolment</span>${seg("wSt",w.st,[["enrolled","Enrolled"],["withdrawn","Withdrawn"]])}</div>`;
  if(n===2)body=`<div class="fld">${seg("wGm",w.gmode,[["new","New guardian"],["link","Already in the school"]])}</div>
    ${w.gmode==="new"?`<div class="two"><div class="fld"><label>Guardian name</label><label class="inp">${ic("user")}<input data-w="gname" value="${w.gname}" placeholder="e.g. Deepa Bisht"></label></div><div class="fld"><label>Email</label><label class="inp">${ic("mail")}<input data-w="gemail" value="${w.gemail}" placeholder="name@example.com"></label></div></div>`
      :`<div class="fld"><label>Find guardian</label><label class="inp">${ic("search")}<select data-w="gname">${ST.slice(0,6).map(s=>`<option ${w.gname===s.guardian?"selected":""}>${s.guardian}</option>`).join("")}</select></label><small>Use this for a brother or sister of a current student.</small></div>`}
    <div class="fld"><span class="lab">Relationship</span>${seg("wRel",w.rel,["Parent","Guardian","Grandparent","Other"])}</div>
    <label class="sw"><input type="checkbox" data-w="primary" ${w.primary?"checked":""}>Primary contact for notices and fees</label>`;
  if(n===3)body=[["Student",0,[["Name",w.name],["Number",w.no]]],["Class",1,[["Class","Class "+w.cls+" · "+w.sec],["Enrolment",w.st==="enrolled"?chip("ok","Enrolled"):chip("idle","Withdrawn")]]],["Guardian",2,w.gname?[["Name",w.gname],["Relationship",w.rel+(w.primary?" · primary contact":"")]]:[["Guardian","None added"]]]]
    .map(([t,s,kv])=>`<div class="box" style="margin-bottom:10px"><div style="display:flex;align-items:center;margin-bottom:8px"><b style="flex:1">${t}</b><button class="link" data-act="wStep" data-v="${s}">${ic("pencil","sm")}Edit</button></div><dl class="kv">${kv.map(([a,b])=>`<dt>${a}</dt><dd>${b}</dd>`).join("")}</dl></div>`).join("");
  if(n===4)body=`<div class="done-anim"><span class="ok">${ic("check")}</span><h3 style="font-size:20px">${w.name} is added</h3><p style="color:var(--muted)">Class ${w.cls} · ${w.sec}${w.gname?", linked to "+w.gname:""}.</p><div class="rowx" style="justify-content:center;margin-top:8px"><button class="btn" data-act="wizard">Add another</button><button class="btn primary" data-act="student" data-v="${w.saved}">View student</button></div></div>`;
  const ok=n!==0||w.name.trim().length>1;
  return `<div class="modal wiz"><aside class="rail"><h2>Add student</h2><ol class="vsteps">${WSTEPS.map(([t,d],i)=>`<li class="${i<n?"done":i===n?"now":""}"><span class="no">${i<n?ic("check","sm"):i+1}</span><div><b>${t}</b><small>${d}</small></div></li>`).join("")}</ol>
    <div class="idcard"><span class="avatar" id="w-av">${w.name.trim()?ini(w.name):ic("user")}</span><div style="min-width:0"><b id="w-pn">${w.name.trim()||"New student"}</b><small id="w-ps">${w.no} · Class ${w.cls} · ${w.sec}</small></div></div></aside>
  <div class="wmain">${n<4?`<div class="whead"><div style="flex:1"><p class="eyebrow" style="color:var(--brand-text)">Step ${n+1} of 4</p><h3>${["Who is the student?","Where will they sit?","Who do we contact?","Check and save"][n]}</h3></div>${xbtn}</div>`:`<div class="whead"><span class="sp"></span>${xbtn}</div>`}
    <div class="wbody">${body}</div>
    ${n<4?`<div class="of">${n===2?`<button class="btn ghost" data-act="wSkip">Skip for now</button>`:""}<span class="sp"></span>${n?`<button class="btn" data-act="wStep" data-v="${n-1}">Back</button>`:`<button class="btn" data-close>Cancel</button>`}<button class="btn primary" id="w-next" data-act="${n===3?"wSave":"wStep"}" data-v="${n+1}" ${ok?"":"disabled"}>${n===3?ic("check")+"Save student":"Next"+ic("right","sm")}</button></div>`:""}</div></div>`;
}
function wizSync(){const w=W;$("#w-av").innerHTML=w.name.trim()?ini(w.name):ic("user");$("#w-pn").textContent=w.name.trim()||"New student";$("#w-ps").textContent=`${w.no} · Class ${w.cls} · ${w.sec}`;const nx=$("#w-next");if(nx&&w.step===0)nx.disabled=w.name.trim().length<2}

/* command search and notifications */
function palette(q=""){
  const k=q.trim().toLowerCase(),m=t=>!k||t.toLowerCase().includes(k);
  const pages=TABS.filter(([id,t])=>!["plan","kit","form"].includes(id)&&m(t)).map(([id,t])=>`<button data-go="${id}">${ic(NAV.find(n=>n.id===id)?.i||"right")}${t}<small>Page</small></button>`);
  const acts=[["wizard","userplus","Add student"],["pay","rupee","Record payment"],["remind","send","Remind overdue families"],["mode","moon","Switch light or dark"]].filter(a=>m(a[2])).map(([a,i,t])=>`<button data-act="${a}">${ic(i)}${t}<small>Action</small></button>`);
  const st=k.length>1?ST.filter(s=>m(s.name)||m(s.no)).slice(0,5).map(s=>`<button data-act="student" data-v="${s.id}"><span class="avatar" style="width:26px;height:26px;font-size:10px">${ini(s.name)}</span>${s.name}<small>${s.no} · Class ${s.cls} · ${s.sec}</small></button>`):[];
  return (st.length?`<div class="gl">Students</div>${st.join("")}`:"")+(pages.length?`<div class="gl">Pages</div>${pages.join("")}`:"")+(acts.length?`<div class="gl">Actions</div>${acts.join("")}`:"")||`<div class="empty">Nothing found for "${q}"</div>`;
}

/* ---------- actions ---------- */
const ACT={
  goto:a=>go(a.dataset.v), na:a=>toast(a.dataset.t,"info"), toastv:a=>{toast(a.dataset.v);if(a.hasAttribute("data-closeafter"))closeOv()},
  feeRange:a=>{S.feeRange=a.dataset.v;redraw()}, attRange:a=>{S.attRange=a.dataset.v;redraw()}, feeTab:a=>{S.feeTab=a.dataset.v;redraw()},
  approveEvent:a=>{a.closest(".row").remove();toast("Reading circle approved and added to the calendar")},
  view:a=>{const v=a.dataset.v;S.f={cls:"",sec:"",fee:v==="overdue"?"overdue":"",st:v==="withdrawn"?"withdrawn":"",low:v==="low"};S.q="";$("#st-q").value="";S.page=1;drawStudents()},
  clearF:()=>{S.f={cls:"",sec:"",fee:"",st:"",low:false};S.q="";S.page=1;closeOv();if($("#st-q"))$("#st-q").value="";drawStudents()},
  clearSel:()=>{S.sel.clear();drawStudents()}, selAll:()=>{stRows().forEach(s=>S.sel.add(s.id));drawStudents()}, pg:a=>{S.page+=+a.dataset.v;drawStudents()},
  sort:a=>{const k=a.dataset.v;S.sort=S.sort.k===k?{k,d:-S.sort.d}:{k,d:k==="att"?1:1};drawStudents()},
  export:a=>{const n=S.screen==="students"?(S.sel.size||stRows().length):0;toast(`${a.dataset.v} file ready${n?": "+n.toLocaleString("en-IN")+" students":""}`,"download");$$(".menu").forEach(m=>m.classList.remove("open"))},
  moreFilters:()=>show(filterPane(),"right"), mfSt:a=>{S.f.st=a.dataset.v;S.page=1;drawStudents();show(filterPane(),"right")},
  student:a=>openStudent(a.dataset.v,a.dataset.tab),
  stuTab:a=>{S.stu.tab=a.dataset.v;$$(".stabs button").forEach(b=>b.setAttribute("aria-selected",b.dataset.v===S.stu.tab));const b=$("#stu-body");b.innerHTML=STU[S.stu.tab](ST.find(x=>x.id===S.stu.id));b.scrollTop=0},
  stuExam:a=>{S.stu.exam=+a.dataset.v;ACT.stuTab({dataset:{v:"results"}})},
  stuNav:a=>{const r=stRows(),n=r[r.findIndex(x=>x.id===S.stu.id)+ +a.dataset.v];if(n){S.stu.id=n.id;$("#ov").innerHTML=studentModal();$(".modal.stu").style.animation="none"}},
  pay:a=>show(payModal(ST.find(s=>a.dataset.v!=null?s.id==a.dataset.v:s.fee==="overdue"))),
  paySave:a=>{const s=ST.find(x=>x.id==a.dataset.v);s.fee="paid";closeOv();if(S.screen==="students")drawStudents();else redraw();toast(`${inr(s.bal)} recorded for ${s.name}. Receipt sent.`)},
  remind:()=>show(remindModal()),
  segOnly:a=>$$("button",a.parentNode).forEach(b=>b.setAttribute("aria-pressed",b===a)),
  invView:a=>{S.inv.status=a.dataset.v;S.inv.page=1;drawInv()}, invPg:a=>{S.inv.page+=+a.dataset.v;drawInv()},
  attAll:()=>{S.attAll=!S.attAll;redraw()},
  leaveTab:a=>{S.leaveTab=a.dataset.v;redraw()}, leaveF:a=>{S.leaveF=a.dataset.v;redraw()},
  leaveOpen:a=>show(leaveModal(LEAVES.find(l=>l.id==a.dataset.v))),
  leaveDo:a=>{const l=LEAVES.find(x=>x.id==a.dataset.v);l.status=a.dataset.s;closeOv();redraw();toast(`Leave ${l.status} for ${l.who}. ${l.by} notified.`,l.status==="approved"?"ok":"no")},
  sheet:a=>{EXAMS[a.dataset.v].sheets[a.dataset.i][2]=1;redraw();toast("Mark sheet entered")},
  publish:a=>{const x=EXAMS[a.dataset.v];x.published=!x.published;redraw();toast(x.published?`${x.name} results published to families`:`${x.name} results hidden again`)},
  exam:a=>{S.exam=+a.dataset.v;redraw()},
  cev:a=>show(calModal(CEV[a.dataset.v])), calView:a=>{S.calView=a.dataset.v;redraw()},
  calKind:a=>{const k=a.dataset.v;S.calOff.has(k)?S.calOff.delete(k):S.calOff.add(k);redraw()},
  event:a=>show(eventModal(EVENTS[a.dataset.v])),
  school:a=>{S.school=a.dataset.v;S.theme={...SCHOOLS[S.school]};applyTheme();redraw();toast("Now showing "+S.theme.name,"palette")},
  brand:a=>{S.theme.brand=a.dataset.v;applyTheme();redraw()}, accent:a=>{S.theme.accent=a.dataset.v;applyTheme();redraw()},
  side:a=>{frame.dataset.side=a.dataset.v;redraw()}, modeSet:a=>{setMode(a.dataset.v);redraw()},
  mode:()=>{setMode(frame.dataset.mode==="dark"?"light":"dark");closeOv();if(S.screen==="branding")redraw()},
  notif:()=>{const n=$("#npop");n.innerHTML=`<div class="oh" style="padding:12px 16px"><h2>Notifications</h2><button class="link" data-act="toastv" data-v="All marked as read">Mark all read</button></div><div class="rows">${[["bad","wallet","12 invoices became overdue","Today, 9:00"],["warn","leave","Leena Das asked for leave on 5 Dec","Yesterday"],["info","megaphone","Reading circle proposed for 10 Dec","Yesterday"],["ok","award","Unit Test 1 results published","2 days ago"]].map(([k,i,a,b])=>`<div class="row"><span class="sig ${k}">${ic(i,"duo")}</span><div class="tx"><b style="white-space:normal">${a}</b><small>${b}</small></div></div>`).join("")}</div>`;n.classList.toggle("on")},
  palette:()=>{show(`<div class="pal"><label class="inp">${ic("search")}<input id="pal-q" placeholder="Search students, pages and actions" autocomplete="off"><kbd>Esc</kbd></label><div class="list" id="pal-list">${palette()}</div></div>`,"top");$("#pal-q").focus()},
  wizard:()=>{W={step:0,name:"",no:"ST-"+(ST.length+1),cls:7,sec:"C",st:"enrolled",gmode:"new",gname:"",gemail:"",rel:"Parent",primary:true};show(wizard());$("#w-name").focus()},
  wStep:a=>{W.step=+a.dataset.v;show(wizard())}, wSkip:()=>{W.gname="";W.step=3;show(wizard())},
  wCls:a=>{W.cls=+a.dataset.v;show(wizard())}, wSec:a=>{W.sec=a.dataset.v;show(wizard())}, wSt:a=>{W.st=a.dataset.v;show(wizard())},
  wGm:a=>{W.gmode=a.dataset.v;W.gname=W.gmode==="link"?ST[0].guardian:"";show(wizard())}, wRel:a=>{W.rel=a.dataset.v;show(wizard())},
  wSave:()=>{const id=ST.length;ST.unshift({id,name:W.name.trim(),no:W.no,cls:W.cls,sec:W.sec,guardian:W.gname||"No guardian yet",att:100,fee:"due",st:W.st,late:0,bal:[12000,18000,34000,42500][(W.cls/4|0)%4]});W.saved=id;W.step=4;show(wizard());if(S.screen==="students"){S.sort={k:"name",d:1};drawStudents()}toast(W.name.trim()+" added to Class "+W.cls+" · "+W.sec)},
};
function setMode(m){frame.dataset.mode=m;$("#mode").innerHTML=ic(m==="dark"?"sun":"moon")}

/* ---------- events ---------- */
document.addEventListener("click",e=>{
  const t=e.target,m=t.closest("[data-menu]");
  if(!t.closest(".pop")||t.closest(".pop button"))$$(".menu").forEach(x=>x.classList.toggle("open",!!m&&x.contains(m)&&!x.classList.contains("open")));
  if(m)return;
  if(!t.closest("#npop,[data-act=notif]"))$("#npop").classList.remove("on");
  const w=t.closest("[data-w]");if(w&&w.closest("#mwidth")){frame.dataset.w=w.dataset.w;$$("#mwidth button").forEach(b=>b.setAttribute("aria-pressed",b===w));return}
  const dv=t.closest("[data-ddv]");if(dv){const sel=dv.closest(".dd").previousElementSibling;sel.value=dv.dataset.ddv;sel.dispatchEvent(new Event("input",{bubbles:true}));dds();return}
  const g=t.closest("[data-go]");if(g){e.preventDefault();go(g.dataset.go);return}
  const a=t.closest("[data-act]");if(a&&!a.disabled){if(a.tagName==="A")e.preventDefault();ACT[a.dataset.act]?.(a,e);return}
  if(t.closest("[data-close]")||t.id==="ov"){closeOv();return}
  const tab=t.closest(".tabs button");if(tab&&!tab.dataset.act){$$("button",tab.parentNode).forEach(b=>b.setAttribute("aria-selected",b===tab));if(tab!==tab.parentNode.firstElementChild)toast("This tab keeps the same table layout","info");return}
  const row=t.closest("tr[data-sid]");if(row&&!t.closest("button,input,a,label"))openStudent(row.dataset.sid);
});
document.addEventListener("input",e=>{
  const t=e.target,d=t.dataset;
  if(t.id==="st-q"){S.q=t.value;S.page=1;drawStudents()}
  else if(d.f){S.f[d.f]=t.value;S.page=1;drawStudents()}
  else if(d.sel){const id=+d.sel;t.checked?S.sel.add(id):S.sel.delete(id);drawStudents()}
  else if(t.id==="st-all"){$$("#st-body [data-sel]").forEach(c=>t.checked?S.sel.add(+c.dataset.sel):S.sel.delete(+c.dataset.sel));drawStudents()}
  else if(d.col)$("#st-table").classList.toggle("hc-"+d.col,!t.checked)
  else if(d.mf){S.f.low=t.checked;S.page=1;drawStudents();show(filterPane(),"right")}
  else if(t.id==="inv-q"){S.inv.q=t.value;S.inv.page=1;drawInv()}
  else if(d.inv){S.inv.cls=t.value;S.inv.page=1;drawInv()}
  else if(d.att){S.attLow=t.checked;redraw()}
  else if("exam" in d){S.exam=+t.value;redraw()}
  else if(d.w){W[d.w]=t.type==="checkbox"?t.checked:t.value;wizSync()}
  else if(t.id==="pal-q")$("#pal-list").innerHTML=palette(t.value)
  else if(t.id==="brand-custom"){S.theme.brand=t.value;applyTheme()}
});
document.addEventListener("change",e=>{if(e.target.id==="brand-custom")redraw()});
document.addEventListener("keydown",e=>{
  if(e.key==="Escape"){closeOv();$("#npop").classList.remove("on")}
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==="k"&&!$("#stage").hidden){e.preventDefault();ACT.palette()}
  if(e.key==="Enter"&&e.target.id==="pal-q"){const b=$("#pal-list button");if(b)b.click()}
  if(e.key==="Enter"&&e.target.dataset.w&&$("#w-next")&&!$("#w-next").disabled)$("#w-next").click();
});
const tip=$("#tip");
document.addEventListener("mousemove",e=>{const t=e.target.closest?.("[data-tip]");if(!t){tip.style.display="none";return}
  tip.textContent=t.dataset.tip;tip.style.display="block";tip.style.left=Math.min(e.clientX+12,innerWidth-tip.offsetWidth-8)+"px";tip.style.top=(e.clientY+16)+"px"});

/* ---------- start ---------- */
$("#icons").innerHTML=$$("symbol").map(s=>`<div>${ic(s.id,"duo")}${s.id[0].toUpperCase()+s.id.slice(1)}</div>`).join("");
applyTheme();
const qs=new URLSearchParams(location.search);
if(qs.get("w")){frame.dataset.w=qs.get("w");$$("#mwidth button").forEach(b=>b.setAttribute("aria-pressed",b.dataset.w===qs.get("w")))}
if(qs.get("mode"))setMode(qs.get("mode"));
if(qs.get("tab"))S.feeTab=qs.get("tab");
if(qs.get("cv"))S.calView=qs.get("cv");
go(qs.get("s")||"plan");
if(qs.get("act"))ACT[qs.get("act")]?.({dataset:{v:qs.get("v")}});
if(qs.get("stab"))ACT.stuTab({dataset:{v:qs.get("stab")}});
if(qs.get("step")){W.name="Kabir Bisht";W.gname="Deepa Bisht";W.step=+qs.get("step");show(wizard())}
