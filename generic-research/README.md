# Research Request Review — shareable MIT-unit edition

The original Research Pre-Check manifest now supports both received-email and draft review with one saved school preference. SOE is the default; SHASS, Sloan, SCC, SA&P, VPR and Provost’s Office can be selected in the pane. Existing SOE pages retain their original workflow. Other schools use this general reviewer, which does not access Quickbase or preselect routing recipients.

## Install and share

Download `https://waivercheck.netlify.app/manifest.xml`. In a browser signed into your MIT mailbox, open `https://aka.ms/olksideload`, then choose **My add-ins → Custom Add-ins → Add a custom add-in → Add from File** and select the XML file. Accept the installation prompt. The original add-in ID is retained. Its received-email button remains Research Pre-Check and its compose button is Review before sending. The separate sender and generic manifests remain available for compatibility with earlier installations; new users need only the original shared manifest.

On a received email, choose **Research Request Review / Check research request**. While composing, choose **Review before sending** under the same app. The add-in runs only when you ask it to check; it has no automatic Send trigger.

Other units can install the same manifest. Installation does not require distributing a server key. If custom add-ins are restricted for a mailbox, its administrator must permit or deploy the add-in.

## What it does

- Detects waiver versus PI-status requests. You can override the type and PI requester category.
- Checks required information including researcher Kerberos for PI requests and the PI being copied on waivers.
- Counts an identified copied department/lab head as endorsement; an explicit endorsement also counts.
- Includes text pasted from attachments. It does not open attachment files automatically.
- Offers an editable missing-information reply or review summary. Reply opens to the original sender only. New summary emails have no recipients, Cc or Bcc preselected. The user reviews and sends any draft.
- In compose mode, inserts editable prompts only after the user selects the action. Requests for both waiver and PI status are flagged for separate emails.

## What makes this edition generic

There are no named approvers, fixed individual recipients, fixed routing mailboxes, RAS staff directories, database connections, approval buttons, history queries, automatic approval decisions, unit-specific effort caps or fiscal-year exception rules. There are no Quickbase lookups or writes.

School preferences save per user/add-in in Outlook roaming settings, with an account-scoped browser fallback when roaming storage is unavailable. A failed roaming save uses the pending device preference rather than silently reverting to the older Outlook choice. SOE requires no initial selection. School changes route to the appropriate page and discard previous review results.

SHASS and VPR PI-status requests require a CV, biosketch or résumé. Users may explicitly confirm that the document is included or paste the document text. The checker does not open or verify file contents. A reference to an attachment alone does not verify it. CVs are not required by this feature for waivers, SOE, Sloan, SCC, SA&P or Provost’s Office. VPR's configured PI list also checks the researcher's position and a statement covering space, resources and oversight. Source: https://research.mit.edu/research-policies-and-procedures/policies-and-procedures-vpr-units/requesting-principal-and-other (checked December 11, 2026). SHASS's CV requirement was supplied by the user.

SHASS, Sloan, SCC, SA&P and Provost’s Office use the VPR checklist as a provisional baseline, with a visible notice to confirm their local requirements. CV evidence is mandatory only for the confirmed SHASS and VPR profiles. These are not claims that every school has identical policies. Add future local rules centrally in `research-schools.js` and corresponding extraction fields in `generic-research/rules.js`.

Optional PI guidance, PI template and waiver template URLs save separately per school in the browser. Non-SOE schools start with the public VPR guidance link, labeled as reference guidance where local applicability is unconfirmed. No SOE policy/template links or named approvers are carried into another school's review.

Selected email text, subject, Cc names/addresses and pasted text go to the hosted review function and MIT Parley when Check is selected. The application code does not save those request contents to a database. Hosting and Parley retain their own service logging/retention behavior.

## Host your own copy

For the school-aware edition, deploy the complete reviewed source tree, including `research-schools.js`, `research-school-settings.js`, the SOE pages and generic-review files. Set server environment variables as appropriate for the workflows you enable. The generic service requires only `PARLEY_RESEARCH_API_KEY`. The older standalone ZIP is a legacy package and does not contain the shared school selector. Never put a server key in browser code or manifests.

Replace `https://waivercheck.netlify.app` in every manifest URL with your HTTPS host. Use a new add-in GUID if your independently hosted copy should install alongside this one. Do not deploy this package over an unrelated site's configuration without adapting it.

The isolated generic backend calls only MIT Parley. Source tests use synthetic data and mocked services.

## Embedded links

Configured guidance and template links use clickable document titles in the live email preview and in reply, new-email and HTML compose drafts. The editable text box retains URLs for editing. Existing links in compose drafts are checked to avoid inserting duplicates. Plain-text emails retain readable URLs; use HTML email format for embedded links.
