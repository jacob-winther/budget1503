<script setup lang="ts">
import { computed, ref } from 'vue'
import BudgetToolbar from './components/BudgetToolbar.vue'
import BudgetTable from './components/BudgetTable.vue'
import ItemFormDialog from './components/ItemFormDialog.vue'
import CategoryFormDialog from './components/CategoryFormDialog.vue'
import CopyYearDialog from './components/CopyYearDialog.vue'
import ReportsView from './components/ReportsView.vue'
import { useBudgetStore } from './stores/budgetStore'
import { useReportStore } from './stores/reportStore'
import type { BudgetItem, FlatCategoryOption, SaveCategoryPayload, SaveItemPayload, SectionType } from './types/budget'
import { isTestSite } from './utils/environment'
import { createBudgetExportJson, parseBudgetImportJson } from './utils/budgetFile'

const store = useBudgetStore()
const reportStore = useReportStore()

const onTestSite = isTestSite()
const appVersion = __APP_VERSION__
const releaseTime = new Date(__APP_BUILD_TIME__).toLocaleString()

const showReports = ref(false)

const openReports = () => {
  reportStore.resetView()
  showReports.value = true
}

const showItemDialog = ref(false)
const itemDialogMode = ref<'create' | 'edit'>('create')
const editingItem = ref<BudgetItem | null>(null)
const creatingItemCategoryId = ref<string | null>(null)

const showCategoryDialog = ref(false)
const categoryDialogMode = ref<'create' | 'edit'>('create')
const editingCategory = ref<{ id: string; name: string; sectionType?: SectionType } | null>(null)
const editingCategoryId = ref<string | null>(null)
const editingItemId = ref<string | null>(null)

const showCopyYearDialog = ref(false)
const importFileInput = ref<HTMLInputElement | null>(null)

const flatCategories = computed<FlatCategoryOption[]>(() => {
  return store.sections.flatMap((section) =>
    section.categories.map((category) => ({
      id: category.id,
      name: `${section.name} / ${category.name}`,
      sectionType: section.type,
    })),
  )
})

const availableCopyBudgets = computed(() => {
  return Object.entries(store.data)
    .flatMap(([year, yearData]) =>
      yearData.budgets.map((b) => ({
        year: Number(year),
        budgetId: b.id,
        budgetName: b.name,
      }))
    )
    .sort((a, b) => b.year - a.year)
})


const openNewItemDialog = (categoryId: string | null = null) => {
  itemDialogMode.value = 'create'
  editingItem.value = null
  creatingItemCategoryId.value = categoryId
  editingCategoryId.value = null
  editingItemId.value = null
  showItemDialog.value = true
}

const openNewCategoryDialog = (sectionType: SaveCategoryPayload['sectionType'] = 'expense') => {
  categoryDialogMode.value = 'create'
  editingCategory.value = {
    id: '',
    name: '',
    sectionType,
  }
  showCategoryDialog.value = true
}

const onSaveItem = (payload: SaveItemPayload) => {
  if (itemDialogMode.value === 'edit') {
    store.editItem(payload)
  } else {
    store.addItem(payload)
  }

  creatingItemCategoryId.value = null
  showItemDialog.value = false
}

const startInlineCategoryEdit = (categoryId: string) => {
  editingCategoryId.value = categoryId
  editingItemId.value = null
}

const cancelInlineCategoryEdit = () => {
  editingCategoryId.value = null
}

const saveInlineCategoryEdit = ({ categoryId, name }: { categoryId: string; name: string }) => {
  const trimmedName = String(name ?? '').trim()

  if (!trimmedName) {
    return
  }

  const updated = store.editCategory({
    categoryId,
    name: trimmedName,
  })

  if (updated) {
    editingCategoryId.value = null
  }
}

const deleteInlineCategory = (categoryId: string) => {
  const confirmation = window.confirm('Delete selected entry?')

  if (!confirmation) {
    return
  }

  store.deleteCategory(categoryId)

  if (editingCategoryId.value === categoryId) {
    editingCategoryId.value = null
  }
}

