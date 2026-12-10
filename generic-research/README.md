# Research Request Review — shareable MIT-unit edition

This is a separate Outlook add-in for reviewing proposal waiver and one-time PI/Co-PI status emails. It works on received messages and on drafts. It does not replace the existing unit-specific add-ins.

## Install and share

Download `https://waivercheck.netlify.app/generic-research/manifest.xml`. In a browser signed into your MIT mailbox, open `https://aka.ms/olksideload`, then choose **My add-ins → Custom Add-ins → Add a custom add-in → Add from File** and select the XML file. Accept the installation prompt.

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

Optional PI guidance, PI template and waiver template URLs start blank. Users can add their unit’s HTTPS links in the pane. These settings save only in that browser. The checklist is a starting completeness check; the authorized reviewer must apply their own unit’s policy. This is generic across MIT units, not a claim that every institution uses these requirements.

Selected email text, subject, Cc names/addresses and pasted text go to the hosted review function and MIT Parley when Check is selected. The application code does not save those request contents to a database. Hosting and Parley retain their own service logging/retention behavior.

## Host your own copy

The ZIP contains `generic-research/`, `netlify/functions/parley-research-generic.js` and a minimal `netlify.toml`. Deploy these files to a Netlify site with Node 20 or later. Set the server environment variable `PARLEY_RESEARCH_API_KEY` to your MIT Parley key. Never put a key in the manifest, browser files or ZIP. The function imports `generic-research/rules.js`; keep that path in the deployment.

Replace `https://waivercheck.netlify.app` in every manifest URL with your HTTPS host. Use a new add-in GUID if your independently hosted copy should install alongside this one. Do not deploy this package over an unrelated site's configuration without adapting it.

The isolated generic backend calls only MIT Parley. Source tests use synthetic data and mocked services.
