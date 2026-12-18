# Attachment text and commitment matching

Email to Commitment includes a visible **Paste attachment text (optional)** box above **Extract commitment details**. The extractor receives the email and pasted text as separately labeled evidence, with a combined 50,000-character context limit. Oversized input is rejected rather than silently truncated. Pasted text stays in the pane after extraction; changing it clears the old form and requires extraction again. The original email attachment option remains separate.

Duplicate checking retains the email and pasted evidence as review context. Mentions of a surname in greetings, To/Cc lines, signatures or other prose do not independently select existing commitments. Matching requires the proposed recipient or a distinctive exact/similar title, and records with a different named recipient are excluded. Generic retention/funding terms and fiscal years do not count as distinctive title evidence. Department and amount are supporting details only. Existing commitments for the same recipient still appear even if amounts differ; the reviewer decides whether to create another.

Checks: `node --test tests/*.test.js`. Attachment and duplicate regression tests use synthetic messages and mocked services; they create no production records.