const openItemModal = (itemId: string) => {
  const item = store.sections
    .flatMap(s => s.categories)
    .flatMap(c => c.items)
    .find(i => i.id === itemId)

  if (!item) return

  editingItem.value = item
  itemDialogMode.value = 'edit'
  creatingItemCategoryId.value = null
  editingCategoryId.value = null
  editingItemId.value = null
  showItemDialog.value = true
}

const startInlineItemEdit = (itemId: string) => {
  const item = store.sections
    .flatMap(s => s.categories)
    .flatMap(c => c.items)
    .find(i => i.id === itemId)

  if (item && item.frequency !== 'monthly') {
    editingItem.value = item
    itemDialogMode.value = 'edit'
    creatingItemCategoryId.value = null
    editingCategoryId.value = null
    showItemDialog.value = true
    return
  }

  editingItemId.value = itemId
  editingCategoryId.value = null
}

const cancelInlineItemEdit = () => {
  editingItemId.value = null
}

const saveInlineItemEdit = (payload: SaveItemPayload) => {
  const updated = store.editItem(payload)

  if (updated) {
    editingItemId.value = null
  }
}

const deleteInlineItem = (itemId: string) => {
  const confirmation = window.confirm('Delete selected entry?')

  if (!confirmation) {
    return
  }

  store.deleteItem(itemId)

  if (editingItemId.value === itemId) {
    editingItemId.value = null
  }
}

const onMoveItem = ({ itemId, newCategoryId }: { itemId: string; newCategoryId: string }) => {
  store.updateItemCategoryId(itemId, newCategoryId)
}

const onSaveCategory = (payload: SaveCategoryPayload) => {
  if (categoryDialogMode.value === 'edit') {
    store.editCategory(payload)
  } else {
    store.addCategory({
      sectionType: payload.sectionType ?? 'expense',
      name: payload.name,
    })
  }

  showCategoryDialog.value = false
}

const onCopyBudget = () => {
  showCopyYearDialog.value = true
}

const onConfirmCopyBudget = ({ fromYear, fromBudgetId, newName }: { fromYear: number; fromBudgetId: string; newName: string }) => {
  store.copyBudget(fromYear, fromBudgetId, store.currentYear, newName)
  showCopyYearDialog.value = false
}

const onCreateBudget = () => {
  const name = window.prompt('Budget name:', 'New Budget')
  if (!name?.trim()) return
  const budget = store.addBudgetForYear(store.currentYear, name.trim())
  store.setCurrentBudget(budget.id)
}

const onRenameBudget = (budgetId: string) => {
  const budget = store.currentYearData.budgets.find((b) => b.id === budgetId)
  if (!budget) return
  const name = window.prompt('Rename budget:', budget.name)
  if (!name?.trim()) return
  store.renameBudget(store.currentYear, budgetId, name.trim())
}

const onDeleteBudget = (budgetId: string) => {
  const budget = store.currentYearData.budgets.find((b) => b.id === budgetId)
  if (!budget) return
  const confirmed = window.confirm(`Delete "${budget.name}"?`)
  if (!confirmed) return
  store.deleteBudget(store.currentYear, budgetId)
}

const onExportBudget = () => {
  const exportJson = createBudgetExportJson({
    currentYear: store.currentYear,
    data: store.data,
  })

  const blob = new Blob([exportJson], { type: 'application/json' })
  const downloadUrl = URL.createObjectURL(blob)
  const dateStamp = new Date().toISOString().slice(0, 10)
  const anchor = document.createElement('a')
  anchor.href = downloadUrl
  anchor.download = `budget-${store.currentYear}-${dateStamp}.json`
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(downloadUrl)
}

const onImportBudgetClick = () => {
  importFileInput.value?.click()
}

const onImportBudgetSelected = async (event: Event) => {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]

  if (!file) {
    return
  }

  const text = await file.text()
  const parsed = parseBudgetImportJson(text)

  if (!parsed.ok) {
    window.alert(parsed.error)
    input.value = ''
    return
  }

  const shouldOverwrite = window.confirm('Importing will replace the current budget data. Continue?')

  if (!shouldOverwrite) {
    input.value = ''
    return
  }

  store.data = parsed.payload.data
  store.setYear(parsed.payload.currentYear)
  store.saveToStorage()
  input.value = ''
}
</script>

