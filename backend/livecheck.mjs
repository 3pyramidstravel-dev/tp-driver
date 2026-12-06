// Debug (2 Dec): which live/ docs exist today and whether they carry a position — prints NO coordinates (public logs).
import { createSign } from 'node:crypto';
const P='three-pyramids-d8ce7',DB=`https://firestore.googleapis.com/v1/projects/${P}/databases/(default)/documents/`;
const sa=JSON.parse(process.env.FIREBASE_SA||'{}');const b=s=>Buffer.from(s).toString('base64url');const n=Math.floor(Date.now()/1e3);
const h=b(JSON.stringify({alg:'RS256',typ:'JWT'})),p=b(JSON.stringify({iss:sa.client_email,scope:'https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email',aud:'https://oauth2.googleapis.com/token',iat:n,exp:n+900}));
const sg=createSign('RSA-SHA256').update(h+'.'+p).sign(sa.private_key).toString('base64url');
const tk=(await (await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:'grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion='+h+'.'+p+'.'+sg})).json()).access_token;
const H={authorization:'Bearer '+tk};const v=f=>f&&(f.stringValue??f.integerValue??(f.nullValue!==undefined?null:f.mapValue?'MAP':undefined));
for(const c of ['live','track']){const j=await (await fetch(DB+c+'?pageSize=300',{headers:H})).json();
 for(const d of j.documents||[]){const f=d.fields||{};if(v(f.day)!==new Date(Date.now()+2*3600e3).toISOString().slice(0,10))continue;
  console.log(c,d.name.split('/').pop().slice(0,6),'st=',v(f.st),'pos=',f.pos?(f.pos.mapValue?'YES':'null'):'-','at=',f.at?new Date(+v(f.at)).toISOString().slice(11,19):'-','stAt=',f.stAt?new Date(+v(f.stAt)).toISOString().slice(11,19):'-','drv=',(v(f.driverId)||'').slice(0,4));}}

const rt=await (await fetch('https://three-pyramids-d8ce7-default-rtdb.firebaseio.com/pos.json?access_token='+tk)).json();
for(const [k,v] of Object.entries(rt||{})) console.log('rtdb',k.slice(0,6),'at=',v&&v.at?new Date(v.at).toISOString().slice(11,19):'-','day=',v&&v.day);
const trk=await (await fetch('https://three-pyramids-d8ce7-default-rtdb.firebaseio.com/trk.json?access_token='+tk)).json();
for(const [k,v] of Object.entries(trk||{})) console.log('trk',k.slice(0,6),'ok=',v&&v.ok,'live=',v&&v.live?new Date(v.live).toISOString().slice(11,19):'-','seen=',v&&v.seen?new Date(v.seen).toISOString().slice(5,19):'-','ver=',v&&v.ver);
console.log('now',new Date().toISOString().slice(11,19));
