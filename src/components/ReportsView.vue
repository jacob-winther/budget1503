<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Button from 'primevue/button'
import ReportChart, { type ChartSeries } from './ReportChart.vue'
import type { Growth, JoinableCategory, Report, ReportView } from '../types/report'
import type { ExpenseChange, YearChange, YearReport } from '../utils/budgetStatistics'
import {
  formatCurrency,
  formatPercent,
  formatSignedCurrency,
  formatSignedPercent,
} from '../utils/formatting'

const props = defineProps<{
  report: Report | null
  view: ReportView
  months: string[]
}>()

const emit = defineEmits<{
  (event: 'close'): void
  (event: 'select-budget', year: number, budgetId: string): void
  (event: 'join-category', categoryKey: string, targetKey: string | null): void
  (event: 'change-view', changes: Partial<ReportView>): void
}>()

const INCOME_COLOR = '#257de0'
const EXPENSE_COLOR = '#f47230'
const NEGATIVE_COLOR = '#ec4647'
const OTHER_COLOR = '#b4b4b4'
// One per category the store shows on its own. Checked for colour-blind safety in this order.
const CATEGORY_COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17']
const CHANGE_LIMIT = 8
const CONSTANT_LIMIT = 5

const showAllChanges = ref(false)
// Kept as typed, so a half-written number is not replaced while typing.
const inflationInput = ref<number | string>(props.view.inflation)
watch(inflationInput, (value) => emit('change-view', { inflation: Number(value) || 0 }))

const selectedValue = (event: Event): string => (event.target as HTMLSelectElement).value

const yearLabels = computed(() => props.report?.chartYears.map(String) ?? [])
const incomeAndExpenses = computed<ChartSeries[]>(() => [
  { name: 'Income', color: INCOME_COLOR, values: props.report?.income ?? [] },
  { name: 'Expenses', color: EXPENSE_COLOR, values: props.report?.expenses ?? [] },
])
const leftOver = computed<ChartSeries[]>(() => [
  { name: 'Left over', color: INCOME_COLOR, values: props.report?.differences ?? [] },
])
const categorySeries = computed<ChartSeries[]>(() =>
  (props.report?.categoryTrends ?? []).map(({ name, categoryCount, values }, index) => ({
    name: name ?? `Other (${categoryCount} categories)`,
    color: CATEGORY_COLORS[index] ?? OTHER_COLOR,
    values,
  })),
)
const followedSeries = computed<ChartSeries[]>(() =>
  props.report?.followed
    ? [{ name: props.report.followed.name, color: EXPENSE_COLOR, values: props.report.followed.values }]
    : [],
)
const monthSeries = computed<ChartSeries[]>(() => [
  { name: 'Average expenses', color: EXPENSE_COLOR, values: props.report?.monthAverages ?? [] },
])

const formatShareAxis = (value: number): string => formatPercent(value, 0)

const formatPeriod = ({ years }: JoinableCategory): string =>
  years.length > 1 ? `${years[0]}–${years[years.length - 1]}` : `${years[0]}`

const describeGrowth = ({ total, yearly }: Growth) => ({
  value: total === null ? '–' : formatSignedPercent(total),
  note: yearly === null ? 'Cannot be compared' : `${formatSignedPercent(yearly)} a year on average`,
})

const describeLatestChange = ({ sinceYear, amount, percent }: NonNullable<Report['latestChange']>): string =>
  `${formatSignedCurrency(amount)}${percent === null ? '' : ` (${formatSignedPercent(percent)})`} from ${sinceYear}`

const tiles = computed(() => {
  if (!props.report) return []
  const { first, latest, latestChange, hasHistory, expenseGrowth, incomeGrowth } = props.report

  return [
    {
      label: `Expenses in ${latest.year}`,
      value: formatCurrency(latest.expenses),
      note: latestChange ? describeLatestChange(latestChange) : `${formatCurrency(latest.expenses / 12)} a month`,
    },
    {
      label: `Left over in ${latest.year}`,
      value: formatCurrency(latest.difference),
      note: latest.savingsRate === null ? 'No income in the budget' : `${formatPercent(latest.savingsRate)} of income`,
    },
    ...(hasHistory
      ? [
          { label: `Expenses since ${first.year}`, ...describeGrowth(expenseGrowth) },
          { label: `Income since ${first.year}`, ...describeGrowth(incomeGrowth) },
        ]
      : []),
  ]
})

