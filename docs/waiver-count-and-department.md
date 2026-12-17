# Waiver recheck and department safeguards

The count endpoint accepts the current KC proposal number. It excludes that proposal from prior approvals and returns its saved waiver ordinal when it is already logged. The checklist, milestone preview and approval use this shared result; rechecking a second waiver clears any previously displayed third/final-waiver text. Slow earlier preview responses cannot overwrite newer results.

The approval action validates the entered department, Kerberos and RAS contact, checks the limit, and logs/verifies the record before opening Outlook's reply-all draft. The draft uses the ordinal returned from the saved record, including on a duplicate. Failed count/save/verification calls do not open an approval with an unverified number. Nothing sends email automatically.

The department/unit is an editable required field in the waiver pane. Model extraction considers a clearly identified submitting unit in the original requester's signature, without treating a School reviewer's signature as the submitting department or guessing the PI's home unit. A blank extracted value is always flagged as missing. Both logging paths and the server reject missing/placeholder departments. Save verification checks the persisted department and ordinal, not merely record existence.

Validation: `node --test tests/*.test.js`. Regression cases use synthetic records and mocked Office, Parley and Quickbase services. No production record or email is created by these tests.
