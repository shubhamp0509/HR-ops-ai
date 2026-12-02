# Fixture policies

Synthetic HR policies for development, demos and the eval set. They are not real company policy and not legal advice.

Some clauses are deliberately out of date so the compliance module (milestone 6) has something to flag, matching the PRD's examples:

| Clause | Fixture says | Newer rule |
| --- | --- | --- |
| Leave 4.1 (both states) | Earned leave after 240 days worked | OSH Code: 180 days |
| Exit 6.1 | Full and final settlement within 45 days | Code on Wages: 2 working days |
| Benefits 5.1 | Gratuity after 5 years for all staff | IR Code: 1 year for fixed-term staff |

Load them with `pnpm db:seed:policies` (see the repo README). `manifest.json` lists each version's confirmed tags and the test question the seed runs before approving.
