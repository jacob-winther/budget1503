<script setup lang="ts">
import { computed, ref } from 'vue'
import Button from 'primevue/button'
import ReportChart, { type ChartSeries } from './ReportChart.vue'
import type { BudgetData } from '../types/budget'
import {
  annualGrowth,
  averageMonthlyExpenses,
  buildYearReports,
  compareYears,
  findConstantItems,
  findLargestSwings,
  getBudgetChoices,
  getExpenseCategories,
  getSelectedBudgets,
  rankExpenses,
  relativeChange,
  type ExpenseChange,
  type ExpenseLevel,
  type ReportSettings,
  type YearChange,
} from '../utils/budgetStatistics'
import {
  formatCurrency,
  formatPercent,
  formatSignedCurrency,
  formatSignedPercent,
} from '../utils/formatting'

const props = defineProps<{
  data: BudgetData
  months: string[]
  settings: ReportSettings
}>()

const emit = defineEmits<{
  (event: 'close'): void
  (event: 'select-budget', year: number, budgetId: string): void
  (event: 'join-category', categoryKey: string, targetKey: string | null): void
}>()

const INCOME_COLOR = '#257de0'
const EXPENSE_COLOR = '#f47230'
const NEGATIVE_COLOR = '#ec4647'
const OTHER_COLOR = '#b4b4b4'
// Checked for colour-blind safety in this order, so keep the order when changing it.
const CATEGORY_COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17']
const CHANGE_LIMIT = 8

const inflationInput = ref<number | string>(0)
const categoryMode = ref<'amount' | 'share'>('amount')
const followedKey = ref<string | null>(null)
const selectedFromYear = ref<number | null>(null)
const selectedToYear = ref<number | null>(null)
const changeLevel = ref<ExpenseLevel>('category')
const showAllChanges = ref(false)

const inflation = computed(() => Math.min(Math.max(Number(inflationInput.value) || 0, 0), 50))
const budgetChoices = computed(() => getBudgetChoices(props.data, props.settings).filter(({ budgets }) => budgets.length > 1))
const joinableCategories = computed(() => {
  const all = getExpenseCategories(getSelectedBudgets(props.data, props.settings))
  const joined = props.settings.joinedCategories
  const targets = new Set(Object.values(joined))

  return all.map((category) => ({
    ...category,
    period: `${category.years[0]}${category.years.length > 1 ? `–${category.years[category.years.length - 1]}` : ''}`,
    target: joined[category.key] ?? '',
    // Joining a category that others already count as would hide where those end up.
    isTarget: targets.has(category.key),
    options: all.filter(({ key }) => key !== category.key && (joined[key] === undefined || key === joined[category.key])),
  }))
})
const reports = computed(() => buildYearReports(props.data, props.settings, inflation.value))
const first = computed(() => reports.value[0])
const latest = computed(() => reports.value[reports.value.length - 1])
const previous = computed(() => reports.value[reports.value.length - 2])
const hasHistory = computed(() => reports.value.length > 1)

// Charts keep a slot for years without a budget, so distances in time stay true.
const chartYears = computed(() =>
  hasHistory.value
    ? Array.from({ length: latest.value.year - first.value.year + 1 }, (_, index) => first.value.year + index)
    : reports.value.map((report) => report.year),
)
const yearLabels = computed(() => chartYears.value.map(String))
const reportByYear = computed(() => new Map(reports.value.map((report) => [report.year, report])))

const incomeAndExpenses = computed<ChartSeries[]>(() => [
  { name: 'Income', color: INCOME_COLOR, values: chartYears.value.map((year) => reportByYear.value.get(year)?.income ?? null) },
  { name: 'Expenses', color: EXPENSE_COLOR, values: chartYears.value.map((year) => reportByYear.value.get(year)?.expenses ?? null) },
])

const leftOver = computed<ChartSeries[]>(() => [
  { name: 'Left over', color: INCOME_COLOR, values: chartYears.value.map((year) => reportByYear.value.get(year)?.difference ?? null) },
])

const categories = computed(() => rankExpenses(reports.value, 'category'))
const items = computed(() => rankExpenses(reports.value, 'item'))