const describeSwing = ({ change, percent, fromYear, toYear, driver }: YearChange): string => {
  const share = percent === null ? '' : ` (${formatSignedPercent(percent)})`
  const cause = driver ? `, mostly ${driver.name} (${formatSignedCurrency(driver.change)})` : ''
  return `${formatSignedCurrency(change)}${share} from ${fromYear} to ${toYear}${cause}.`
}

const highlights = computed(() => {
  if (!props.report) return []
  const { rise, fall, bestYear, constantItems } = props.report.highlights
  const result: { title: string; text: string }[] = []

  if (rise) result.push({ title: 'Biggest rise in expenses', text: describeSwing(rise) })
  if (fall) result.push({ title: 'Biggest fall in expenses', text: describeSwing(fall) })
  if (bestYear) {
    result.push({
      title: 'Best year for money left over',
      text: `${bestYear.year}, with ${formatPercent(bestYear.savingsRate!)} of income left (${formatCurrency(bestYear.difference)}).`,
    })
  }
  if (constantItems.length > 0) {
    const names = constantItems.slice(0, CONSTANT_LIMIT).map(({ name }) => name).join(', ')
    const more = constantItems.length > CONSTANT_LIMIT ? ` and ${constantItems.length - CONSTANT_LIMIT} more` : ''
    result.push({ title: 'In every budget', text: `${names}${more}.` })
  }

  return result
})

