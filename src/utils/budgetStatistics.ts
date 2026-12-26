import type { Budget, BudgetData, YearData } from '../types/budget'

export interface ReportSettings {
  /** The budget to use for a year that has several. Years left out use their first budget. */
  budgetIds: Record<number, string>
  /** Categories that count as another one, as category key -> category key. */
  joinedCategories: Record<string, string>
}

export const createReportSettings = (): ReportSettings => ({ budgetIds: {}, joinedCategories: {} })

export interface BudgetChoice {
  year: number
  selectedId: string
  budgets: { id: string; name: string; expenses: number }[]
}

export type ExpenseLevel = 'category' | 'item'

export interface ExpenseAmount {
  key: string
  name: string
  total: number
}

export interface YearReport {
  year: number
  expenses: number
  income: number
  difference: number
  /** Share of income left after expenses, or null when the year has no income. */
  savingsRate: number | null
  monthlyExpenses: number[]
  categories: Map<string, ExpenseAmount>
  items: Map<string, ExpenseAmount>
}

export interface ExpenseChange {
  key: string
  name: string
  from: number
  to: number
  change: number
  percent: number | null
  status: 'new' | 'gone' | 'changed'
}

export interface YearChange {
  fromYear: number
  toYear: number
  change: number
  percent: number | null
  /** The category that moved furthest in the same direction as the total. */
  driver: ExpenseChange | null
}

const toNumber = (value: unknown): number => {
  const number = Number(value)
  return Number.isFinite(number) ? number : 0
}

/** Ignores case, punctuation and word order, so "Lommepenge – Jacob" and "Jacob lommepenge" are the same expense. */
const toKey = (name: string): string => {
  const words = name.toLowerCase().match(/[\p{L}\p{N}]+/gu)
  return words ? words.sort().join(' ') : name.trim()
}

const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0)

const sortedYears = (data: BudgetData): number[] =>
  Object.keys(data)
    .map(Number)
    .sort((a, b) => a - b)

const budgetHasAmounts = (budget: Budget): boolean =>
  budget.sections.some((section) =>
    section.categories.some((category) => category.items.some((item) => item.months.some((month) => toNumber(month) !== 0))),
  )

const budgetExpenses = (budget: Budget): number =>
  sum(
    budget.sections
      .filter((section) => section.type === 'expense')
      .flatMap((section) => section.categories.flatMap((category) => category.items.flatMap((item) => item.months.map(toNumber)))),
  )

/**
 * The budgets to choose between per year, and the one in use. Several budgets in a year are versions of
 * the same plan, so they are never added together. Browsing to a year creates an empty budget for it,
 * so years and budgets without amounts are left out.
 */
export const getBudgetChoices = (data: BudgetData, settings: ReportSettings): BudgetChoice[] =>
  sortedYears(data).flatMap((year) => {
    const budgets = data[year].budgets.filter(budgetHasAmounts)
    if (budgets.length === 0) return []

    const selected = budgets.find(({ id }) => id === settings.budgetIds[year]) ?? budgets[0]
    return [
      {
        year,
        selectedId: selected.id,
        budgets: budgets.map((budget) => ({ id: budget.id, name: budget.name, expenses: budgetExpenses(budget) })),
      },
    ]
  })

/** Follows joins to the category that ends up being shown. */
const resolveCategory = (key: string, joined: Record<string, string>): string => {
  const visited = new Set<string>()
  let current = key

  while (joined[current] !== undefined && !visited.has(current)) {
    visited.add(current)
    current = joined[current]
  }

  return current
}

export interface CategoryUse {
  key: string
  name: string
  years: number[]
}