const categorySeries = computed<ChartSeries[]>(() => {
  // A single leftover category is shown by name rather than as "Other".
  const top = categories.value.slice(0, CATEGORY_COLORS.length)
  const rest = categories.value.slice(CATEGORY_COLORS.length)

  const toValues = (keys: string[]) =>
    chartYears.value.map((year) => {
      const report = reportByYear.value.get(year)
      if (!report) return null
      const amount = keys.reduce((total, key) => total + (report.categories.get(key)?.total ?? 0), 0)
      if (categoryMode.value === 'amount') return amount
      return report.expenses > 0 ? amount / report.expenses : null
    })

  return [
    ...top.map(({ key, name }, index) => ({ name, color: CATEGORY_COLORS[index], values: toValues([key]) })),
    ...(rest.length > 0
      ? [
          {
            name: rest.length === 1 ? rest[0].name : `Other (${rest.length} categories)`,
            color: OTHER_COLOR,
            values: toValues(rest.map(({ key }) => key)),
          },
        ]
      : []),
  ]
})

const formatShareAxis = (value: number): string => formatPercent(value, 0)

const followed = computed(() => {
  const options = [
    ...categories.value.map((entry) => ({ ...entry, level: 'category' as const, id: `category:${entry.key}` })),
    ...items.value.map((entry) => ({ ...entry, level: 'item' as const, id: `item:${entry.key}` })),
  ]
  const selected = options.find((option) => option.id === followedKey.value) ?? options[0]
  if (!selected) return null

  const points = reports.value.flatMap((report) => {
    const amount = (selected.level === 'category' ? report.categories : report.items).get(selected.key)
    return amount ? [{ year: report.year, total: amount.total }] : []
  })
  const start = points[0]
  const end = points[points.length - 1]
  const change = relativeChange(start.total, end.total)
  const growth = annualGrowth(start.total, end.total, end.year - start.year)

  return {
    ...selected,
    start,
    end,
    change,
    growth,
    series: [
      {
        name: selected.name,
        color: EXPENSE_COLOR,
        values: chartYears.value.map((year) => points.find((point) => point.year === year)?.total ?? null),
      },
    ],
  }
})

const fromReport = computed(() => reportByYear.value.get(selectedFromYear.value ?? NaN) ?? first.value)
const toReport = computed(() => reportByYear.value.get(selectedToYear.value ?? NaN) ?? latest.value)

const changeGroups = computed(() => {
  const changes = compareYears(fromReport.value, toReport.value, changeLevel.value)
  const rises = changes.filter(({ change }) => change > 0)
  const falls = changes.filter(({ change }) => change < 0).reverse()
  const limit = showAllChanges.value ? Infinity : CHANGE_LIMIT

  return [
    { title: 'Went up', empty: 'Nothing went up.', count: rises.length, rows: rises.slice(0, limit) },
    { title: 'Went down', empty: 'Nothing went down.', count: falls.length, rows: falls.slice(0, limit) },
  ]
})
const hasMoreChanges = computed(() => changeGroups.value.some(({ count }) => count > CHANGE_LIMIT))

const describeChange = ({ status, percent }: ExpenseChange): string => {
  if (status !== 'changed') return status === 'new' ? 'New' : 'Gone'
  return percent === null ? '–' : formatSignedPercent(percent)
}

const monthAverages = computed(() => averageMonthlyExpenses(reports.value))
const monthSeries = computed<ChartSeries[]>(() => [{ name: 'Average expenses', color: EXPENSE_COLOR, values: monthAverages.value }])
const monthSummary = computed(() => {
  const highest = Math.max(...monthAverages.value)
  const lowest = Math.min(...monthAverages.value)
  if (highest - lowest < 0.5) return 'Every month costs the same on average.'

  return `${props.months[monthAverages.value.indexOf(highest)]} is the most expensive month and ${props.months[monthAverages.value.indexOf(lowest)]} the cheapest.`
})

