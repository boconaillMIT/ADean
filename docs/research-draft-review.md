# Research Pre-Check (DLC)

Sender-facing Outlook compose add-in for proposal waiver and one-time PI/Co-PI status requests. Request type defaults to **Detect from the email**. Parley infers waiver versus PI/Co-PI status from the current draft and supplied attachment text; the result names the detected checklist. The sender can override the type if needed and explicitly select the PI requester category. If both requests are actually made in the same email, the pane asks for two separate emails and offers no combined prompt insertion. Merely naming a PI, including a policy/template link, or quoting an older request is not a combined request. The existing read-mode manifest is unchanged.

## Cc and endorsement

The pane reads the actual resolved Cc recipients through Outlook. Copying an identified department/division head or lab director satisfies the PI endorsement check; a separate approval statement is not demanded. An explicit endorsement in the draft still counts. The model extracts role identities from supplied text and explicitly labeled recipients, then code matches email addresses or full names against Cc. An arbitrary mentor or copied person is not assumed to be the head. If the role is unclear, expand **Cc and department-head endorsement** and confirm that the head is one of the Cc recipients. That confirmation counts only when Cc is nonempty and is cleared when the recipient list changes.

Waiver review separately requires the proposal PI to be on actual Cc. A statement in the body that the PI is copied is insufficient on its own. A missing copy is shown as an action to perform in Outlook, not a text field to insert. The reviewer does not modify recipients. Any change to Cc during review or before insertion invalidates the old result. Unreadable Cc data produces an error instead of being mistaken for an empty list.

The proposed researcher's Kerberos username is required for every PI requester category in both sender and HQ review. The model may extract it only from an explicitly identified username or the researcher's own MIT email address, never from a sender/mentor signature or by guessing from the name. Missing or placeholder usernames fail the checklist. The extracted username prefills HQ's editable Kerberos save field; account existence is not checked against a directory.

Incomplete requests include the user-supplied resources at the bottom of the missing-information text: PI guidance plus PI template for failed PI checks, and the waiver template for failed waiver checks. Sender insertion suppresses links already in the draft. HQ's missing-information reply previews contain the same links. Successful checks add no failure resources. `research-request-resources.js` supplies the shared URLs and must be deployed with both pages.

The review lists missing required items and previews labeled prompts such as:

> Career Trajectory: [describe how leading this proposal supports the researcher’s career development and future research goals]

Use **Paste attachment text (optional)** to supply relevant text copied from a PDF, Word document, or other attachment. The review considers both the draft and the pasted evidence. Files attached to the email are not opened automatically. Pasting here does not attach a file or insert its contents into the draft. Pasted text stays available for subsequent reviews while the pane remains open. The combined draft and pasted text limit is 120,000 characters.

Select the fields to insert, then choose **Insert selected prompts**. Outlook prepends the prompts without replacing the draft or selection. Complete the bracketed text and run the review again. Unfilled prompts remain missing and are not inserted twice. Changing the draft, Cc recipients, head confirmation, or pasted attachment text requires a fresh review before inserting prompts. This is a presence check, not policy approval, and does not write to Quickbase or send mail.

## Sender icon

The sender add-in uses a teal document-and-pencil icon (`icons/research-draft.svg`, with PNGs at 16, 32, 64, 80 and 128 pixels). SOE HQ Research Pre-Check retains its blue checkmark. Manifest version 1.0.1.0 points only the sender add-in to the new assets.

## School selection and shared installation

The original `manifest.xml` now includes both received-message and compose buttons, retains its original add-in ID, and defaults to SOE. Its pane offers SOE, SHASS, Sloan, SCC, SA&P, VPR and Provost’s Office. The choice saves in Outlook roaming settings with an account-scoped browser fallback. SOE retains its existing checks and receiver workflow. Other profiles route to the generic reviewer without Quickbase access. SHASS and VPR PI requests require CV/biosketch/résumé evidence or explicit user confirmation; files are not opened automatically. VPR's published checklist is the provisional baseline for other non-SOE schools, visibly labeled pending local confirmation. See `generic-research/README.md` for profile details.

Existing installations gain the school selector when the hosted pane reloads. Updating the installed original manifest is required to add its compose button. The separate sender manifest remains supported for compatibility.

## Publish and install

Deploy `research-compose.html`, `research-compose.css`, `research-compose-rules.js`, `research-compose.js`, `research-review-manifest.xml`, `icons/research-draft-*` PNGs and the updated `netlify/functions/parley-waiver-check.js` to the existing ADean/waivercheck site. The function uses the existing server-side `PARLEY_RESEARCH_API_KEY`. Install `research-review-manifest.xml` as a custom Outlook add-in for each sender (or distribute through the institution’s add-in deployment process). The new add-in has its own ID and appears in the message compose window as **Research Pre-Check (DLC)**. The recipient’s Research Pre-Check installation remains separate.

## Checks

`node --test tests/research-compose.test.js tests/research-compose-ui.test.js`

Tests use synthetic drafts and mocked Office/Parley calls. They cover checklist categories, placeholders, combined requests, incomplete model responses, insertion failures/retry, stale drafts, and preserving draft content. A live Outlook installation and end-to-end Parley review still need mailbox validation.

## DLC installation name

The separate sender manifest is named **Research Pre-Check (DLC)** in Outlook and on its compose button. Version 1.1.0.1 preserves sender add-in ID `1da22b90-85d0-4c65-b71c-5d23017c6e42` and its teal document-and-pencil icon. Install `research-review-manifest.xml` to restore the DLC sender add-in without replacing the School reviewer.

## Embedded resource links

The sender preview and inserted HTML email content use clickable document titles for helpful resources. Draft HTML is checked locally to avoid duplicating links whose URLs are hidden behind a title. Only the plain-text draft is sent for review. Plain-text emails retain readable URLs; use HTML email format for embedded links. Existing email content and signatures are preserved by prepending.
