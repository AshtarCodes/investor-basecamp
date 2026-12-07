# How well does vision extraction read your real screenshots?

Type: prototype
Status: closed (out of scope)

## Question

Run the OpenAI vision model ("GPT-6 Luna") with a draft structured-output schema over your real thinkorswim Position Statement and schwab.com Positions screenshots, and look at the results together.

Decide from what you see:

- the extraction schema (which fields to ask for, and how option descriptions become contracts)
- the cross-check tolerances that flag a row for review
- whether multi-screenshot merging into one Simulated Portfolio is needed in practice
- the exact model id, and the cost per screenshot

## Comments

**2026-12-07:** Ruled out of scope. You no longer need screenshot import, so Simulated Portfolios start empty or as a copy of another Portfolio. See the map's Out of scope.