const tiles = computed(() => {
  const now = latest.value
  const before = previous.value
  const sinceBefore = before ? relativeChange(before.expenses, now.expenses) : null
  const result = [
    {
      label: `Expenses in ${now.year}`,
      value: formatCurrency(now.expenses),
      note: before
        ? `${formatSignedCurrency(now.expenses - before.expenses)}${sinceBefore === null ? '' : ` (${formatSignedPercent(sinceBefore)})`} from ${before.year}`
        : `${formatCurrency(now.expenses / 12)} a month`,
    },
    {
      label: `Left over in ${now.year}`,
      value: formatCurrency(now.difference),
      note: now.savingsRate === null ? 'No income in the budget' : `${formatPercent(now.savingsRate)} of income`,
    },
  ]

  if (!hasHistory.value) return result

  const describeGrowth = (from: number, to: number) => {
    const total = relativeChange(from, to)
    const yearly = annualGrowth(from, to, now.year - first.value.year)
    return {
      value: total === null ? '–' : formatSignedPercent(total),
      note: yearly === null ? 'Cannot be compared' : `${formatSignedPercent(yearly)} a year on average`,
    }
  }

  return [
    ...result,
    { label: `Expenses since ${first.value.year}`, ...describeGrowth(first.value.expenses, now.expenses) },
    { label: `Income since ${first.value.year}`, ...describeGrowth(first.value.income, now.income) },
  ]
})

const describeSwing = (swing: YearChange): string => {
  const percent = swing.percent === null ? '' : ` (${formatSignedPercent(swing.percent)})`
  const driver = swing.driver ? `, mostly ${swing.driver.name} (${formatSignedCurrency(swing.driver.change)})` : ''
  return `${formatSignedCurrency(swing.change)}${percent} from ${swing.fromYear} to ${swing.toYear}${driver}.`
}

const highlights = computed(() => {
  if (!hasHistory.value) return []

  const { rise, fall } = findLargestSwings(reports.value)
  const constant = findConstantItems(reports.value)
  const withRate = reports.value.filter((report) => report.savingsRate !== null)
  const bestRate = withRate.length > 0 ? withRate.reduce((best, report) => (report.savingsRate! > best.savingsRate! ? report : best)) : null
  const result: { title: string; text: string }[] = []

  if (rise) result.push({ title: 'Biggest rise in expenses', text: describeSwing(rise) })
  if (fall) result.push({ title: 'Biggest fall in expenses', text: describeSwing(fall) })
  if (bestRate) {
    result.push({
      title: 'Best year for money left over',
      text: `${bestRate.year}, with ${formatPercent(bestRate.savingsRate!)} of income left (${formatCurrency(bestRate.difference)}).`,
    })
  }
  if (constant.length > 0) {
    const names = constant.slice(0, 5).map(({ name }) => name).join(', ')
    const more = constant.length > 5 ? ` and ${constant.length - 5} more` : ''
    result.push({ title: 'In every budget', text: `${names}${more}.` })
  }

  return result
})

const summaryRows = computed(() => [
  { name: 'Total expenses', values: reports.value.map((report) => formatCurrency(report.expenses)) },
  { name: 'Total income', values: reports.value.map((report) => formatCurrency(report.income)) },
  { name: 'Left over', values: reports.value.map((report) => formatCurrency(report.difference)) },
  {
    name: 'Left over, % of income',
    values: reports.value.map((report) => (report.savingsRate === null ? '–' : formatPercent(report.savingsRate))),
  },
])
</script>

