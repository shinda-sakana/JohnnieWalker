export function summarizeLatency(samples: number[]) {
  const sorted = samples.filter(Number.isFinite).map(value => Math.max(0, value)).sort((a, b) => a - b)
  const percentile = (ratio: number) =>
    sorted.length ? sorted[Math.max(0, Math.ceil(sorted.length * ratio) - 1)] : 0
  return {
    count: sorted.length,
    p50: percentile(0.5),
    p95: percentile(0.95),
    misses: sorted.filter(value => value > 2_000).length,
  }
}
