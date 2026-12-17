// netlify/functions/qb-waiver.js
//
// QuickBase bridge for the waiver 3-per-fiscal-year rule.
//   mode "count": how many waivers this PI (by Kerberos) already has in the current FY.
//   mode "log":   create a new waiver row (dedup on KC Proposal Number).
// QB_RESEARCH_TOKEN lives in the Netlify environment, never client-side.
//
// Deploy: netlify/functions/qb-waiver.js   Env var: QB_RESEARCH_TOKEN (a QuickBase user token
// scoped to app bssjvdn99).

const QB_REALM = "mit.quickbase.com";
const QB_TABLE = "bsskgh8yi";
const QB_API = "https://api.quickbase.com/v1";

// Field IDs (from the table's field list)
const F = {
  DATE_CREATED: 1, RECORD_ID: 3,
  FISCAL_YEAR: 6, PI: 7, DLC: 8, DEPT_ENDORSEMENT: 9, SPONSOR: 10,
  PROPOSAL_TITLE: 11, DATE_OF_REQUEST: 12, SPONSOR_DEADLINE: 13,
  DECISION_DATE: 14, DECISION: 15, REASON: 16, PRIME_SPONSOR: 17,
  RAS: 28, KC_NUMBER: 29, ANTICIPATED_RAS: 31, KERBEROS: 33, WAIVER_ORDINAL: 18,
};