/** Every expense category in the given budgets before joining, named as in its latest year. */
export const getExpenseCategories = (selected: { year: number; budget: Budget }[]): CategoryUse[] => {
  const categories = new Map<string, CategoryUse>()

  for (const { year, budget } of selected) {
    for (const section of budget.sections) {
      if (section.type !== 'expense') continue

      for (const category of section.categories) {
        if (category.items.length === 0) continue
        const key = toKey(category.name)
        const years = categories.get(key)?.years ?? []
        categories.set(key, { key, name: category.name.trim(), years: years.includes(year) ? years : [...years, year] })
      }
    }
  }

  return [...categories.values()].sort((a, b) => a.name.localeCompare(b.name))
}

export const getSelectedBudgets = (data: BudgetData, settings: ReportSettings): { year: number; budget: Budget }[] =>
  getBudgetChoices(data, settings).map(({ year, selectedId }) => ({
    year,
    budget: data[year].budgets.find(({ id }) => id === selectedId)!,
  }))

/** Expense names that sit in several categories within one year, such as "Insurance" under both Car and House. */
const findAmbiguousItemKeys = (budgets: Budget[], joined: Record<string, string>): Set<string> => {
  const ambiguous = new Set<string>()

  for (const budget of budgets) {
    const categoryByItem = new Map<string, string>()

    for (const section of budget.sections) {
      if (section.type !== 'expense') continue

      for (const category of section.categories) {
        const categoryKey = resolveCategory(toKey(category.name), joined)

        for (const item of category.items) {
          const itemKey = toKey(item.name)
          const seenIn = categoryByItem.get(itemKey)
          if (seenIn !== undefined && seenIn !== categoryKey) ambiguous.add(itemKey)
          categoryByItem.set(itemKey, categoryKey)
        }
      }
    }
  }

  return ambiguous
}

const addAmount = (target: Map<string, ExpenseAmount>, key: string, name: string, amount: number): void => {
  const existing = target.get(key)
  target.set(key, { key, name, total: (existing?.total ?? 0) + amount })
}

/**
 * One report per year that has amounts, oldest first.
 *
 * Ids change when a budget is copied to a new year, so categories and entries are followed by name.
 * An entry keeps its history when it moves category, unless its name is used in several at once.
 *
 * A non-zero `inflationPercent` restates every amount in the money of the latest year.
 */
export const buildYearReports = (
  data: BudgetData,
  settings: ReportSettings = createReportSettings(),
  inflationPercent = 0,
): YearReport[] => {
  const selected = getSelectedBudgets(data, settings)
  if (selected.length === 0) return []

  const joined = settings.joinedCategories
  const latestYear = selected[selected.length - 1].year
  const ambiguousItems = findAmbiguousItemKeys(selected.map(({ budget }) => budget), joined)
  const categoryNames = new Map(getExpenseCategories(selected).map(({ key, name }) => [key, name]))

  return selected.map(({ year, budget }) => {
    const factor = (1 + inflationPercent / 100) ** (latestYear - year)
    const monthlyExpenses = Array.from({ length: 12 }, () => 0)
    const categories = new Map<string, ExpenseAmount>()
    const items = new Map<string, ExpenseAmount>()
    let income = 0

    for (const section of budget.sections) {
      for (const category of section.categories) {
        for (const item of category.items) {
          const months = item.months.map((month) => toNumber(month) * factor)
          const total = sum(months)

          if (section.type === 'income') {
            income += total
            continue
          }

          const ownKey = toKey(category.name)
          const categoryKey = resolveCategory(ownKey, joined)

          months.forEach((amount, index) => {
            monthlyExpenses[index] += amount
          })

          const categoryName = categoryNames.get(categoryKey) ?? categoryNames.get(ownKey)!
          const itemKey = toKey(item.name)
          addAmount(categories, categoryKey, categoryName, total)

          if (ambiguousItems.has(itemKey)) {
            addAmount(items, `${categoryKey}/${itemKey}`, `${item.name.trim()} (${categoryName})`, total)
          } else {
            addAmount(items, itemKey, item.name.trim(), total)
          }
        }
      }
    }

    const expenses = sum(monthlyExpenses)
    const difference = income - expenses

    return {
      year,
      expenses,
      income,
      difference,
      savingsRate: income > 0 ? difference / income : null,
      monthlyExpenses,
      categories,
      items,
    }
  })
}

