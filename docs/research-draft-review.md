# Research Draft Review

Sender-facing Outlook compose add-in for proposal waiver and one-time PI/Co-PI status requests. Choose waiver, PI status, or both, and explicitly select the PI requester category. The pane reuses the existing Parley research checklist through `parley-waiver-check`, with compose-only instructions for missing placeholders and user-selected types. The existing read-mode manifest is unchanged.

The proposed researcher's Kerberos username is required for every PI requester category in both sender and HQ review. The model may extract it only from an explicitly identified username or the researcher's own MIT email address, never from a sender/mentor signature or by guessing from the name. Missing or placeholder usernames fail the checklist. The extracted username prefills HQ's editable Kerberos save field; account existence is not checked against a directory.

Incomplete requests include the user-supplied resources at the bottom of the missing-information text: PI guidance plus PI template for failed PI checks, and the waiver template for failed waiver checks. Combined requests include only the references for the types that failed. Sender insertion suppresses links already in the draft. HQ's missing-information reply previews contain the same links. Successful checks add no failure resources. `research-request-resources.js` supplies the shared URLs and must be deployed with both pages.

The review lists missing required items and previews labeled prompts such as:

> Career Trajectory: [describe how leading this proposal supports the researcher’s career development and future research goals]

Use **Paste attachment text (optional)** to supply relevant text copied from a PDF, Word document, or other attachment. The review considers both the draft and the pasted evidence. Files attached to the email are not opened automatically. Pasting here does not attach a file or insert its contents into the draft. Pasted text stays available for subsequent reviews while the pane remains open. The combined draft and pasted text limit is 120,000 characters.

Select the fields to insert, then choose **Insert selected prompts**. Outlook prepends the prompts without replacing the draft or selection. Complete the bracketed text and run the review again. Unfilled prompts remain missing and are not inserted twice. A combined request deduplicates shared prompts. Changing the draft or pasted attachment text requires a fresh review before inserting prompts. This is a presence check, not policy approval, and does not write to Quickbase or send mail.

## Sender icon

The sender add-in uses a teal document-and-pencil icon (`icons/research-draft.svg`, with PNGs at 16, 32, 64, 80 and 128 pixels). SOE HQ Research Pre-Check retains its blue checkmark. Manifest version 1.0.1.0 points only the sender add-in to the new assets.

## Publish and install

Deploy `research-compose.html`, `research-compose.css`, `research-compose-rules.js`, `research-compose.js`, `research-review-manifest.xml`, `icons/research-draft-*` PNGs and the updated `netlify/functions/parley-waiver-check.js` to the existing ADean/waivercheck site. The function uses the existing server-side `PARLEY_RESEARCH_API_KEY`. Install `research-review-manifest.xml` as a custom Outlook add-in for each sender (or distribute through the institution’s add-in deployment process). The new add-in has its own ID and appears in the message compose window as **Review before sending**. The recipient’s Research Pre-Check installation remains separate.

## Checks

`node --test tests/research-compose.test.js tests/research-compose-ui.test.js`

Tests use synthetic drafts and mocked Office/Parley calls. They cover checklist categories, placeholders, combined requests, incomplete model responses, insertion failures/retry, stale drafts, and preserving draft content. A live Outlook installation and end-to-end Parley review still need mailbox validation.
