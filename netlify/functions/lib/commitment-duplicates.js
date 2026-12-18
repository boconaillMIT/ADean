const {createHash,createHmac,timingSafeEqual}=require('node:crypto');
const stop=new Set('a an and at by for from in of on the to with mit soe school engineering funding support commitment seed project initiative budget retention startup start up package faculty professor prof research lab laboratory fy'.split(' '));
const norm=v=>String(v??'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const words=v=>new Set(norm(v).split(' ').filter(w=>w.length>2&&!stop.has(w)&&!/^(?:fy|ay)?\d+$/.test(w)));
const cell=(r,f)=>r[f]?.value??'';
function findMatches(values,rows,sourceText=''){
 const name=norm(values.name),tokens=words(values.name),person=norm(values.person),people=words(values.person),dept=norm(values.department),amount=Number(String(values.amount??'').replace(/[$,]/g,''));
 return rows.map(r=>{const title=String(cell(r,14)),rp=norm(cell(r,28)),rpeople=words(cell(r,28)),titleTokens=words(title),overlap=[...tokens].filter(w=>titleTokens.has(w)),samePerson=Boolean(person&&rp&&(person===rp||people.size>=2&&[...people].every(w=>rpeople.has(w)))),differentPerson=Boolean(person&&rp&&!samePerson),sameDept=Boolean(dept&&dept===norm(cell(r,12))),sameAmount=String(values.amount??'').trim()!==''&&Number.isFinite(amount)&&amount===Number(cell(r,11)),exactName=Boolean(name&&tokens.size&&name===norm(title)),similarName=overlap.length>=2&&overlap.length/Math.min(tokens.size,titleTokens.size)>=0.6;
 // Greetings, Cc lists and signatures are not evidence of who benefits from a commitment.
 // Department/amount are supporting evidence only, never independent matching criteria.
 if(differentPerson||!(samePerson||exactName||similarName))return null;
 const reasons=[];if(exactName)reasons.push('Same commitment name');else if(similarName)reasons.push('Similar commitment name');if(samePerson)reasons.push('Same commitment person');if(sameDept)reasons.push('Same department');if(sameAmount)reasons.push('Same amount');
 const id=Number(cell(r,3));if(!Number.isSafeInteger(id)||id<=0)throw Error('Invalid existing commitment ID.');
 return {recordId:id,name:title,person:String(cell(r,28)),department:String(cell(r,12)),amount:cell(r,11)===''?null:Number(cell(r,11)),fy:String(cell(r,6)),status:String(cell(r,26)),reasons,score:(exactName?100:0)+(samePerson?60:0)+overlap.length*10+(sameDept?5:0)+(sameAmount?5:0),url:'https://mit.quickbase.com/db/bs2metn5i?a=dr&rid='+id};
 }).filter(Boolean).sort((a,b)=>b.score-a.score||a.recordId-b.recordId);
}
function fingerprint(values,matches,sourceText){return createHash('sha256').update(JSON.stringify({values:Object.keys(values).sort().map(k=>[k,values[k]]),sourceText,matches:[...matches].sort((a,b)=>a.recordId-b.recordId)})).digest('hex');}
function issueReview(values,matches,sourceText,key,now=Date.now()){const body=Buffer.from(JSON.stringify({expires:now+600000,fingerprint:fingerprint(values,matches,sourceText)})).toString('base64url');return body+'.'+createHmac('sha256',key).update('commitment-duplicate-review:'+body).digest('base64url');}
function validReview(token,values,matches,sourceText,key,now=Date.now()){try{const [body,sig,...extra]=String(token||'').split('.');if(extra.length||!body||!sig)return false;const expected=createHmac('sha256',key).update('commitment-duplicate-review:'+body).digest(),actual=Buffer.from(sig,'base64url');if(expected.length!==actual.length||!timingSafeEqual(expected,actual))return false;const p=JSON.parse(Buffer.from(body,'base64url'));return p.expires>now&&p.fingerprint===fingerprint(values,matches,sourceText);}catch{return false;}}
module.exports={findMatches,issueReview,validReview};
