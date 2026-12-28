import type {
  BudgetChoice,
  CategoryUse,
  ExpenseAmount,
  ExpenseChange,
  ExpenseLevel,
  YearChange,
  YearReport,
} from '../utils/budgetStatistics'

/** What the user has picked on the reports page. Starts over each time the page is opened. */
export interface ReportView {
  inflation: number
  categoryMode: 'amount' | 'share'
  /** Level and key of the expense to follow, such as `category:home`. Null follows the largest category. */
  followedId: string | null
  /** Null compares the first and the latest year. */
  fromYear: number | null
  toYear: number | null
  changeLevel: ExpenseLevel
}

/** One value per chart year; null for years without a budget. */
export type YearValues = (number | null)[]

export interface JoinableCategory extends CategoryUse {
  targetKey: string | null
  /** Other categories count as this one, so it cannot be joined to another itself. */
  isTarget: boolean
  options: CategoryUse[]
}

export interface CategoryTrend {
  /** Null for the categories outside the largest ones, taken together. */
  name: string | null
  categoryCount: number
  values: YearValues
}

export interface Growth {
  total: number | null
  yearly: number | null
}

export interface FollowedExpense extends Growth {
  id: string
  name: string
  start: { year: number; total: number }
  end: { year: number; total: number }
  values: YearValues
}

export interface Report {
  /** Clamped to what the calculations accept. */
  inflation: number
  years: YearReport[]
  first: YearReport
  latest: YearReport
  /** Change in expenses since the budget before the latest one. */
  latestChange: { sinceYear: number; amount: number; percent: number | null } | null
  hasHistory: boolean
  /** Every year from first to latest, including those without a budget, so distances in time stay true. */
  chartYears: number[]
  income: YearValues
  expenses: YearValues
  differences: YearValues
  /** Years with several budgets to choose between. */
  budgetChoices: BudgetChoice[]
  joinableCategories: JoinableCategory[]
  categories: ExpenseAmount[]
  items: ExpenseAmount[]
  categoryTrends: CategoryTrend[]
  expenseGrowth: Growth
  incomeGrowth: Growth
  highlights: {
    rise: YearChange | null
    fall: YearChange | null
    bestYear: YearReport | null
    constantItems: ExpenseAmount[]
  }
  comparison: {
    from: YearReport
    to: YearReport
    /** Largest first. */
    rises: ExpenseChange[]
    falls: ExpenseChange[]
  }
  followed: FollowedExpense | null
  monthAverages: number[]
  /** Month indexes, or null when every month costs the same. */
  monthExtremes: { highest: number; lowest: number } | null
}
