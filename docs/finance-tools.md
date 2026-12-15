# Finance Tools

Install `finance-tools-manifest.xml` to get **Email to Account** and **Email to Commitment** in a single **Finance Tools** Outlook ribbon group. Both commands open the existing pages, with their own icons and their existing review and creation flows.

The two original manifests also use the Finance Tools label, but separate add-ins create separate groups. The combined manifest has its own add-in identity and two controls inside one group. Outlook controls the final layout; narrow or simplified ribbons may collapse the group into a menu.

## Installation

1. Download https://waivercheck.netlify.app/finance-tools-manifest.xml and save it as XML.
2. Install this file through Outlook’s custom add-in manager using Add from File.
3. Once Finance Tools appears and both commands open, remove the separate Email to Account and Email to Commitment add-ins to avoid duplicate buttons.

The standalone `account_manifest.xml` and `commitment_manifest.xml` remain available for users who need only one tool. Removing an Outlook add-in does not delete its Quickbase records. This combined manifest changes installation and ribbon grouping only.
