import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import type { CategoryTrend, FollowedExpense, Growth, JoinableCategory, Report, ReportView, YearValues } from '../types/report'
import {
  annualGrowth,
  averageMonthlyExpenses,
  buildYearReports,
  compareYears,
  createReportSettings,
  findConstantItems,
  findLargestSwings,
  getBudgetChoices,
  getExpenseCategories,
  getSelectedBudgets,
  rankExpenses,
  relativeChange,
  type ReportSettings,
  type YearReport,
} from '../utils/budgetStatistics'
import { storageKey } from '../utils/environment'
import { useBudgetStore } from './budgetStore'

const SETTINGS_KEY = storageKey('budget-app-report-settings-v1')
const MAX_INFLATION = 50

/** Categories shown on their own. The rest are added together. */
export const TOP_CATEGORY_COUNT = 6

const createView = (): ReportView => ({
  inflation: 0,
  categoryMode: 'amount',
  followedId: null,
  fromYear: null,
  toYear: null,
  changeLevel: 'category',
})

const loadSettings = (): ReportSettings => {
  const defaults = createReportSettings()
  if (typeof localStorage === 'undefined') return defaults

  try {
    const stored = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') as Partial<ReportSettings> | null
    return { ...defaults, ...stored }
  } catch {
    return defaults
  }
}

