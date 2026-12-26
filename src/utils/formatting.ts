// Tiny negative amounts round to "-0", which reads as a mistake.
const withoutNegativeZero = (text: string): string => (/[1-9]/.test(text) ? text : text.replace('-', ''))

export const formatCurrency = (value: number): string =>
  withoutNegativeZero(Number(value).toLocaleString('en-US', { maximumFractionDigits: 0 }))

export const formatCompact = (value: number): string =>
  Math.abs(value) < 10000
    ? Number(value).toLocaleString('en-US', { maximumFractionDigits: 1 })
    : Number(value).toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 1 })

const withSign = (value: number, text: string): string => (value > 0 && /[1-9]/.test(text) ? `+${text}` : text)

export const formatSignedCurrency = (value: number): string => withSign(value, formatCurrency(value))

export const formatPercent = (fraction: number, maximumFractionDigits = 1): string =>
  withoutNegativeZero(`${(fraction * 100).toLocaleString('en-US', { maximumFractionDigits })}%`)

export const formatSignedPercent = (fraction: number): string => withSign(fraction, formatPercent(fraction))
