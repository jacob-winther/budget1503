import { describe, expect, it } from 'vitest'
import { isTestSite, storageKey } from '../environment'

describe('environment', () => {
  it('recognises the test version by its folder', () => {
    expect(isTestSite('/budget1503/test/')).toBe(true)
    expect(isTestSite('/budget1503/test/index.html')).toBe(true)
    expect(isTestSite('/budget1503/')).toBe(false)
    expect(isTestSite('/budget1503/testing/')).toBe(false)
  })

  it('keeps production storage names unchanged and test ones apart', () => {
    expect(storageKey('budget-app-data-v1', '/budget1503/')).toBe('budget-app-data-v1')
    expect(storageKey('budget-app-data-v1', '/budget1503/test/')).toBe('test:budget-app-data-v1')
  })
})
