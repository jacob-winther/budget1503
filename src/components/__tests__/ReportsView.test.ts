import { beforeEach, describe, expect, it } from 'vitest'
import { defineComponent, h } from 'vue'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import ReportsView from '../ReportsView.vue'
import type { Budget, BudgetData } from '../../types/budget'
import { useBudgetStore } from '../../stores/budgetStore'
import { useReportStore } from '../../stores/reportStore'

const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

const budget = (name: string, rent: number, pay = 0): Budget => ({
  id: name,
  name,
  sections: (
    [
      ['expense', 'Home', 'Rent', rent],
      ['income', 'Salary', 'Pay', pay],
    ] as const
  ).map(([type, category, item, amount]) => ({
    id: type,
    name: type,
    type,
    collapsed: false,
    categories: [
      {
        id: category,
        name: category,
        collapsed: false,
        items: [{ id: item, categoryId: category, name: item, baseAmount: amount, months: months.map(() => amount), frequency: 'monthly' }],
      },
    ],
  })),
})

// Connected to the store the way App.vue does it, so choices on the page lead to new numbers.
const mountWith = (data: BudgetData) => {
  useBudgetStore().data = data
  const store = useReportStore()

  return mount(
    defineComponent(() => () =>
      h(ReportsView, {
        report: store.report,
        view: store.view,
        months,
        onSelectBudget: store.selectBudget,
        onJoinCategory: store.joinCategory,
        onChangeView: store.changeView,
      }),
    ),
  )
}

beforeEach(() => {
  localStorage.clear()
  setActivePinia(createPinia())
})

describe('ReportsView', () => {
  it('explains when there is nothing to report', () => {
    expect(mountWith({ 2020: { budgets: [budget('Default', 0)] } }).text()).toContain('no amounts to report on yet')
  })

  it('shows one year without charts', () => {
    const wrapper = mountWith({ 2020: { budgets: [budget('Default', 100, 200)] } })

    expect(wrapper.text()).toContain('Add a budget for another year')
    expect(wrapper.findAll('svg')).toHaveLength(0)
  })

  it('summarises the development and compares the chosen years', async () => {
    const wrapper = mountWith({
      2010: { budgets: [budget('Default', 100, 200)] },
      2015: { budgets: [budget('Default', 150, 200)] },
      2020: { budgets: [budget('Default', 200, 400)] },
    })

    expect(wrapper.text()).toContain('Expenses since 2010+100%')
    expect(wrapper.html()).not.toMatch(/NaN|Infinity/)

    await wrapper.find('[data-test="from-year"]').setValue(2015)
    expect(wrapper.find('[data-test="changes"]').text()).toContain('What changed from 2015 to 2020')
    expect(wrapper.find('[data-test="changes"]').text()).toContain('+600')
  })

  it('applies inflation and the chosen budget', async () => {
    const wrapper = mountWith({
      2019: { budgets: [budget('House', 100)] },
      2020: { budgets: [budget('House', 110), budget('Cabin', 50)] },
    })

    await wrapper.find('[data-test="inflation"]').setValue('10')
    expect(wrapper.text()).toContain('Expenses since 20190%')

    await wrapper.find('[data-test="budget-2020"]').setValue('Cabin')
    expect(wrapper.text()).toContain('Expenses in 2020600')
  })

  it('reads chart values with the keyboard', async () => {
    const wrapper = mountWith({
      2018: { budgets: [budget('Default', 100, 200)] },
      2020: { budgets: [budget('Default', 200, 400)] },
    })
    const chart = wrapper.find('svg')

    await chart.trigger('focus')
    expect(wrapper.find('.chart-tooltip').text()).toContain('4,800')
    await chart.trigger('keydown', { key: 'ArrowLeft' })
    expect(wrapper.find('.chart-tooltip').text()).toContain('No budget')
  })
})
