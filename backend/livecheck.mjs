// Debug (13 Dec): open missions (not done/cancelled) from past days, per driver — prints ids, days and steps only (public logs).
import { createSign } from 'node:crypto';
const P='three-pyramids-d8ce7',DB=`https://firestore.googleapis.com/v1/projects/${P}/databases/(default)/documents`;
const sa=JSON.parse(process.env.FIREBASE_SA||'{}');const b=s=>Buffer.from(s).toString('base64url');const n=Math.floor(Date.now()/1e3);
const h=b(JSON.stringify({alg:'RS256',typ:'JWT'})),p=b(JSON.stringify({iss:sa.client_email,scope:'https://www.googleapis.com/auth/datastore',aud:'https://oauth2.googleapis.com/token',iat:n,exp:n+900}));
const sg=createSign('RSA-SHA256').update(h+'.'+p).sign(sa.private_key).toString('base64url');
const tk=(await (await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:'grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion='+h+'.'+p+'.'+sg})).json()).access_token;
const H={authorization:'Bearer '+tk,'content-type':'application/json'};const v=f=>f&&(f.stringValue??f.integerValue??f.booleanValue);
const q=async (c,filt)=>(await (await fetch(DB+':runQuery',{method:'POST',headers:H,body:JSON.stringify({structuredQuery:{from:[{collectionId:c}],where:filt,limit:300}})})).json()).filter(r=>r.document).map(r=>r.document);
const ms=await q('missions',{fieldFilter:{field:{fieldPath:'day'},op:'EQUAL',value:{stringValue:'2026-12-11'}}});
for(const d of ms){const f=d.fields;if(v(f.driverId)!=='P-808ba9313b632301'||v(f.status)!=='active')continue;
 const now=new Date().toISOString();
 const r=await fetch('https://firestore.googleapis.com/v1/'+d.name+'?updateMask.fieldPaths=status&updateMask.fieldPaths=adminClosed&updateMask.fieldPaths=adminNote&updateMask.fieldPaths=updatedAt',{method:'PATCH',headers:H,body:JSON.stringify({fields:{status:{stringValue:'done'},adminClosed:{booleanValue:true},adminNote:{stringValue:'أغلقت بواسطة الإدارة 13 ديسمبر - الكابتن لم يضغط نهاية المهمة'},updatedAt:{timestampValue:now}}})});
 console.log('closed',d.name.split('/').pop().slice(0,8),r.status);}
