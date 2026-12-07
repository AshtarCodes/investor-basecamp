# Components

shadcn/ui is the component source. `components.json` is its config. Add a component with the shadcn CLI (`shadcn add …`); that writes `src/components/ui/<name>.tsx`. Those files are source: change the look by editing them.

App components sit next to `ui/`. `cn` comes from `src/lib/utils.ts`. `shell/` holds the top bar, the Portfolio dropdown, the holdings rail and the jump palette; `portfolio/` the Inspector; `scenario/` the builder, grids, curves and Compare. They take server data and callbacks as props and do not import server functions; the route wires them. Add Position is the one that queries, through the chain fetcher it is given.

Component tests follow the component layer in `tests/AGENTS.md`.

## Docs

shadcn/ui: https://ui.shadcn.com/llms.txt
