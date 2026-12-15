# PI-status saves from Research Pre-Check

After checking an email, every PI-status requester type has an **Add PI-status request to QuickBase** form. Review the extracted values, enter the researcher Kerberos in the labeled field at the top of the save form, the required PI-requested-for and lead PI/mentor choices, and explicitly choose a decision. Saving does not open, draft, or send an email. The existing email actions remain separate. Post-tenure status and department endorsement do not trigger automatic approval.

Use exact existing QuickBase multiple-choice values. The required fields marked in the supplied table screenshots are lead PI/mentor (20) and PI requested for (22). The app also requires Kerberos, source email subject/date and request date to identify the record and detect retries. Optional text fields can be edited before saving. Source email text includes any pasted attachment text supplied to the check.

## Backend mapping

`netlify/functions/qb-pi-status.js` writes only to PI Status table `bsskfjj57`, using server-side `QB_RESEARCH_TOKEN` as a QuickBase user token for realm `mit.quickbase.com`.

| Field | ID |
| --- | --- |
| Date of request / effort / decision date | 6 / 7 / 8 |
| DLC head endorsement choice / proposal value | 9 / 10 |
| Detailed notes / email body / email date / email subject | 14 / 15 / 16 / 17 |
| Lead PI, supervisor or mentor / PI status requested for | 20 / 22 |
| Proposal number / end / start | 23 / 24 / 25 |
| Sponsor / department | 28 / 29 |
| PI status approval / PI status request | 37 / 38 |
| Proposal title / reason PI status is needed | 41 / 42 |
| Requester's last / first name | 53 / 54 |
| Kerberos | 56 |

Fields 51/52 belong to the lead PI and are deliberately not used for the requester's name. Effort entered as 25% is sent as 0.25. Pending requests omit approval and decision-date fields; a human explicitly selects approved or not approved for decided records. The chosen decision is also recorded in Detailed Notes. The existing history endpoint treats unchecked approval as not approved, including pending records; it does not distinguish pending from denied in its historical counts.

Before creating, the function queries Kerberos + source subject + source email date. A matching request returns a link instead of creating another record. A failed duplicate lookup prevents writing. After creating, it queries the returned record ID and checks Kerberos before reporting success. If verification fails, review the linked record before retrying. This check is not a transactional uniqueness constraint: concurrent saves from separate clients can still race. Distinct requests sharing researcher, subject and date need manual review in QuickBase.

## Validation and release

Run `node --test tests/qb-pi-status.test.js`. Tests mock QuickBase and cover field mappings, explicit decisions, duplicate checks, failed writes, verification and input validation.

Browser validation used Chromium with mocked Office and API responses, including all three requester types, required decision/Kerberos, save-only behavior, failure links, duplicates and retained email actions. No real records were created. Live QuickBase validation remains blocked by the research token/settings save issue.

Deploy the updated page, Netlify function and manifest together. The manifest retains the add-in ID, is version 1.0.1.0, and labels the app and Outlook button **Research Pre-Check**. Update the installed/sideloaded manifest to refresh the Outlook name.

## Confirm unfamiliar departments

Before a PI-status request is written, the server reads Department field 29 from Quickbase. An existing choice is reused with its canonical spelling (case and spacing differences do not create a new choice). An unfamiliar nonblank value returns a confirmation response without writing a record. The pane asks whether to use that exact new department and reminds the reviewer to check for typos and labs within departments. Choosing No opens a correction box with existing choices suggested. A corrected value that is still new requires a fresh confirmation. Confirmation is tied to the exact department shown; changing it cannot reuse earlier consent. If the choices cannot be verified, no record is written. Blank optional departments remain allowed. This does not rename or clean up existing Quickbase choices.

Validation: `node --test tests/qb-pi-status.test.js tests/pi-department-ui.test.js` covers the confirmation barrier, exact consent, canonical existing choices, the correction path, failed lookups, and the existing PI-status write safeguards. Tests use synthetic data and mocked services; they do not create live records.


## Name and decision verification

Researcher first and last names now prefill from explicit extracted name components or an existing Lastname, Firstname representation. Compound names are preserved; ambiguous splits remain editable. The combined name and separate fields stay synchronized. Titles, parenthetical annotations and extra co-PIs are retained in Detailed Notes rather than person-name fields.

Explicit approved/denied decisions write Approval Status Note (11) as Approved/Denied as well as approval checkbox (37) and decision date (8). Before reporting success, the server reads back the researcher choice, first name, last name, mentor, report status, checkbox and decision date. A missing or different saved field produces an unverified-save error with a record link.

An existing single match is offered for explicit update by record ID and last-modified revision. Confirmed updates preserve prior notes. Changed revisions require a fresh confirmation; multiple matches block updating. The PPT direct-approval email action remains email-only.
