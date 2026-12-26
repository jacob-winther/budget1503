import { describe, expect, it } from 'vitest'
import type { Budget, BudgetData, SectionType } from '../../types/budget'
import {
  annualGrowth,
  averageMonthlyExpenses,
  buildYearReports,
  compareYears,
  createReportSettings,
  findConstantItems,
  findLargestSwings,
  getBudgetChoices,
  rankExpenses,
  relativeChange,
} from '../budgetStatistics'

type Categories = Record<string, Record<string, number | number[]>>

let nextId = 0
const id = () => `id-${(nextId += 1)}`

/** Amounts are per month. */
const budget = (name: string, expenses: Categories, income = 0): Budget => {
  const section = (type: SectionType, categories: Categories) => ({
    id: id(),
    name: type,
    type,
    collapsed: false,
    categories: Object.entries(categories).map(([categoryName, items]) => ({
      id: id(),
      name: categoryName,
      collapsed: false,
      items: Object.entries(items).map(([itemName, amount]) => ({
        id: id(),
        categoryId: '',
        name: itemName,
        baseAmount: 0,
        months: Array.isArray(amount) ? amount : Array.from({ length: 12 }, () => amount),
        frequency: 'monthly' as const,
      })),
    })),
  })

  return { id: id(), name, sections: [section('expense', expenses), section('income', { Salary: { Pay: income } })] }
}

const years = (entries: Record<number, Budget[]>): BudgetData =>
  Object.fromEntries(Object.entries(entries).map(([year, budgets]) => [year, { budgets }]))

describe('buildYearReports', () => {
  it('totals each year and skips empty budgets', () => {
    const reports = buildYearReports(
      years({
        2009: [budget('Default', { Home: { Rent: 100 } }, 200)],
        2007: [budget('Default', { Home: { Rent: 80, Power: 20 } })],
        2008: [budget('Default', {})],
      }),
    )

    expect(reports.map(({ year, expenses, income }) => [year, expenses, income])).toEqual([
      [2007, 1200, 0],
      [2009, 1200, 2400],
    ])
    expect(reports[0].savingsRate).toBeNull()
    expect(reports[1].savingsRate).toBe(0.5)
  })

  it('uses one budget per year: the first with amounts, or the chosen one', () => {
    const data = years({
      2020: [budget('Empty', {}), budget('Draft', { Home: { Rent: 100 } }), budget('Final', { Home: { Rent: 110 } })],
    })
    const [, draft, final] = data[2020].budgets
    const choose = (budgetId: string) => ({ ...createReportSettings(), budgetIds: { 2020: budgetId } })

    expect(buildYearReports(data)[0].expenses).toBe(1200)
    expect(buildYearReports(data, choose(final.id))[0].expenses).toBe(1320)
    expect(buildYearReports(data, choose('deleted'))[0].expenses).toBe(1200)
    expect(getBudgetChoices(data, choose(final.id))).toEqual([
      {
        year: 2020,
        selectedId: final.id,
        budgets: [
          { id: draft.id, name: 'Draft', expenses: 1200 },
          { id: final.id, name: 'Final', expenses: 1320 },
        ],
      },
    ])
  })

  it('joins renamed categories and survives a circular join', () => {
    const data = years({
      2020: [budget('Default', { Groceries: { Food: 10 } })],
      2021: [budget('Default', { Household: { Food: 12 }, Snacks: { Candy: 1 } })],
    })
    const join = (joinedCategories: Record<string, string>) => ({ ...createReportSettings(), joinedCategories })
    const ranked = rankExpenses(buildYearReports(data, join({ groceries: 'household', snacks: 'groceries' })), 'category')

    expect(ranked).toEqual([{ key: 'household', name: 'Household', total: 276 }])
    expect(buildYearReports(data, join({ groceries: 'household', household: 'groceries' }))[0].expenses).toBe(120)
  })

  it('ignores punctuation and word order in names', () => {
    const reports = buildYearReports(
      years({
        2020: [budget('Default', { Børn: { 'Jacob lommepenge': 10 } })],
        2021: [budget('Default', { Børn: { 'Lommepenge – Jacob': 10 } })],
      }),
    )

    expect(rankExpenses(reports, 'item')).toMatchObject([{ name: 'Lommepenge – Jacob', total: 240 }])
  })

  it('restates amounts in the money of the latest year', () => {
    const data = years({
      2020: [budget('Default', { Home: { Rent: 100 } })],
      2022: [budget('Default', { Home: { Rent: 100 } })],
    })
    const [older, latest] = buildYearReports(data, createReportSettings(), 10)

    expect(older.expenses).toBeCloseTo(1200 * 1.21)
    expect(latest.expenses).toBe(1200)
  })

  it('follows an entry that moves category and ignores case in names', () => {
    const [before, after] = buildYearReports(
      years({
        2020: [budget('Default', { Home: { Phone: 10 } })],
        2021: [budget('Default', { Media: { 'phone ': 15 } })],
      }),
    )

    expect(compareYears(before, after, 'item')).toEqual([
      { key: 'phone', name: 'phone', from: 120, to: 180, change: 60, percent: 0.5, status: 'changed' },
    ])
  })

  it('keeps same-named entries in different categories apart in every year', () => {
    const [before, after] = buildYearReports(
      years({
        2020: [budget('Default', { Car: { Insurance: 10 } })],
        2021: [budget('Default', { Car: { Insurance: 10 }, House: { Insurance: 30 } })],
      }),
    )

    expect(compareYears(before, after, 'item')).toMatchObject([{ name: 'Insurance (House)', status: 'new', change: 360 }])
  })
})

