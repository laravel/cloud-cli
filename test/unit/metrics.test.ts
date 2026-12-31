import { describe, expect, it } from 'vite-plus/test'
import { chartOf, formatMetric, readSeries } from '../../src/core/metrics.js'
import { sparkline } from '@laravel/baton/utils'

describe('sparkline', () => {
  it('scales each value against the ceiling', () => {
    expect(sparkline([0, 0.5, 1], 3, 1)).toBe('▁▅█')
  })

  it('keeps the spike when folding many points into one column', () => {
    // A mean would draw this bucket at an eighth; the highest value keeps it at the top.
    expect(sparkline([0, 0, 0, 1, 0, 0, 0, 0], 2, 1)).toBe('█▁')
  })

  it('draws a stretch with no values as a gap, not as zero', () => {
    expect(sparkline([1, null, null, 1], 4, 1)).toBe('█  █')
  })

  it('draws no wider than the values it has', () => {
    expect(sparkline([1, 1], 10, 1)).toBe('██')
  })
})

describe('formatMetric', () => {
  it('reads a ratio as a percentage', () => {
    expect(formatMetric(0.2346, 'ratio')).toBe('23.5%')
    expect(formatMetric(0.5, 'ratio')).toBe('50%')
    expect(formatMetric(0.0001, 'ratio')).toBe('<0.1%')
    expect(formatMetric(0, 'ratio')).toBe('0%')
  })

  it('abbreviates counts', () => {
    expect(formatMetric(59_912, 'count')).toBe('59.9K')
    expect(formatMetric(1_000_000, 'count')).toBe('1M')
    expect(formatMetric(6.25, 'count')).toBe('6.3')
  })

  it('reads memory in binary units and storage in decimal ones', () => {
    expect(formatMetric(512 * 1024 * 1024, 'memory')).toBe('512 MiB')
    expect(formatMetric(2 * 1024 * 1024 * 1024, 'memory')).toBe('2 GiB')
    expect(formatMetric(1_500_000_000, 'storage')).toBe('1.5 GB')
    expect(formatMetric(19 * 1024 * 1024 * 1024, 'binaryStorage')).toBe('19 GiB')
  })
})

describe('readSeries', () => {
  it('reads a metric Cloud could not read as absent', () => {
    expect(readSeries({ error: true })).toBeNull()
    expect(readSeries(undefined)).toBeNull()
  })

  it('keeps a missing point as null', () => {
    expect(
      readSeries({ labels: ['web'], average: [0.2], data: [{ x: 't1', y: [null] }] })?.data,
    ).toEqual([{ x: 't1', y: [null] }])
  })

  it('keeps an average with no sample behind it as null, not zero', () => {
    expect(
      readSeries({ labels: ['web', 'worker'], average: [0.2, null], data: [] })?.average,
    ).toEqual([0.2, null])
  })
})

describe('chartOf', () => {
  const series = {
    labels: ['1/2/3XX', '5XX'],
    average: [1000, 4],
    data: [
      { x: 't1', y: [900, 0] },
      { x: 't2', y: [100, 4] },
    ],
  }

  it('shares a ceiling when the rows are one measure', () => {
    const rows = chartOf(series, { title: '', unit: 'count', summary: 'total', scale: 'shared' })

    expect(rows.map((row) => row.ceiling)).toEqual([900, 900])
  })

  it('scales each row to itself when the rows are different things', () => {
    const rows = chartOf(series, { title: '', unit: 'count', summary: 'total', scale: 'row' })

    expect(rows.map((row) => row.ceiling)).toEqual([900, 4])
    expect(rows[1]?.figures).toEqual([
      ['total', '4'],
      ['peak', '4'],
    ])
  })

  it('draws a ratio against 100% whatever its peak', () => {
    const rows = chartOf(
      { labels: ['web'], average: [0.02], data: [{ x: 't1', y: [0.03] }] },
      { title: '', unit: 'ratio', summary: 'average', scale: 'row' },
    )

    expect(rows[0]?.ceiling).toBe(1)
  })

  it('gives a line with no average no summary, rather than reading it as zero', () => {
    const rows = chartOf(
      { labels: ['web'], average: [null], data: [{ x: 't1', y: [null] }] },
      { title: '', unit: 'ratio', summary: 'average', scale: 'row' },
    )

    expect(rows[0]?.figures).toEqual([])
  })
})
