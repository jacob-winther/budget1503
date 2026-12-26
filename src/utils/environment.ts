/** The test version is served from a `test/` folder below production. */
export const isTestSite = (pathname: string = typeof location === 'undefined' ? '/' : location.pathname): boolean =>
  pathname.split('/').includes('test')

/** Both versions share one origin and so one localStorage, which would let test overwrite real budgets. */
export const storageKey = (name: string, pathname?: string): string => (isTestSite(pathname) ? `test:${name}` : name)
