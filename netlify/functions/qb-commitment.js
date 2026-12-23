const {findMatches,issueReview,validReview}=require('./lib/commitment-duplicates');
const Schedule=require('../../commitment-schedule');
const Payments=require('./lib/commitment-payments');
/*
  qb-commitment.js
  Netlify function (POST) for the Commitments table (bs2metn5i).

    { mode: "choices" }
        -> { choices: { "<fieldId>": [allowed values] } } for the multiple-choice fields,
           so the pane can fill dropdowns and Parley can be held to real values.

    { mode: "check", values: {...}, sourceText?: "..." }
        -> reads all existing commitments and returns likely matches, reasons and record links.
    { mode: "create", values: {...}, paymentSchedule:[{fy,amount,date?,type?}], sourceText?: "...", force?: true, reviewToken?: "...", attachment?: {...} }
        -> requires a complete projected-payment schedule and rechecks duplicates before creating.
           Same recipients or distinctive commitment titles require an explicit reviewed override. A signed ten-minute
           review token is bound to proposed values and current candidates; force alone cannot bypass.
           Lookup failure or incomplete pagination prevents creation. Existing rows are never edited.

  TOKEN: this table's ID starts with "br" (the Waiver/PI Status tables start with "bss"),
  so it is probably in a different QuickBase app. Set QB_FINANCE_TOKEN in Netlify env
  (a user token with access to that app). If it is not set, this falls back to QB_RESEARCH_TOKEN,
  which only works if that token also covers this app.
*/

const REALM = "mit.quickbase.com";
const TABLE_ID = "bs2metn5i";  // Commitments table (br2xvzd7a is the app ID, not a table)

const F = {
  fyStart: 6, years: 30, dateCommitted: 10, amount: 11, person: 28,
  department: 12, generalCategory: 42, detailedCategory: 13, name: 14,
  inOut: 31, adminContact: 29, status: 26, type: 16, notes: 18
};
const ATTACHMENT_FIELD = 25;   // "Attachment" (file field) - holds the .eml of the source email
const CHOICE_IDS = [F.fyStart, F.department, F.generalCategory, F.detailedCategory, F.inOut, F.status, F.type];

function qbHeaders() {
  return {
    "QB-Realm-Hostname": REALM,
    "Authorization": "QB-USER-TOKEN " + (process.env.QB_FINANCE_TOKEN || process.env.QB_RESEARCH_TOKEN),
    "Content-Type": "application/json"
  };
}
function json(status, obj) { return { statusCode: status, headers: {"Content-Type":"application/json","Cache-Control":"no-store"}, body: JSON.stringify(obj) }; }

exports.handler = async function (event) {
  if (event.httpMethod !== "POST") return json(405, { error: "Method Not Allowed" });
  let body;
  try { body = JSON.parse(event.body || "{}"); }
  catch (e) { return json(400, { error: "Invalid JSON body" }); }

  try {
    if (body.mode === "choices") return await getChoices();
    if (body.mode === "payment-options") return await getPaymentOptions();
    if (body.mode === "complete-schedule") return await recoverSchedule(body);
    if (body.mode === "check" || body.mode === "create") return await createCommitment(body.values || {}, body.force === true, body.attachment || null, body);
    return json(400, { error: "mode must be 'choices', 'payment-options', 'check', 'create' or 'complete-schedule'" });
  } catch (err) {
    console.error("qb-commitment failed; no successful creation confirmed");
    return json(500, { error: String(err.message || err) });
  }
};

async function getPaymentOptions() {
  const response = await fetch('https://api.quickbase.com/v1/fields?tableId=bs2mgyyvx', {headers:qbHeaders()});
  if (!response.ok) throw Error('Could not load scheduled-payment field settings.');
  const fields = await response.json();
  return json(200, {paymentFields:fields.filter(field => [11,12,13,14,24,25,42].includes(field.id)).map(field => ({
    id:field.id,label:field.label,fieldType:field.fieldType,required:field.required,properties:field.properties
  }))});
}

async function finishSchedule(recordId,plan,total) {
  const token=Payments.receipt(recordId,plan,total,process.env.QB_FINANCE_TOKEN||process.env.QB_RESEARCH_TOKEN);
  const url='https://'+REALM+'/db/'+TABLE_ID+'?a=dr&rid='+recordId;
  try {
    const paymentIds=await Payments.complete(fetch,qbHeaders(),recordId,plan);
    return json(200,{created:true,recordId,url,scheduleCreated:true,paymentIds});
  } catch(error) {
    return json(207,{created:true,recordId,url,scheduleCreated:false,recoveryToken:token,error:error.message});
  }
}
async function recoverSchedule(body) {
  const key=process.env.QB_FINANCE_TOKEN||process.env.QB_RESEARCH_TOKEN;
  if(!key)throw Error('QuickBase finance access is not configured.');
  const saved=Payments.readReceipt(body.recoveryToken,key);
  const r=await fetch('https://api.quickbase.com/v1/records/query',{method:'POST',headers:qbHeaders(),body:JSON.stringify({from:TABLE_ID,select:[3,11],where:'{3.EX.'+saved.recordId+'}'})});
  const data=await r.json();
  if(!r.ok||data.data?.length!==1||Number(data.data[0][3]?.value)!==saved.recordId||Schedule.cents(data.data[0][11]?.value)!==Schedule.cents(saved.total))throw Error('The commitment changed or could not be verified. Review it in Quickbase.');
  const settings=await Payments.options(fetch,qbHeaders());Payments.checkTypes(saved.plan,settings.types);
  return finishSchedule(saved.recordId,saved.plan,saved.total);
}