function currentFY() {
  // FY runs Jul 1 - Jun 30; label = the calendar year it ENDS in (Sep 2026 -> "2027").
  const now = new Date();
  return String(now.getUTCMonth() >= 6 ? now.getUTCFullYear() + 1 : now.getUTCFullYear());
}
function todayISO() { return new Date().toISOString().slice(0, 10); }
function qesc(v) { return String(v).replace(/'/g, ""); } // QB where-literals: drop quotes defensively
function usableDepartment(value) {
  const text = String(value || "").trim();
  return text && !/^(?:\[.*\]|tbd|todo|unknown|pending|n\/?a|not (?:provided|stated)|[-?]+)$/i.test(text) ? text : "";
}
function kcKey(value) { return String(value == null ? "" : value).trim().replace(/^0+(?=\d)/, ""); }

exports.handler = async (event) => {
  const cors = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  };
  if (event.httpMethod === "OPTIONS") return { statusCode: 204, headers: cors, body: "" };
  if (event.httpMethod !== "POST") return { statusCode: 405, headers: cors, body: JSON.stringify({ error: "Use POST" }) };

  const token = process.env.QB_RESEARCH_TOKEN;
  if (!token) return { statusCode: 500, headers: cors, body: JSON.stringify({ error: "QB_RESEARCH_TOKEN is not set in the Netlify environment." }) };

  let input;
  try { input = JSON.parse(event.body || "{}"); }
  catch { return { statusCode: 400, headers: cors, body: JSON.stringify({ error: "Invalid JSON body" }) }; }

  const headers = {
    "QB-Realm-Hostname": QB_REALM,
    Authorization: "QB-USER-TOKEN " + token,
    "Content-Type": "application/json",
  };
  const fy = input.fy || currentFY();
  const ok = (obj) => ({ statusCode: 200, headers: { ...cors, "Content-Type": "application/json" }, body: JSON.stringify(obj) });
  const fail = (code, obj) => ({ statusCode: code, headers: cors, body: JSON.stringify(obj) });

  try {
    // ---------- COUNT ----------
    if (input.mode === "count") {
      const kerb = (input.kerberos || "").trim();
      if (!kerb) return fail(400, { error: "kerberos required" });
      // Only APPROVED waivers count toward the 3-per-FY limit (denied ones do not).
      const where = "{" + F.KERBEROS + ".EX.'" + qesc(kerb) + "'}AND{" + F.FISCAL_YEAR + ".EX.'" + qesc(fy) + "'}AND{" + F.DECISION + ".EX.'Approved'}";
      const r = await fetch(QB_API + "/records/query", {
        method: "POST", headers,
        body: JSON.stringify({ from: QB_TABLE, select: [F.RECORD_ID, F.KC_NUMBER, F.PROPOSAL_TITLE, F.DECISION, F.WAIVER_ORDINAL], where }),
      });
      const d = await r.json();
      if (!r.ok || !Array.isArray(d.data)) return fail(502, { error: "QuickBase count query failed", detail: d });
      const rows = (d.data || []).map((row) => ({
        kc: row[F.KC_NUMBER] && row[F.KC_NUMBER].value,
        title: row[F.PROPOSAL_TITLE] && row[F.PROPOSAL_TITLE].value,
        decision: row[F.DECISION] && row[F.DECISION].value,
        ordinal: row[F.WAIVER_ORDINAL] && row[F.WAIVER_ORDINAL].value,
      }));
      const matching = kcKey(input.kc_number) ? rows.filter(row => kcKey(row.kc) === kcKey(input.kc_number)) : [];
      const prior = rows.filter(row => !matching.includes(row));
      const savedOrdinal = matching.length === 1 ? Number(matching[0].ordinal) : NaN;
      const waiverOrdinal = Number.isInteger(savedOrdinal) && savedOrdinal > 0 ? savedOrdinal : prior.length + 1;
      return ok({ count: prior.length, approvedCount: rows.length, waiverOrdinal, alreadyLogged: matching.length > 0, fy, rows: prior });
    }

    // ---------- LOG ----------
    if (input.mode === "log") {
      const kerb = (input.kerberos || "").trim();
      const v = input.values || {};
      if (!kerb) return fail(400, { error: "kerberos required" });
      const department = usableDepartment(v.dlc);
      if (!department) return fail(400, { error: "Department / unit is required. Fill it in before logging the waiver.", field: "dlc" });

      // Dedup on KC Proposal Number
      if (v.kc_number !== undefined && v.kc_number !== null && String(v.kc_number) !== "") {
        const dupWhere = "{" + F.KC_NUMBER + ".EX.'" + qesc(v.kc_number) + "'}";
        const dr = await fetch(QB_API + "/records/query", {
          method: "POST", headers,
          body: JSON.stringify({ from: QB_TABLE, select: [F.RECORD_ID, F.WAIVER_ORDINAL, F.FISCAL_YEAR], where: dupWhere }),
        });
        const dd = await dr.json();
        if (!dr.ok || !Array.isArray(dd.data)) return fail(502, { error: "Could not check whether this proposal is already logged; nothing was saved." });
        if (dr.ok && (dd.data || []).length > 0) {
          const row = dd.data[0];
          return ok({ logged: false, duplicate: true, waiverOrdinal: row[F.WAIVER_ORDINAL]?.value,
            fy: row[F.FISCAL_YEAR]?.value, message: "KC# " + v.kc_number + " is already logged in QuickBase." });
        }
      }

      // Compute "# waiver this FY (including this proposal)" = prior approved count for this
      // Kerberos/FY + 1, so field 18 is always derived, never guessed or left blank.
      const countWhere = "{" + F.KERBEROS + ".EX.'" + qesc(kerb) + "'}AND{" + F.FISCAL_YEAR + ".EX.'" + qesc(fy) + "'}AND{" + F.DECISION + ".EX.'Approved'}";
      const cr0 = await fetch(QB_API + "/records/query", {
        method: "POST", headers,
        body: JSON.stringify({ from: QB_TABLE, select: [F.RECORD_ID], where: countWhere }),
      });
      const cd0 = await cr0.json();
      if (!cr0.ok || !Array.isArray(cd0.data)) return fail(502, { error: "Could not verify the fiscal-year waiver count; nothing was saved." });
      const priorCount = (cd0.data || []).length;
      const waiverOrdinal = priorCount + 1;
      if (v.expected_ordinal != null && Number(v.expected_ordinal) !== waiverOrdinal) {
        return fail(409, { error: "The waiver count changed during review. Recheck before saving or drafting the approval." });
      }

      const rec = {};
      const put = (fid, val) => { if (val !== undefined && val !== null && String(val) !== "") rec[fid] = { value: val }; };
      put(F.KERBEROS, kerb);
      put(F.FISCAL_YEAR, fy);
      put(F.WAIVER_ORDINAL, waiverOrdinal);
      put(F.KC_NUMBER, v.kc_number);
      put(F.PI, v.pi);
      put(F.DLC, department);
      put(F.SPONSOR, v.sponsor);
      put(F.PRIME_SPONSOR, v.prime_sponsor);
      put(F.PROPOSAL_TITLE, v.proposal_title);
      put(F.RAS, v.ras);
      put(F.REASON, v.reason_text);
      put(F.SPONSOR_DEADLINE, v.sponsor_deadline);
      put(F.DATE_OF_REQUEST, v.date_of_request || todayISO());
      put(F.DECISION, "Approved");
      put(F.DECISION_DATE, todayISO());

      const cr = await fetch(QB_API + "/records", {
        method: "POST", headers,
        body: JSON.stringify({ to: QB_TABLE, data: [rec] }),
      });
      const cd = await cr.json();
      if (!cr.ok) return fail(502, { error: "QuickBase create failed", detail: cd });

      var kcLabel = (v.kc_number !== undefined && v.kc_number !== null && String(v.kc_number) !== "")
        ? ("KC# " + v.kc_number) : "this waiver";

      // VERIFY the write actually landed, rather than trusting the create call's own HTTP status -
      // QuickBase has returned 200 in the past for writes that did not persist.
      if (v.kc_number !== undefined && v.kc_number !== null && String(v.kc_number) !== "") {
        const verifyWhere = "{" + F.KC_NUMBER + ".EX.'" + qesc(v.kc_number) + "'}";
        const vr = await fetch(QB_API + "/records/query", {
          method: "POST", headers,
          body: JSON.stringify({ from: QB_TABLE, select: [F.RECORD_ID, F.KERBEROS, F.FISCAL_YEAR, F.DLC, F.WAIVER_ORDINAL], where: verifyWhere }),
        });
        const vd = await vr.json();
        const found = vr.ok && (vd.data || []).some(row =>
          row[F.KERBEROS]?.value === kerb && String(row[F.FISCAL_YEAR]?.value) === String(fy) &&
          row[F.DLC]?.value === department && Number(row[F.WAIVER_ORDINAL]?.value) === waiverOrdinal);
        if (!found) {
          return fail(502, {
            error: "QuickBase reported the write succeeded, but the record could not be found on verification.",
            createResponse: cd,
            verifyResponse: vd,
            attemptedFields: rec,
          });
        }
        const rid = vd.data[0][String(F.RECORD_ID)] && vd.data[0][String(F.RECORD_ID)].value;
        return ok({
          logged: true,
          verified: true,
          recordId: rid || null,
          waiverOrdinal: waiverOrdinal,
          fy,
          message: "Logged " + kcLabel + " to QuickBase and verified (waiver #" + waiverOrdinal + " this FY)."
        });
      }

      // No KC# to verify against (shouldn't normally happen) - report unverified.
      return ok({
        logged: true,
        verified: false,
        waiverOrdinal: waiverOrdinal,
        message: "Logged " + kcLabel + " to QuickBase (unverified - no KC# to check)."
      });
    }

    return fail(400, { error: "Unknown mode; use 'count' or 'log'." });
  } catch (e) {
    return fail(500, { error: String(e) });
  }
};