const amountsAt = (report: YearReport, level: ExpenseLevel): Map<string, ExpenseAmount> =>
  level === 'category' ? report.categories : report.items

/** Relative change as a fraction, or null when there is no positive starting amount to compare with. */
export const relativeChange = (from: number, to: number): number | null => (from > 0 ? (to - from) / from : null)

/** Average growth per year as a fraction (compound), or null when it is undefined. */
export const annualGrowth = (from: number, to: number, years: number): number | null =>
  from > 0 && to > 0 && years > 0 ? (to / from) ** (1 / years) - 1 : null

/** Every expense seen in any year with its total over all years, largest first and named as in its latest year. */
export const rankExpenses = (reports: YearReport[], level: ExpenseLevel): ExpenseAmount[] => {
  const totals = new Map<string, ExpenseAmount>()

  for (const report of reports) {
    for (const { key, name, total } of amountsAt(report, level).values()) {
      addAmount(totals, key, name, total)
    }
  }

  return [...totals.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name))
}

/** Differences between two years, largest increase first. Unchanged expenses are left out. */
export const compareYears = (from: YearReport, to: YearReport, level: ExpenseLevel): ExpenseChange[] => {
  const before = amountsAt(from, level)
  const after = amountsAt(to, level)
  const changes: ExpenseChange[] = []

  for (const key of new Set([...before.keys(), ...after.keys()])) {
    const fromAmount = before.get(key)?.total ?? 0
    const toAmount = after.get(key)?.total ?? 0
    const change = toAmount - fromAmount

    if (Math.abs(change) < 0.005) continue

    changes.push({
      key,
      name: (after.get(key) ?? before.get(key))!.name,
      from: fromAmount,
      to: toAmount,
      change,
      percent: relativeChange(fromAmount, toAmount),
      status: !before.has(key) ? 'new' : !after.has(key) ? 'gone' : 'changed',
    })
  }

  return changes.sort((a, b) => b.change - a.change || a.name.localeCompare(b.name))
}

/** The largest rise and the largest fall in total expenses from one budget to the next. */
export const findLargestSwings = (reports: YearReport[]): { rise: YearChange | null; fall: YearChange | null } => {
  let rise: YearChange | null = null
  let fall: YearChange | null = null

  for (let index = 1; index < reports.length; index += 1) {
    const from = reports[index - 1]
    const to = reports[index]
    const change = to.expenses - from.expenses

    if (Math.abs(change) < 0.005) continue

    const isRise = change > 0
    if (Math.abs(change) <= Math.abs((isRise ? rise : fall)?.change ?? 0)) continue

    const byCategory = compareYears(from, to, 'category')
    const candidate = isRise ? byCategory[0] : byCategory[byCategory.length - 1]
    const swing: YearChange = {
      fromYear: from.year,
      toYear: to.year,
      change,
      percent: relativeChange(from.expenses, to.expenses),
      driver: candidate ?? null,
    }

    if (isRise) rise = swing
    else fall = swing
  }

  return { rise, fall }
}

/** Entries that appear in every year, largest in the latest year first. */
export const findConstantItems = (reports: YearReport[]): ExpenseAmount[] => {
  if (reports.length === 0) return []

  return [...reports[reports.length - 1].items.values()]
    .filter(({ key }) => reports.every((report) => report.items.has(key)))
    .sort((a, b) => b.total - a.total)
}

/** Expenses for each calendar month, averaged over all years. */
export const averageMonthlyExpenses = (reports: YearReport[]): number[] =>
  Array.from({ length: 12 }, (_, month) =>
    reports.length === 0 ? 0 : sum(reports.map((report) => report.monthlyExpenses[month])) / reports.length,
  )
