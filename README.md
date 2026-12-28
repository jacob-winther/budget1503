# Budget 1503

A personal budgeting app built with Vue 3, Vite, and PrimeVue. Manage multiple budgets per year, track income and expenses across categories, and export your data — all stored locally in the browser.

**Live demo:** https://jacob-winther.github.io/budget1503/ ([test version](https://jacob-winther.github.io/budget1503/test/))

## Features

- Multiple budgets per year with rename and delete support
- Income and expense tracking across customizable categories
- Calculated values with visual indicators
- Drag-and-drop row reordering
- Clean CSV export
- Reports across all years: income and expenses, money left over, spending per category, what changed between two years, any single expense over time, and an optional inflation adjustment. Choose which budget counts for years with several, and join categories that were renamed
- Printer-friendly layout optimised for A4 landscape — trigger with `Ctrl+P` / `Cmd+P`
- Every published build has its own version number, shown with the release timestamp in the app footer
- All data stored in browser localStorage — no server, no account required

## Getting started

```bash
npm install
npm run dev
```

## Build

```bash
npm run build
```

The output goes to `dist/` and can be served as a static site.

## Releasing

1. Merging a pull request to `main` runs the tests, builds once and saves the build as a prerelease such as `v1.0.24`. It goes live on the [test version](https://jacob-winther.github.io/budget1503/test/).
2. To release it, run [Promote to production](https://github.com/jacob-winther/budget1503/actions/workflows/promote.yml) with the version number from the footer of the test version. The files that were tested go live, without a new build.
3. To roll back, run the same action with an older version number.

The release marked "Latest" on GitHub is what production runs, so do not mark other releases as latest by hand.

The test version keeps its budgets apart from production in the browser. Export and import to copy them over. The first two parts of the version number come from `package.json`, and the last is the number of the workflow run.

## Tests

```bash
npm run test        # run tests in watch mode
npm run coverage    # run tests with coverage report
```

## For developers

The project follows a **smart stores / dumb components** architecture:

- All business logic, state, calculations, and persistence live in the stores: `src/stores/budgetStore.ts` for the budgets and `src/stores/reportStore.ts` for the reports
- Calculations that need no state are pure functions in `src/utils/`, called by the stores
- Components are presentational — they receive props and emit events, delegating mutations to the store
- Dialog components manage their own form state (draft values, validation) which is appropriate UI-layer responsibility

`App.vue` acts as the top-level coordinator and contains some orchestration logic (routing edits to dialogs vs inline, export/import flow). This is the main grey area in the pattern, but the overall separation of concerns is sound.

## License

GNU General Public License v3.0 — see [LICENSE](LICENSE) for details.
