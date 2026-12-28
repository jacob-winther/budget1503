import { beforeEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import type { Budget } from '../../types/budget'
import { useBudgetStore } from '../budgetStore'
import { TOP_CATEGORY_COUNT, useReportStore } from '../reportStore'

/** Amounts are per month, with one entry per category. */
const budget = (id: string, expenses: Record<string, number>, income = 0): Budget => {
  const toCategories = (amounts: Record<string, number>) =>
    Object.entries(amounts).map(([name, amount]) => ({
      id: name,
      name,
      collapsed: false,
      items: [
        {
          id: name,
          categoryId: name,
          name: `${name} entry`,
          baseAmount: amount,
          months: Array.from({ length: 12 }, () => amount),
          frequency: 'monthly' as const,
        },
      ],
    }))

  return {
    id,
    name: id,
    sections: [
      { id: 'expense', name: 'Expenses', type: 'expense', collapsed: false, categories: toCategories(expenses) },
      { id: 'income', name: 'Income', type: 'income', collapsed: false, categories: toCategories({ Pay: income }) },
    ],
  }
}

const storeWith = (budgets: Record<number, Budget[]>) => {
  useBudgetStore().data = Object.fromEntries(Object.entries(budgets).map(([year, list]) => [year, { budgets: list }]))
  return useReportStore()
}

describe('reportStore', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('has no report without amounts', () => {
    expect(storeWith({ 2020: [budget('empty', {})] }).report).toBeNull()
  })

  it('keeps a gap for years without a budget', () => {
    const { report } = storeWith({ 2018: [budget('a', { Home: 10 }, 20)], 2020: [budget('b', { Home: 15 }, 20)] })

    expect(report).toMatchObject({
      chartYears: [2018, 2019, 2020],
      expenses: [120, null, 180],
      differences: [120, null, 60],
      latestChange: { sinceYear: 2018, amount: 60, percent: 0.5 },
      expenseGrowth: { total: 0.5 },
      monthExtremes: null,
    })
    expect(report!.highlights.bestYear?.year).toBe(2018)
  })

  it('adds the smallest categories together, as amounts or shares', () => {
    const names = Array.from({ length: TOP_CATEGORY_COUNT + 2 }, (_, index) => `Category ${index}`)
    const store = storeWith({ 2020: [budget('a', Object.fromEntries(names.map((name, index) => [name, 100 - index])))] })
    const other = () => store.report!.categoryTrends[TOP_CATEGORY_COUNT]

    expect(store.report!.categoryTrends).toHaveLength(TOP_CATEGORY_COUNT + 1)
    expect(other()).toEqual({ name: null, categoryCount: 2, values: [(94 + 93) * 12] })

    store.changeView({ categoryMode: 'share' })
    expect(other().values[0]).toBeCloseTo((94 + 93) / 772)
  })

  it('compares the chosen years and follows the chosen expense', () => {
    const store = storeWith({
      2018: [budget('a', { Home: 10, Car: 5 })],
      2019: [budget('b', { Home: 20, Car: 4 })],
      2020: [budget('c', { Home: 21, Car: 1 })],
    })

    store.changeView({ fromYear: 2019, followedId: 'item:car entry' })
    expect(store.report!.comparison).toMatchObject({
      from: { year: 2019 },
      to: { year: 2020 },
      rises: [{ name: 'Home', change: 12 }],
      falls: [{ name: 'Car', change: -36 }],
    })
    expect(store.report!.followed).toMatchObject({ name: 'Car entry', values: [60, 48, 12], total: -0.8 })

    store.changeView({ fromYear: 1999, followedId: 'item:gone' })
    expect(store.report!.comparison.from.year).toBe(2018)
    expect(store.report!.followed!.name).toBe('Home')
  })

  it('limits inflation and resets the view without touching saved choices', () => {
    const store = storeWith({ 2020: [budget('a', { Home: 10 }), budget('b', { Home: 20 })] })
    store.selectBudget(2020, 'b')
    store.changeView({ inflation: 500 })
    expect(store.report!.inflation).toBe(50)

    store.resetView()
    expect(store.report).toMatchObject({ inflation: 0, expenses: [240] })
  })

  it('offers only categories that can be joined', () => {
    const store = storeWith({ 2020: [budget('a', { Home: 10, House: 5, Car: 1 })] })
    store.joinCategory('house', 'home')
    const find = (key: string) => store.report!.joinableCategories.find((category) => category.key === key)!

    expect(store.report!.categories.map(({ name }) => name)).toEqual(['Home', 'Car'])
    expect(find('home').isTarget).toBe(true)
    expect(find('house').targetKey).toBe('home')
    expect(find('car').options.map(({ key }) => key)).toEqual(['home'])
  })

  it('remembers choices between visits', async () => {
    const store = useReportStore()
    store.selectBudget(2020, 'budget-1')
    store.joinCategory('groceries', 'household')
    store.joinCategory('car', 'transport')
    store.joinCategory('car', null)
    await nextTick()

    expect(localStorage.getItem('budget-app-report-settings-v1')).not.toBeNull()
    setActivePinia(createPinia())
    expect(useReportStore().settings).toEqual({
      budgetIds: { 2020: 'budget-1' },
      joinedCategories: { groceries: 'household' },
    })
  })

  it('starts over when saved choices are unreadable', () => {
    localStorage.setItem('budget-app-report-settings-v1', '{ bad json')
    expect(useReportStore().settings).toEqual({ budgetIds: {}, joinedCategories: {} })
  })
})