describe('comparisons', () => {
  const reports = buildYearReports(
    years({
      2018: [budget('Default', { Home: { Rent: 100 }, Car: { Fuel: 50 } }, 300)],
      2019: [budget('Default', { Home: { Rent: 200 }, Car: { Fuel: 40 } }, 300)],
      2021: [budget('Default', { Home: { Rent: 210 } }, 300)],
    }),
  )

  it('lists changes from largest rise to largest fall', () => {
    expect(compareYears(reports[0], reports[2], 'item').map(({ name, change, status }) => [name, change, status])).toEqual([
      ['Rent', 1320, 'changed'],
      ['Fuel', -600, 'gone'],
    ])
  })

  it('finds the largest swings and what drove them', () => {
    const { rise, fall } = findLargestSwings(reports)

    expect(rise).toMatchObject({ fromYear: 2018, toYear: 2019, change: 1080, driver: { name: 'Home', change: 1200 } })
    expect(fall).toMatchObject({ fromYear: 2019, toYear: 2021, change: -360, driver: { name: 'Car', change: -480 } })
  })

  it('ranks expenses and finds the ones in every year', () => {
    expect(rankExpenses(reports, 'category').map(({ name, total }) => [name, total])).toEqual([
      ['Home', 6120],
      ['Car', 1080],
    ])
    expect(findConstantItems(reports).map(({ name }) => name)).toEqual(['Rent'])
    expect(findConstantItems([])).toEqual([])
  })

  it('averages calendar months over the years', () => {
    const onlyIn = (month: number, amount: number) => Array.from({ length: 12 }, (_, index) => (index === month ? amount : 0))
    const averages = averageMonthlyExpenses(
      buildYearReports(
        years({
          2020: [budget('Default', { Home: { Tax: onlyIn(0, 100) } })],
          2021: [budget('Default', { Home: { Tax: onlyIn(0, 300) } })],
        }),
      ),
    )

    expect(averages[0]).toBe(200)
    expect(averages[1]).toBe(0)
  })

  it('handles growth without a usable starting amount', () => {
    expect(annualGrowth(100, 121, 2)).toBeCloseTo(0.1)
    expect(annualGrowth(0, 100, 2)).toBeNull()
    expect(annualGrowth(100, 100, 0)).toBeNull()
    expect(relativeChange(0, 100)).toBeNull()
  })
})
