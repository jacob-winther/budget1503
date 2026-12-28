# Budget 1503

Personal budgeting app: Vue 3, TypeScript, Pinia, PrimeVue and Vite. It has no server. Budgets are stored in the browser's localStorage. See `README.md` for features and the release steps.

## Architecture: smart stores, dumb components

- State, business logic, calculations and persistence go in the stores: `src/stores/budgetStore.ts` for budgets, `src/stores/reportStore.ts` for reports.
- Calculations that need no state are pure functions in `src/utils/`, called by the stores.
- Components get props and emit events. They never import a store or touch localStorage. Only `App.vue` connects stores to components.
- Components may format and word what they show, and keep UI state that nothing else needs, such as form drafts or whether a list is expanded.
- If a change does not fit these rules, say so and ask before changing the rules or the README.

## Commands

```bash
npm ci                            # install
npm run dev                       # start locally
npx vitest run                    # all tests once
npx vitest run src/stores         # some of the tests
npx vue-tsc --noEmit              # type check
npm run build                     # type check and build to dist/
```

Run the tests and the type check before committing. Put tests in a `__tests__` folder next to the code.

## Private data

This repository is public. Never commit real budget data, including names of people, categories or entries from someone's budget. Make up names and amounts in tests, comments, screenshots and pull requests.

Saved data must keep working: do not rename localStorage keys or change the stored format without migrating existing data. Wrap keys in `storageKey()` from `src/utils/environment.ts`, because the test and production sites share one localStorage.

## Releases

- `main` only accepts pull requests. Merging one builds the app and publishes it to the test site.
- Production changes only through the "Promote to production" workflow, which publishes a build that is already on test. Run it only when asked.
- The first two parts of the version come from `package.json`. The last is the run number of `deploy.yml`, so do not rename that file without raising the version, and never lower the version.
- The release marked "Latest" on GitHub is what production runs. Do not change it by hand.