const changeGroups = computed(() => {
  if (!props.report) return []
  const { rises, falls } = props.report.comparison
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

const monthSummary = computed(() => {
  const extremes = props.report?.monthExtremes
  if (!extremes) return 'Every month costs the same on average.'
  return `${props.months[extremes.highest]} is the most expensive month and ${props.months[extremes.lowest]} the cheapest.`
})

const summaryRows = computed(() => {
  const toRow = (name: string, format: (year: YearReport) => string) => ({ name, values: props.report?.years.map(format) ?? [] })

  return [
    toRow('Total expenses', ({ expenses }) => formatCurrency(expenses)),
    toRow('Total income', ({ income }) => formatCurrency(income)),
    toRow('Left over', ({ difference }) => formatCurrency(difference)),
    toRow('Left over, % of income', ({ savingsRate }) => (savingsRate === null ? '–' : formatPercent(savingsRate))),
  ]
})
</script>

<template>
  <div class="reports">
    <div class="reports-header">
      <Button label="Back to budget" icon="pi pi-arrow-left" severity="secondary" @click="emit('close')" />
      <h2>Reports</h2>
      <span v-if="report?.hasHistory" class="report-note">{{ report.years.length }} budget years, {{ report.first.year }}–{{ report.latest.year }}</span>
    </div>

    <p v-if="!report" class="report-card">
      There are no amounts to report on yet. Add entries to a budget, or import your budgets, and the reports appear here.
    </p>

    <template v-else>
      <div class="report-filters">
        <label v-if="report.hasHistory">
          Adjust for inflation
          <input v-model="inflationInput" type="number" min="0" max="50" step="0.1" data-test="inflation" />
          % a year
        </label>
      </div>
      <p v-if="report.hasHistory && report.inflation > 0" class="report-note">
        All amounts are in {{ report.latest.year }} money, assuming prices rose {{ formatPercent(report.inflation / 100, 2) }} every year.
      </p>

      <details v-if="report.budgetChoices.length > 0" class="report-card report-settings">
        <summary>Choose budgets ({{ report.budgetChoices.length }} {{ report.budgetChoices.length === 1 ? 'year has' : 'years have' }} more than one)</summary>
        <p class="report-note">Reports use one budget per year. Pick the version that came closest to what you did.</p>
        <div class="report-settings-grid">
          <label v-for="choice in report.budgetChoices" :key="choice.year">
            <span>{{ choice.year }}</span>
            <select
              :value="choice.selectedId"
              :data-test="`budget-${choice.year}`"
              @change="emit('select-budget', choice.year, selectedValue($event))"
            >
              <option v-for="budget in choice.budgets" :key="budget.id" :value="budget.id">
                {{ budget.name }} ({{ formatCurrency(budget.expenses) }})
              </option>
            </select>
          </label>
        </div>
      </details>

      <details v-if="report.joinableCategories.length > 1" class="report-card report-settings">
        <summary>Join renamed categories</summary>
        <p class="report-note">If a category got a new name along the way, count the old and the new one as the same. Your budgets do not change.</p>
        <div class="report-settings-grid">
          <label v-for="category in report.joinableCategories" :key="category.key">
            <span>{{ category.name }} <span class="report-note">{{ formatPeriod(category) }}</span></span>
            <select
              :value="category.targetKey ?? ''"
              :disabled="category.isTarget"
              :title="category.isTarget ? 'Other categories count as this one' : undefined"
              :data-test="`join-${category.key}`"
              @change="emit('join-category', category.key, selectedValue($event) || null)"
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

      <p v-if="!report.hasHistory" class="report-card">Add a budget for another year to see how your expenses develop.</p>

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
            <select
              :value="view.categoryMode"
              aria-label="Show categories as"
              @change="emit('change-view', { categoryMode: selectedValue($event) as ReportView['categoryMode'] })"
            >
              <option value="amount">Amounts</option>
              <option value="share">Share of expenses</option>
            </select>
          </div>
          <ReportChart
            kind="columns"
            :labels="yearLabels"
            :series="categorySeries"
            :show-total="view.categoryMode === 'amount'"
            :format-value="view.categoryMode === 'share' ? formatPercent : formatCurrency"
            :format-axis="view.categoryMode === 'share' ? formatShareAxis : undefined"
            :axis-max="view.categoryMode === 'share' ? 1 : undefined"
            description="Expenses per category and year"
          />
        </section>

        <section class="report-card" data-test="changes">
          <div class="report-card-header">
            <h3>What changed from {{ report.comparison.from.year }} to {{ report.comparison.to.year }}</h3>
            <div class="report-filters">
              <select
                :value="report.comparison.from.year"
                aria-label="From year"
                data-test="from-year"
                @change="emit('change-view', { fromYear: Number(selectedValue($event)) })"
              >
                <option v-for="{ year } in report.years" :key="year" :value="year">{{ year }}</option>
              </select>
              <select
                :value="report.comparison.to.year"
                aria-label="To year"
                data-test="to-year"
                @change="emit('change-view', { toYear: Number(selectedValue($event)) })"
              >
                <option v-for="{ year } in report.years" :key="year" :value="year">{{ year }}</option>
              </select>
              <select
                :value="view.changeLevel"
                aria-label="Compare by"
                @change="emit('change-view', { changeLevel: selectedValue($event) as ReportView['changeLevel'] })"
              >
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
                    <th scope="col">{{ report.comparison.from.year }}</th>
                    <th scope="col">{{ report.comparison.to.year }}</th>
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
          <section v-if="report.followed" class="report-card" data-test="followed">
            <div class="report-card-header">
              <h3>{{ report.followed.name }} over time</h3>
              <select
                :value="report.followed.id"
                aria-label="Expense to follow"
                @change="emit('change-view', { followedId: selectedValue($event) })"
              >
                <optgroup label="Categories">
                  <option v-for="entry in report.categories" :key="entry.key" :value="`category:${entry.key}`">{{ entry.name }}</option>
                </optgroup>
                <optgroup label="Entries">
                  <option v-for="entry in report.items" :key="entry.key" :value="`item:${entry.key}`">{{ entry.name }}</option>
                </optgroup>
              </select>
            </div>
            <p class="report-note">
              <template v-if="report.followed.start.year === report.followed.end.year">
                Only in the {{ report.followed.start.year }} budget: {{ formatCurrency(report.followed.start.total) }}.
              </template>
              <template v-else>
                {{ formatCurrency(report.followed.start.total) }} in {{ report.followed.start.year }}, {{ formatCurrency(report.followed.end.total) }} in
                {{ report.followed.end.year }}<template v-if="report.followed.total !== null">: {{ formatSignedPercent(report.followed.total) }}</template
                ><template v-if="report.followed.yearly !== null">, or {{ formatSignedPercent(report.followed.yearly) }} a year</template>.
              </template>
            </p>
            <ReportChart kind="line" :labels="yearLabels" :series="followedSeries" :description="`${report.followed.name} per year`" />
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
                <th v-for="{ year } in report.years" :key="year" scope="col">{{ year }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="category in report.categories" :key="category.key">
                <th scope="row">{{ category.name }}</th>
                <td v-for="year in report.years" :key="year.year">
                  {{ year.categories.has(category.key) ? formatCurrency(year.categories.get(category.key)!.total) : '–' }}
                </td>
              </tr>
            </tbody>
            <tfoot>
              <tr v-for="row in summaryRows" :key="row.name">
                <th scope="row">{{ row.name }}</th>
                <td v-for="(value, index) in row.values" :key="report.years[index].year">{{ value }}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>
    </template>
  </div>
</template>