<template>
  <div class="reports">
    <div class="reports-header">
      <Button label="Back to budget" icon="pi pi-arrow-left" severity="secondary" @click="emit('close')" />
      <h2>Reports</h2>
      <span v-if="hasHistory" class="report-note">{{ reports.length }} budget years, {{ first.year }}–{{ latest.year }}</span>
    </div>

    <p v-if="reports.length === 0" class="report-card">
      There are no amounts to report on yet. Add entries to a budget, or import your budgets, and the reports appear here.
    </p>

    <template v-else>
      <div class="report-filters">
        <label v-if="hasHistory">
          Adjust for inflation
          <input v-model="inflationInput" type="number" min="0" max="50" step="0.1" data-test="inflation" />
          % a year
        </label>
      </div>
      <p v-if="hasHistory && inflation > 0" class="report-note">
        All amounts are in {{ latest.year }} money, assuming prices rose {{ formatPercent(inflation / 100, 2) }} every year.
      </p>

      <details v-if="budgetChoices.length > 0" class="report-card report-settings">
        <summary>Choose budgets ({{ budgetChoices.length }} {{ budgetChoices.length === 1 ? 'year has' : 'years have' }} more than one)</summary>
        <p class="report-note">Reports use one budget per year. Pick the version that came closest to what you did.</p>
        <div class="report-settings-grid">
          <label v-for="choice in budgetChoices" :key="choice.year">
            <span>{{ choice.year }}</span>
            <select
              :value="choice.selectedId"
              :data-test="`budget-${choice.year}`"
              @change="emit('select-budget', choice.year, ($event.target as HTMLSelectElement).value)"
            >
              <option v-for="budget in choice.budgets" :key="budget.id" :value="budget.id">
                {{ budget.name }} ({{ formatCurrency(budget.expenses) }})
              </option>
            </select>
          </label>
        </div>
      </details>

      <details v-if="joinableCategories.length > 1" class="report-card report-settings">
        <summary>Join renamed categories</summary>
        <p class="report-note">If a category got a new name along the way, count the old and the new one as the same. Your budgets do not change.</p>
        <div class="report-settings-grid">
          <label v-for="category in joinableCategories" :key="category.key">
            <span>{{ category.name }} <span class="report-note">{{ category.period }}</span></span>
            <select
              :value="category.target"
              :disabled="category.isTarget"
              :title="category.isTarget ? 'Other categories count as this one' : undefined"
              :data-test="`join-${category.key}`"
              @change="emit('join-category', category.key, ($event.target as HTMLSelectElement).value || null)"
            >
              <option value="">On its own</option>
              <option v-for="option in category.options" :key="option.key" :value="option.key">Counts as {{ option.name }}</option>
            </select>
          </label>
        </div>
      </details>

      <div class="report-tiles">
        <div v-for="tile in tiles" :key="tile.label" class="report-card report-tile">
          <span class="report-tile-label">{{ tile.label }}</span>
          <span class="report-tile-value">{{ tile.value }}</span>
          <span class="report-note">{{ tile.note }}</span>
        </div>
      </div>

      <p v-if="!hasHistory" class="report-card">Add a budget for another year to see how your expenses develop.</p>

      <template v-else>
        <section v-if="highlights.length > 0" class="report-card">
          <h3>Highlights</h3>
          <dl class="report-highlights">
            <div v-for="highlight in highlights" :key="highlight.title">
              <dt>{{ highlight.title }}</dt>
              <dd>{{ highlight.text }}</dd>
            </div>
          </dl>
        </section>

        <div class="report-columns">
          <section class="report-card">
            <h3>Income and expenses</h3>
            <ReportChart kind="line" :labels="yearLabels" :series="incomeAndExpenses" description="Income and expenses per year" />
          </section>

          <section class="report-card">
            <h3>Left over each year</h3>
            <ReportChart
              kind="columns"
              :labels="yearLabels"
              :series="leftOver"
              :negative-color="NEGATIVE_COLOR"
              description="Income minus expenses per year"
            />
          </section>
        </div>

        <section class="report-card">
          <div class="report-card-header">
            <h3>Where the money goes</h3>
            <select v-model="categoryMode" aria-label="Show categories as">
              <option value="amount">Amounts</option>
              <option value="share">Share of expenses</option>
            </select>
          </div>
          <ReportChart
            kind="columns"
            :labels="yearLabels"
            :series="categorySeries"
            :show-total="categoryMode === 'amount'"
            :format-value="categoryMode === 'share' ? formatPercent : formatCurrency"
            :format-axis="categoryMode === 'share' ? formatShareAxis : undefined"
            :axis-max="categoryMode === 'share' ? 1 : undefined"
            description="Expenses per category and year"
          />
        </section>

        <section class="report-card" data-test="changes">
          <div class="report-card-header">
            <h3>What changed from {{ fromReport.year }} to {{ toReport.year }}</h3>
            <div class="report-filters">
              <select
                :value="fromReport.year"
                aria-label="From year"
                data-test="from-year"
                @change="selectedFromYear = Number(($event.target as HTMLSelectElement).value)"
              >
                <option v-for="report in reports" :key="report.year" :value="report.year">{{ report.year }}</option>
              </select>
              <select
                :value="toReport.year"
                aria-label="To year"
                data-test="to-year"
                @change="selectedToYear = Number(($event.target as HTMLSelectElement).value)"
              >
                <option v-for="report in reports" :key="report.year" :value="report.year">{{ report.year }}</option>
              </select>
              <select v-model="changeLevel" aria-label="Compare by">
                <option value="item">Entries</option>
                <option value="category">Categories</option>
              </select>
            </div>
          </div>

          <div class="report-columns">
            <div v-for="group in changeGroups" :key="group.title" class="report-table-wrap">
              <h4>{{ group.title }} ({{ group.count }})</h4>
              <p v-if="group.count === 0" class="report-note">{{ group.empty }}</p>
              <table v-else class="report-table">
                <thead>
                  <tr>
                    <th scope="col">Expense</th>
                    <th scope="col">{{ fromReport.year }}</th>
                    <th scope="col">{{ toReport.year }}</th>
                    <th scope="col">Change</th>
                    <th scope="col">%</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="row in group.rows" :key="row.key">
                    <th scope="row">{{ row.name }}</th>
                    <td>{{ formatCurrency(row.from) }}</td>
                    <td>{{ formatCurrency(row.to) }}</td>
                    <td class="strong">{{ formatSignedCurrency(row.change) }}</td>
                    <td>{{ describeChange(row) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
          <button v-if="hasMoreChanges" class="report-link" type="button" @click="showAllChanges = !showAllChanges">
            {{ showAllChanges ? 'Show only the largest' : 'Show all changes' }}
          </button>
          <p class="report-note">Expenses are matched by name, so a renamed entry shows up as both gone and new.</p>
        </section>

        <div class="report-columns">
          <section v-if="followed" class="report-card" data-test="followed">
            <div class="report-card-header">
              <h3>{{ followed.name }} over time</h3>
              <select
                :value="followed.id"
                aria-label="Expense to follow"
                @change="followedKey = ($event.target as HTMLSelectElement).value"
              >
                <optgroup label="Categories">
                  <option v-for="entry in categories" :key="entry.key" :value="`category:${entry.key}`">{{ entry.name }}</option>
                </optgroup>
                <optgroup label="Entries">
                  <option v-for="entry in items" :key="entry.key" :value="`item:${entry.key}`">{{ entry.name }}</option>
                </optgroup>
              </select>
            </div>
            <p class="report-note">
              <template v-if="followed.start.year === followed.end.year">
                Only in the {{ followed.start.year }} budget: {{ formatCurrency(followed.start.total) }}.
              </template>
              <template v-else>
                {{ formatCurrency(followed.start.total) }} in {{ followed.start.year }}, {{ formatCurrency(followed.end.total) }} in
                {{ followed.end.year }}<template v-if="followed.change !== null">: {{ formatSignedPercent(followed.change) }}</template
                ><template v-if="followed.growth !== null">, or {{ formatSignedPercent(followed.growth) }} a year</template>.
              </template>
            </p>
            <ReportChart kind="line" :labels="yearLabels" :series="followed.series" :description="`${followed.name} per year`" />
          </section>

          <section class="report-card">
            <h3>Expenses by month</h3>
            <p class="report-note">Average over all years. {{ monthSummary }}</p>
            <ReportChart kind="columns" :labels="months" :series="monthSeries" description="Average expenses per calendar month" />
          </section>
        </div>
      </template>

      <section class="report-card">
        <h3>All years</h3>
        <div class="report-table-wrap" tabindex="0" role="region" aria-label="All years">
          <table class="report-table report-table--years">
            <thead>
              <tr>
                <th scope="col">Category</th>
                <th v-for="report in reports" :key="report.year" scope="col">{{ report.year }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="category in categories" :key="category.key">
                <th scope="row">{{ category.name }}</th>
                <td v-for="report in reports" :key="report.year">
                  {{ report.categories.has(category.key) ? formatCurrency(report.categories.get(category.key)!.total) : '–' }}
                </td>
              </tr>
            </tbody>
            <tfoot>
              <tr v-for="row in summaryRows" :key="row.name">
                <th scope="row">{{ row.name }}</th>
                <td v-for="(value, index) in row.values" :key="reports[index].year">{{ value }}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>
    </template>
  </div>
</template>
