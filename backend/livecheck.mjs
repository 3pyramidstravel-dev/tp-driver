// Debug (13 Dec): open missions (not done/cancelled) from past days, per driver — prints ids, days and steps only (public logs).
import { createSign } from 'node:crypto';
const P='three-pyramids-d8ce7',DB=`https://firestore.googleapis.com/v1/projects/${P}/databases/(default)/documents`;
const sa=JSON.parse(process.env.FIREBASE_SA||'{}');const b=s=>Buffer.from(s).toString('base64url');const n=Math.floor(Date.now()/1e3);
const h=b(JSON.stringify({alg:'RS256',typ:'JWT'})),p=b(JSON.stringify({iss:sa.client_email,scope:'https://www.googleapis.com/auth/datastore',aud:'https://oauth2.googleapis.com/token',iat:n,exp:n+900}));
const sg=createSign('RSA-SHA256').update(h+'.'+p).sign(sa.private_key).toString('base64url');
const tk=(await (await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:'grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion='+h+'.'+p+'.'+sg})).json()).access_token;
const H={authorization:'Bearer '+tk,'content-type':'application/json'};const v=f=>f&&(f.stringValue??f.integerValue??f.booleanValue);
const q=async (c,filt)=>(await (await fetch(DB+':runQuery',{method:'POST',headers:H,body:JSON.stringify({structuredQuery:{from:[{collectionId:c}],where:filt,limit:300}})})).json()).filter(r=>r.document).map(r=>r.document);
const ppl=await q('people',{fieldFilter:{field:{fieldPath:'kind'},op:'EQUAL',value:{stringValue:'driver'}}});
const who={};for(const d of ppl){const f=d.fields;who[d.name.split('/').pop()]=(v(f.nameEn)||'').split(' ').slice(0,2).join(' ');}
console.log('drivers named Ahmed:',Object.entries(who).filter(([k,x])=>/ahmed/i.test(x)).map(([k,x])=>k+'='+x).join(' | '));
const today=new Date(Date.now()+2*3600e3).toISOString().slice(0,10);
const ms=await q('missions',{fieldFilter:{field:{fieldPath:'day'},op:'GREATER_THAN_OR_EQUAL',value:{stringValue:'2026-12-08'}}});
for(const d of ms){const f=d.fields;const st=v(f.status);if(['done','cancelled'].includes(st))continue;
 const ev=f.events&&f.events.mapValue&&f.events.mapValue.fields?Object.keys(f.events.mapValue.fields):[];
 console.log('open',d.name.split('/').pop().slice(0,8),'day=',v(f.day),'st=',st,'last=',v(f.lastKey),'ev=',ev.join(','),'drv=',v(f.driverId),who[v(f.driverId)]||'');}
const lk=await (await fetch(DB+'/settings/locks',{headers:H})).json();console.log('locks:',JSON.stringify(Object.keys((lk.fields)||{})));
console.log('today',today);
const pd=await (await fetch(DB+'/people/P-808ba9313b632301',{headers:H})).json();console.log('P808 fields:',Object.keys(pd.fields||{}).join(','),'nameAr=',v(pd.fields?.nameAr)||v(pd.fields?.name),'active=',v(pd.fields?.active));
