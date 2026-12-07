# Promote the UI and remove the prototype

Status: ready-for-agent
Blocked by: [05](05-pricing-service.md)

## What

Spec: [slice 6](../spec.md#6-promote-the-ui) and [What gets removed](../spec.md#what-gets-removed). The look and behaviour are settled in [What should the Portfolio view look like?](../../portfolio-risk-wayfinding/issues/08-portfolio-view-prototype.md) and [What should the Scenario and Compare views look like?](../../portfolio-risk-wayfinding/issues/09-scenario-and-compare-views-prototype.md); match them.

- Components move from `src/components/prototype/` to `src/components/shell/`, `portfolio/` and `scenario/`, and take server data as props.
- Routes: `/` redirects to your first Portfolio, then `/p/$portfolioId`, `/p/$portfolioId/scenario`, and `/p/$portfolioId/compare?with=`, each behind the session gate. Loaders call the pricing service; Query refetches after mutations. Sign-out moves to the top bar.
- Delete everything in the spec's removal table, moving the formatters and shared types first.

## Done when

- No `/prototype` route, `prototype` directory, fixture book, toy Black-Scholes, or `prototype:*` script remains, and Knip is clean.
- Component tests (React Testing Library) for the Portfolio dropdown, the beta override in the builder, and the difference grid.