<template>
  <main class="page">
    <h1 class="content-width">Budget Planner <span v-if="onTestSite" class="test-badge">Test</span></h1>

    <ReportsView
      v-if="showReports"
      class="content-width"
      :report="reportStore.report"
      :view="reportStore.view"
      :months="store.MONTHS"
      @select-budget="reportStore.selectBudget"
      @join-category="reportStore.joinCategory"
      @change-view="reportStore.changeView"
      @close="showReports = false"
    />

    <template v-else>
      <BudgetToolbar class="content-width"
        :year="store.currentYear"
        :budgets="store.currentYearData.budgets.map(b => ({ id: b.id, name: b.name }))"
        :current-budget-id="store.currentBudgetId"
        @prev-year="store.goToPreviousYear"
        @next-year="store.goToNextYear"
        @create-budget="onCreateBudget"
        @select-budget="store.setCurrentBudget"
        @rename-budget="onRenameBudget"
        @delete-budget="onDeleteBudget"
        @copy-budget="onCopyBudget"
        @import-budget="onImportBudgetClick"
        @export-budget="onExportBudget"
        @open-reports="openReports"
      />

      <input
        ref="importFileInput"
        type="file"
        accept="application/json,.json"
        style="display: none"
        @change="onImportBudgetSelected"
      />

      <p class="edit-hint content-width">Hover over an amount to edit</p>

      <div class="content-width" style="overflow: hidden;">
        <Transition :name="store.yearSlideDirection">
          <BudgetTable
            :key="store.currentYear"
            :months="store.MONTHS"
            :sections="store.sections"
            :expense-totals="store.expenseTotals"
            :income-totals="store.incomeTotals"
            :difference-monthly="store.monthlyDifference"
            :difference-yearly="store.differenceYearly"
            :editing-category-id="editingCategoryId"
            :editing-item-id="editingItemId"
            :get-section-totals="store.getSectionTotals"
            :get-category-totals="store.getCategoryTotals"
            :get-item-year-total="store.getItemYearTotal"
            :get-item-monthly-average="store.getItemMonthlyAverage"
            @toggle-section="store.toggleSectionCollapse"
            @add-category="openNewCategoryDialog"
            @toggle-category="store.toggleCategoryCollapse"
            @add-item="openNewItemDialog"
            @start-category-edit="startInlineCategoryEdit"
            @save-category-edit="saveInlineCategoryEdit"
            @cancel-category-edit="cancelInlineCategoryEdit"
            @delete-category="deleteInlineCategory"
            @start-item-edit="startInlineItemEdit"
            @open-item-modal="openItemModal"
            @save-item-edit="saveInlineItemEdit"
            @cancel-item-edit="cancelInlineItemEdit"
            @delete-item="deleteInlineItem"
            @move-item="onMoveItem"
          />
        </Transition>
      </div>
    </template>

    <ItemFormDialog
      :visible="showItemDialog"
      :mode="itemDialogMode"
      :item="editingItem"
      :categories="flatCategories"
      :initial-category-id="creatingItemCategoryId"
      @save="onSaveItem"
      @close="showItemDialog = false; creatingItemCategoryId = null"
    />

    <CategoryFormDialog
      :visible="showCategoryDialog"
      :mode="categoryDialogMode"
      :category="editingCategory"
      @save="onSaveCategory"
      @close="showCategoryDialog = false"
    />

    <CopyYearDialog
      :visible="showCopyYearDialog"
      :current-year="store.currentYear"
      :options="availableCopyBudgets"
      @confirm="onConfirmCopyBudget"
      @close="showCopyYearDialog = false"
    />

    <footer class="release-info content-width">
      <span>v{{ appVersion }}</span>
      <span>Released {{ releaseTime }}</span>
    </footer>
  </main>
</template>