async function getChoices() {
  const r = await fetch("https://api.quickbase.com/v1/fields?tableId=" + TABLE_ID, { headers: qbHeaders() });
  if (!r.ok) throw new Error("QuickBase fields " + r.status + ": " + (await r.text()));
  const fields = await r.json();
  const choices = {};
  fields.forEach(function (f) {
    if (CHOICE_IDS.indexOf(f.id) >= 0) choices[f.id] = (f.properties && f.properties.choices) || [];
  });
  return json(200, { choices: choices });
}

async function createCommitment(values, force, attachment, request = {}) {
  const key=process.env.QB_FINANCE_TOKEN||process.env.QB_RESEARCH_TOKEN;
  if(!key)throw Error("QuickBase finance access is not configured.");
  const sourceText=String(request.sourceText||"").slice(0,50000);
  const rec = {};
  Object.keys(F).forEach(function (k) {
    let v = values[k];
    if (v === null || v === undefined || String(v).trim() === "") return;
    if (k === "years" || k === "amount") {
      const n = Number(String(v).replace(/[$,]/g, ""));
      if (isNaN(n)) return;
      v = n;
    } else {
      v = String(v).trim();
    }
    rec[F[k]] = { value: v };
  });

  if (!rec[F.name]) {
    return json(400, { error: "Commitment name is required." });
  }
  let plan;
  if(request.mode==='create'){
    try{plan=Schedule.validate(request.paymentSchedule,values.amount);}catch(error){return json(400,{error:error.message});}
  }

  // Optional file for the Attachment field: { fileName, data } with data as base64.
  if (attachment && attachment.fileName && attachment.data) {
    rec[ATTACHMENT_FIELD] = { value: { fileName: String(attachment.fileName), data: String(attachment.data) } };
  }

  // Always read current candidates, including when an older client sends force:true.
  const rows=[];let skip=0;
  for(let page=0;;page++){
    if(page>=200)throw Error('Existing commitment check is too large. Nothing was created.');
    const q=await fetch('https://api.quickbase.com/v1/records/query',{method:'POST',headers:qbHeaders(),body:JSON.stringify({from:TABLE_ID,select:[3,6,11,12,14,26,28],options:{skip,top:500},sortBy:[{fieldId:3,order:'ASC'}]}),signal:AbortSignal.timeout(20000)});
    if(!q.ok)throw Error('Could not check existing commitments. Nothing was created. Please try again.');
    const data=await q.json();if(!Array.isArray(data.data))throw Error('Invalid existing commitment check. Nothing was created.');
    const total=data.metadata?.totalRecords;if(!Number.isSafeInteger(total)||total<0)throw Error('Incomplete existing commitment check. Nothing was created.');
    rows.push(...data.data);skip+=data.data.length;if(skip===total)break;if(skip>total||!data.data.length)throw Error('Incomplete existing commitment check. Nothing was created.');
  }
  if(new Set(rows.map(r=>r[3]?.value)).size!==rows.length)throw Error('Existing commitment check changed during loading. Please retry.');
  const matches=findMatches(values,rows,sourceText);
  const response={duplicate:matches.length>0,matches,reviewToken:matches.length?issueReview(values,matches,sourceText,key):null};
  if(matches.length){response.recordId=matches[0].recordId;response.url=matches[0].url;}
  if(request.mode==='check')return json(200,response);
  if(matches.length&&!(force&&validReview(request.reviewToken,values,matches,sourceText,key)))return json(200,response);

  const paymentSettings=await Payments.options(fetch,qbHeaders());
  Payments.checkTypes(plan,paymentSettings.types);

  const r = await fetch("https://api.quickbase.com/v1/records", {
    method: "POST",
    headers: qbHeaders(),
    body: JSON.stringify({ to: TABLE_ID, data: [rec], fieldsToReturn: [3] })
  });
  const text = await r.text();
  if (!r.ok) throw new Error("QuickBase " + r.status + ": " + text);
  const d = JSON.parse(text);
  const lineErrors = d.metadata && d.metadata.lineErrors;
  if (lineErrors && Object.keys(lineErrors).length) {
    throw new Error("QuickBase rejected the record: " + JSON.stringify(lineErrors));
  }
  const id = (d.metadata && d.metadata.createdRecordIds && d.metadata.createdRecordIds[0]) ||
             (d.data && d.data[0] && d.data[0]["3"] && d.data[0]["3"].value);
  if(!Number.isSafeInteger(Number(id))||Number(id)<=0)throw Error('Commitment creation was not confirmed. Check Quickbase before retrying.');
  return finishSchedule(Number(id),plan,values.amount);
}
