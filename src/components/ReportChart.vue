<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { formatCompact, formatCurrency } from '../utils/formatting'

export interface ChartSeries {
  name: string
  color: string
  /** One value per label; null where there is no data. */
  values: (number | null)[]
}

const props = withDefaults(
  defineProps<{
    kind: 'line' | 'columns'
    labels: string[]
    series: ChartSeries[]
    description: string
    /** Fill for values below zero, for charts where the sign is the point. */
    negativeColor?: string
    /** Adds the sum of all series to the tooltip. */
    showTotal?: boolean
    formatValue?: (value: number) => string
    formatAxis?: (value: number) => string
    /** Highest value the axis has to reach, whatever the data. */
    axisMax?: number
  }>(),
  {
    negativeColor: undefined,
    showTotal: false,
    formatValue: formatCurrency,
    formatAxis: formatCompact,
    axisMax: undefined,
  },
)

const HEIGHT = 240
const MARGIN = { top: 14, right: 60, bottom: 24, left: 48 }
const MAX_BAR_WIDTH = 24
const GAP = 2
const LABEL_WIDTH = 38

const wrapper = ref<HTMLElement | null>(null)
const width = ref(720)
const activeIndex = ref<number | null>(null)
let observer: ResizeObserver | null = null

onMounted(() => {
  if (typeof ResizeObserver === 'undefined' || !wrapper.value) return

  observer = new ResizeObserver(([entry]) => {
    if (entry.contentRect.width > 0) width.value = entry.contentRect.width
  })
  observer.observe(wrapper.value)
})

onUnmounted(() => observer?.disconnect())

const marginRight = computed(() => (props.kind === 'line' ? MARGIN.right : 8))
const plotWidth = computed(() => Math.max(width.value - MARGIN.left - marginRight.value, 10))
const plotHeight = HEIGHT - MARGIN.top - MARGIN.bottom
const step = computed(() => plotWidth.value / Math.max(props.labels.length, 1))
const xAt = (index: number): number => MARGIN.left + step.value * (index + 0.5)

const extent = computed(() => {
  let min = 0
  let max = props.axisMax ?? 0

  props.labels.forEach((_, index) => {
    const values = props.series.map((series) => series.values[index] ?? 0)

    if (props.kind === 'columns') {
      max = Math.max(max, values.reduce((total, value) => total + Math.max(value, 0), 0))
      min = Math.min(min, values.reduce((total, value) => total + Math.min(value, 0), 0))
    } else {
      max = Math.max(max, ...values)
      min = Math.min(min, ...values)
    }
  })

  return { min, max: max === min ? min + 1 : max }
})

const ticks = computed(() => {
  const { min, max } = extent.value
  const roughStep = (max - min) / 4
  const magnitude = 10 ** Math.floor(Math.log10(roughStep))
  const tickStep = [1, 2, 2.5, 5, 10].map((factor) => factor * magnitude).find((candidate) => candidate >= roughStep * 0.999)!
  const first = Math.floor(min / tickStep + 1e-9)
  const last = Math.ceil(max / tickStep - 1e-9)

  return Array.from({ length: last - first + 1 }, (_, index) => (first + index) * tickStep)
})

const yAt = (value: number): number => {
  const low = ticks.value[0]
  const high = ticks.value[ticks.value.length - 1]
  return MARGIN.top + plotHeight * (1 - (value - low) / (high - low))
}

const labelEvery = computed(() => Math.ceil(LABEL_WIDTH / step.value))
// Count back from the end so the latest year is always labelled.
const showsLabel = (index: number): boolean => (props.labels.length - 1 - index) % labelEvery.value === 0

const lines = computed(() =>
  props.kind !== 'line'
    ? []
    : props.series.map((series) => {
        const points = series.values.map((value, index) => (value === null ? null : { x: xAt(index), y: yAt(value), index }))
        let path = ''

        points.forEach((point, index) => {
          if (point) path += `${index > 0 && points[index - 1] ? 'L' : 'M'}${point.x},${point.y}`
        })

        const present = points.filter((point) => point !== null)
        // A point without neighbours has no line, so it needs a dot to be seen at all.
        const lone = present.filter((point) => !points[point.index - 1] && !points[point.index + 1])
        const end = present[present.length - 1] ?? null
        const endLabel = end ? props.formatValue(series.values[end.index]!) : ''

        return { ...series, path, lone, end, endLabel }
      }),
)

const showsEndLabels = computed(() => {
  const positions = lines.value.flatMap((line) => (line.end ? [line.end.y] : [])).sort((a, b) => a - b)
  return positions.every((y, index) => index === 0 || y - positions[index - 1] >= 14)
})

const barPath = (x: number, barWidth: number, from: number, to: number, rounded: boolean): string => {
  const size = Math.abs(to - from)
  const radius = rounded ? Math.min(4, size, barWidth / 2) : 0
  const inward = to < from ? radius : -radius

  return `M${x},${from}V${to + inward}Q${x},${to} ${x + radius},${to}H${x + barWidth - radius}Q${x + barWidth},${to} ${x + barWidth},${to + inward}V${from}Z`
}

const bars = computed(() => {
  if (props.kind !== 'columns') return []

  const barWidth = Math.max(Math.min(MAX_BAR_WIDTH, step.value - GAP), 1)

  return props.labels.flatMap((_, index) => {
    const segments = props.series.flatMap((series) => {
      const value = series.values[index]
      return value ? [{ series, value }] : []
    })
    let above = 0
    let below = 0

    return segments.map(({ series, value }, position) => {
      const start = value > 0 ? above : below
      const end = start + value
      if (value > 0) above = end
      else below = end

      const isOutermost = !segments.slice(position + 1).some((segment) => segment.value > 0 === value > 0)
      const from = yAt(start)
      const to = yAt(end)
      // Leave a gap between stacked segments, but never let it swallow a thin one.
      const gap = start !== 0 && Math.abs(to - from) > GAP * 1.5 ? GAP : 0

      return {
        key: `${index}-${series.name}`,
        index,
        color: value < 0 && props.negativeColor ? props.negativeColor : series.color,
        path: barPath(xAt(index) - barWidth / 2, barWidth, from + (to < from ? -gap : gap), to, isOutermost),
      }
    })
  })
})