export const useReportStore = defineStore('report', () => {
  const budgetStore = useBudgetStore()
  const settings = ref<ReportSettings>(loadSettings())
  const view = ref<ReportView>(createView())

  watch(
    settings,
    (value) => {
      if (typeof localStorage === 'undefined') return
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(value))
    },
    { deep: true },
  )

  const selectBudget = (year: number, budgetId: string): void => {
    settings.value.budgetIds[year] = budgetId
  }

  /** Counts a category as another one in reports. Without a target it stands on its own again. */
  const joinCategory = (categoryKey: string, targetKey: string | null): void => {
    if (targetKey && targetKey !== categoryKey) {
      settings.value.joinedCategories[categoryKey] = targetKey
    } else {
      delete settings.value.joinedCategories[categoryKey]
    }
  }

  const changeView = (changes: Partial<ReportView>): void => {
    Object.assign(view.value, changes)
  }

  const resetView = (): void => {
    view.value = createView()
  }

  const inflation = computed(() => Math.min(Math.max(Number(view.value.inflation) || 0, 0), MAX_INFLATION))
  const years = computed(() => buildYearReports(budgetStore.data, settings.value, inflation.value))
  const yearReports = computed(() => new Map(years.value.map((report) => [report.year, report])))
  const categories = computed(() => rankExpenses(years.value, 'category'))
  const items = computed(() => rankExpenses(years.value, 'item'))

  const chartYears = computed(() => {
    if (years.value.length === 0) return []
    const firstYear = years.value[0].year
    const latestYear = years.value[years.value.length - 1].year
    return Array.from({ length: latestYear - firstYear + 1 }, (_, index) => firstYear + index)
  })

  const valuesPerYear = (getValue: (report: YearReport) => number | null): YearValues =>
    chartYears.value.map((year) => {
      const report = yearReports.value.get(year)
      return report ? getValue(report) : null
    })

  const budgetChoices = computed(() =>
    getBudgetChoices(budgetStore.data, settings.value).filter(({ budgets }) => budgets.length > 1),
  )

  const joinableCategories = computed<JoinableCategory[]>(() => {
    const all = getExpenseCategories(getSelectedBudgets(budgetStore.data, settings.value))
    const joined = settings.value.joinedCategories
    const targets = new Set(Object.values(joined))

    return all.map((category) => ({
      ...category,
      targetKey: joined[category.key] ?? null,
      isTarget: targets.has(category.key),
      options: all.filter(({ key }) => key !== category.key && (joined[key] === undefined || key === joined[category.key])),
    }))
  })

  const categoryTrends = computed<CategoryTrend[]>(() => {
    const toValues = (keys: string[]) =>
      valuesPerYear((report) => {
        const amount = keys.reduce((total, key) => total + (report.categories.get(key)?.total ?? 0), 0)
        if (view.value.categoryMode === 'amount') return amount
        return report.expenses > 0 ? amount / report.expenses : null
      })
    const rest = categories.value.slice(TOP_CATEGORY_COUNT)

    return [
      ...categories.value
        .slice(0, TOP_CATEGORY_COUNT)
        .map(({ key, name }) => ({ name, categoryCount: 1, values: toValues([key]) })),
      ...(rest.length > 0
        ? [
            {
              name: rest.length === 1 ? rest[0].name : null,
              categoryCount: rest.length,
              values: toValues(rest.map(({ key }) => key)),
            },
          ]
        : []),
    ]
  })

  const followed = computed<FollowedExpense | null>(() => {
    const options = [
      ...categories.value.map((entry) => ({ ...entry, level: 'category', id: `category:${entry.key}` })),
      ...items.value.map((entry) => ({ ...entry, level: 'item', id: `item:${entry.key}` })),
    ]
    const selected = options.find(({ id }) => id === view.value.followedId) ?? options[0]
    if (!selected) return null

    const amountIn = (report: YearReport): number | null =>
      (selected.level === 'category' ? report.categories : report.items).get(selected.key)?.total ?? null
    const points = years.value.flatMap((report) => {
      const total = amountIn(report)
      return total === null ? [] : [{ year: report.year, total }]
    })
    const start = points[0]
    const end = points[points.length - 1]

    return {
      id: selected.id,
      name: selected.name,
      start,
      end,
      total: relativeChange(start.total, end.total),
      yearly: annualGrowth(start.total, end.total, end.year - start.year),
      values: valuesPerYear(amountIn),
    }
  })

  const comparison = computed(() => {
    const from = yearReports.value.get(view.value.fromYear ?? NaN) ?? years.value[0]
    const to = yearReports.value.get(view.value.toYear ?? NaN) ?? years.value[years.value.length - 1]
    const changes = compareYears(from, to, view.value.changeLevel)

    return {
      from,
      to,
      rises: changes.filter(({ change }) => change > 0),
      falls: changes.filter(({ change }) => change < 0).reverse(),
    }
  })

  const highlights = computed(() => ({
    ...findLargestSwings(years.value),
    bestYear: years.value.reduce<YearReport | null>((best, report) => {
      if (report.savingsRate === null) return best
      return best === null || report.savingsRate > best.savingsRate! ? report : best
    }, null),
    constantItems: findConstantItems(years.value),
  }))

  const monthAverages = computed(() => averageMonthlyExpenses(years.value))
  const monthExtremes = computed(() => {
    const highest = Math.max(...monthAverages.value)
    const lowest = Math.min(...monthAverages.value)
    if (highest - lowest < 0.5) return null

    return { highest: monthAverages.value.indexOf(highest), lowest: monthAverages.value.indexOf(lowest) }
  })

  /** Everything the reports page shows, or null when no budget has amounts. */
  const report = computed<Report | null>(() => {
    if (years.value.length === 0) return null

    const first = years.value[0]
    const latest = years.value[years.value.length - 1]
    const previous = years.value[years.value.length - 2]
    const growth = (from: number, to: number): Growth => ({
      total: relativeChange(from, to),
      yearly: annualGrowth(from, to, latest.year - first.year),
    })

    return {
      inflation: inflation.value,
      years: years.value,
      first,
      latest,
      latestChange: previous
        ? {
            sinceYear: previous.year,
            amount: latest.expenses - previous.expenses,
            percent: relativeChange(previous.expenses, latest.expenses),
          }
        : null,
      hasHistory: years.value.length > 1,
      chartYears: chartYears.value,
      income: valuesPerYear(({ income }) => income),
      expenses: valuesPerYear(({ expenses }) => expenses),
      differences: valuesPerYear(({ difference }) => difference),
      budgetChoices: budgetChoices.value,
      joinableCategories: joinableCategories.value,
      categories: categories.value,
      items: items.value,
      categoryTrends: categoryTrends.value,
      expenseGrowth: growth(first.expenses, latest.expenses),
      incomeGrowth: growth(first.income, latest.income),
      highlights: highlights.value,
      comparison: comparison.value,
      followed: followed.value,
      monthAverages: monthAverages.value,
      monthExtremes: monthExtremes.value,
    }
  })

  return { settings, view, report, selectBudget, joinCategory, changeView, resetView }
})
