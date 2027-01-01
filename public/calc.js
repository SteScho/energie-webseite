// SPDX-FileCopyrightText: 2027 Steffen Schoch
// SPDX-License-Identifier: MIT
// Rechenkern ohne Oberfläche. Tage sind ganze Zahlen (Tage seit 1970); ein Zählerstand gilt zu Tagesbeginn.
const Calc=(()=>{
const day=s=>{const[y,m,d]=s.split('-').map(Number);return Date.UTC(y,m-1,d)/864e5};
const iso=n=>new Date(n*864e5).toISOString().slice(0,10);
const addM=(s,k)=>{const[y,m,d]=s.split('-').map(Number),t=new Date(Date.UTC(y,m-1+k,1)),last=new Date(Date.UTC(t.getUTCFullYear(),t.getUTCMonth()+1,0)).getUTCDate();return iso(Date.UTC(t.getUTCFullYear(),t.getUTCMonth(),Math.min(d,last))/864e5)};
const at=(list,d)=>{let r=null;for(const x of list)if(x.from<=d)r=x;return r||list[0]||null};
const parts=n=>({11:12,3:4})[n]||n; // 3 oder 11 Abschläge: die Schlussrechnung ist die letzte Rate
// MwSt. gilt beim Wasser nur für Frischwasser und Grundgebühr; ohne Angabe ist der Preis brutto
const net=(t,x)=>x*(1+(t.mwst||0)/100);
// Preis je Zählereinheit und Fixkosten je Tag, in Euro
const unit=(s,t)=>s==='strom'||s==='pv'?t.ap/100:s==='gas'?t.ap/100*t.z*t.bw:net(t,t.ap)+t.ab;
const fixY=(s,t)=>s==='wasser'?net(t,t.gp)+(t.nw||0)*(t.flaeche||0)+(t.extra||0):t.gp*12;
// rain: Modell des Regenwasserzählers im Haus, dessen Menge je nach Tarif Schmutzwasser kostet
function model(s,readings,tariffs,pays,start,rain){
  const by=(a,b)=>a<b?-1:1;
  const R=readings.filter(r=>r.s===s).sort((a,b)=>by(a.d,b.d)),T=tariffs.filter(t=>t.s===s).sort((a,b)=>by(a.from,b.from)),P=pays.filter(p=>p.s===s).sort((a,b)=>by(a.from,b.from));
  const m={s,R,T,P,ok:R.length>1&&T.length>0};
  if(R.length<2)return m;
  const first=day(R[0].d),last=day(R.at(-1).d),u=[];
  for(let i=1;i<R.length;i++){const a=R[i-1],b=R[i],n=day(b.d)-day(a.d),q=(b.v-(a.neu??a.v))/n;for(let k=0;k<n;k++)u.push(q)}
  const avg=u.slice(-365).reduce((a,b)=>a+b,0)/Math.min(365,u.length);
  // Zukunft: gleicher Kalendertag im Vorjahr, sonst Durchschnitt
  const use=d=>{while(d>=last)d-=365;return d>=first?u[d-first]:avg};
  const sum=(a,b)=>{let x=0;for(let d=a;d<b;d++)x+=use(d);return x};
  const wet=(t,d)=>t.rw===1&&rain?.use&&d>=rain.first?rain.use(d)*t.ab:0; // vor der ersten Ablesung gab es kein Regenwasser
  const cost=(a,b)=>{let x=0;for(let d=a;d<b;d++){const t=at(T,iso(d));x+=use(d)*unit(s,t)+fixY(s,t)/365+wet(t,d)}return x};
  // Kalendermonat; ab 27 erfassten Tagen auf den vollen Monat ergänzt
  const month=ym=>{const a=day(ym+'-01'),b=day(addM(ym+'-01',1)),f=Math.max(a,first),l=Math.min(b,last),n=l-f;if(n<27)return null;return{use:sum(f,l)/n*(b-a),cost:T.length?cost(f,l)/n*(b-a):0}};
  Object.assign(m,{first,last,avg,use,sum,cost,month});
  m.year=sum(last-365,last);
  if(!m.ok)return m;
  m.next=cost(last,last+365);
  m.rainYear=rain?.use?rain.sum(Math.max(last-365,rain.first),Math.max(last,rain.first)):0;
  m.tCost=t=>m.year*unit(s,t)+fixY(s,t)+(t.rw===1?m.rainYear*t.ab:0);
  // Abrechnungsjahr, in dem der Tag vor der letzten Ablesung liegt
  const ref=iso(last-1);let ps=ref.slice(0,4)+'-'+start;if(ps>ref)ps=(+ref.slice(0,4)-1)+'-'+start;
  const pe=addM(ps,12),a=day(ps),b=day(pe),from=Math.max(a,first);
  m.per={from:ps,to:iso(b-1),known:cost(from,Math.min(last,b)),rest:last<b?cost(last,b):0,gap:first>a,days:b-last};
  m.per.total=m.per.known+m.per.rest;
  if(P.length){m.per.paid=0;const n=at(P,iso(last)).n,step=12/parts(n);for(let i=0;i<n;i++)m.per.paid+=at(P,addM(ps,i*step)).amount;
    m.per.planned=n<parts(n)?m.per.total/parts(n):0; // Anteil, den die Schlussrechnung planmäßig trägt
    m.pay=at(P,iso(last));m.fit=m.next/parts(m.pay.n);m.diff=m.pay.amount-m.fit}
  return m;
}
return{day,iso,addM,at,parts,net,unit,fixY,model};
})();
if(typeof module!=='undefined')module.exports=Calc;