const tooltip = computed(() => {
  const index = activeIndex.value
  if (index === null || index >= props.labels.length) return null

  const rows = props.series
    .filter((series) => series.values[index] !== null)
    .map((series) => {
      const value = series.values[index]!
      return {
        name: series.name,
        color: value < 0 && props.negativeColor ? props.negativeColor : series.color,
        value,
      }
    })

  // Stacks are read top down, so list them in that order.
  if (props.kind === 'columns') rows.reverse()

  return {
    label: props.labels[index],
    rows,
    total: rows.reduce((total, row) => total + row.value, 0),
    left: `${(xAt(index) / width.value) * 100}%`,
    flipped: xAt(index) > width.value / 2,
  }
})

const onPointerMove = (event: PointerEvent) => {
  const bounds = (event.currentTarget as SVGElement).getBoundingClientRect()
  const x = ((event.clientX - bounds.left) / bounds.width) * width.value - MARGIN.left
  activeIndex.value = Math.min(Math.max(Math.floor(x / step.value), 0), props.labels.length - 1)
}

const moveActive = (offset: number) => {
  const last = props.labels.length - 1
  activeIndex.value = Math.min(Math.max((activeIndex.value ?? last) + offset, 0), last)
}
</script>

<template>
  <div class="report-chart">
    <ul v-if="series.length > 1" class="chart-legend">
      <li v-for="entry in series" :key="entry.name">
        <span class="chart-key" :class="`chart-key--${kind}`" :style="{ background: entry.color }" />
        {{ entry.name }}
      </li>
    </ul>

    <div ref="wrapper" class="chart-canvas">
      <svg
        :viewBox="`0 0 ${width} ${HEIGHT}`"
        role="img"
        :aria-label="`${description}. Use the arrow keys to read each value.`"
        tabindex="0"
        @pointermove="onPointerMove"
        @pointerdown="onPointerMove"
        @pointerleave="activeIndex = null"
        @focus="moveActive(0)"
        @blur="activeIndex = null"
        @keydown.left.prevent="moveActive(-1)"
        @keydown.right.prevent="moveActive(1)"
        @keydown.esc="activeIndex = null"
      >
        <g v-for="tick in ticks" :key="tick">
          <line
            :class="Math.abs(tick) < 1e-9 ? 'chart-baseline' : 'chart-grid'"
            :x1="MARGIN.left"
            :x2="width - marginRight"
            :y1="yAt(tick)"
            :y2="yAt(tick)"
          />
          <text class="chart-tick" :x="MARGIN.left - 6" :y="yAt(tick) + 4" text-anchor="end">{{ formatAxis(tick) }}</text>
        </g>

        <template v-for="(label, index) in labels" :key="label">
          <text v-if="showsLabel(index)" class="chart-tick" :x="xAt(index)" :y="HEIGHT - 6" text-anchor="middle">
            {{ label }}
          </text>
        </template>

        <path
          v-for="bar in bars"
          :key="bar.key"
          class="chart-bar"
          :class="{ 'is-dimmed': activeIndex !== null && activeIndex !== bar.index }"
          :d="bar.path"
          :fill="bar.color"
        />

        <line
          v-if="kind === 'line' && activeIndex !== null"
          class="chart-crosshair"
          :x1="xAt(activeIndex)"
          :x2="xAt(activeIndex)"
          :y1="MARGIN.top"
          :y2="HEIGHT - MARGIN.bottom"
        />

        <g v-for="line in lines" :key="line.name">
          <path class="chart-line" :d="line.path" :stroke="line.color" />
          <circle v-for="point in line.lone" :key="point.index" class="chart-dot" :cx="point.x" :cy="point.y" r="4" :fill="line.color" />
          <template v-if="line.end">
            <circle class="chart-dot" :cx="line.end.x" :cy="line.end.y" r="4" :fill="line.color" />
            <text v-if="showsEndLabels" class="chart-end-label" :x="line.end.x + 8" :y="line.end.y + 4">{{ line.endLabel }}</text>
          </template>
          <circle
            v-if="activeIndex !== null && line.values[activeIndex] !== null && line.values[activeIndex] !== undefined"
            class="chart-dot"
            :cx="xAt(activeIndex)"
            :cy="yAt(line.values[activeIndex]!)"
            r="4"
            :fill="line.color"
          />
        </g>
      </svg>

      <div
        v-if="tooltip"
        class="chart-tooltip"
        :class="{ 'is-flipped': tooltip.flipped }"
        :style="{ left: tooltip.left }"
        role="status"
      >
        <div class="chart-tooltip-label">{{ tooltip.label }}</div>
        <div v-if="tooltip.rows.length === 0">No budget</div>
        <div v-for="row in tooltip.rows" :key="row.name" class="chart-tooltip-row">
          <span class="chart-key chart-key--line" :style="{ background: row.color }" />
          <strong>{{ formatValue(row.value) }}</strong>
          <span>{{ row.name }}</span>
        </div>
        <div v-if="showTotal && tooltip.rows.length > 0" class="chart-tooltip-row chart-tooltip-total">
          <span class="chart-key" />
          <strong>{{ formatValue(tooltip.total) }}</strong>
          <span>Total</span>
        </div>
      </div>
    </div>
  </div>
</template>
