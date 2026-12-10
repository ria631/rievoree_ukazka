import { useId } from "react"
import { INCOME, SURFACE } from "./palette"

/**
 * A sparkline as plain SVG: a line, a soft fill under it and a dot on the last
 * value. KPI tiles and table rows draw one per row, so it carries no chart
 * library. The path stretches to the box (non-scaling stroke keeps the line
 * width); the dot is HTML so it stays round. A flat series is drawn dashed.
 */
export function MiniSpark({ data, color = INCOME }: { data: number[]; color?: string }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "")
  if (data.length < 2) return null
  const min = Math.min(...data),
    max = Math.max(...data)
  const flat = max - min <= Math.max(Math.abs(max), 1) * 0.004
  const pad = flat ? Math.max(Math.abs(max) * 0.5, 1) : (max - min) * 0.2
  const lo = min - pad,
    span = max + pad - lo
  // 100 × 36 box, 4px inset at the top, 2px at the bottom, 4px at the right for the dot.
  const x = (i: number) => (i / (data.length - 1)) * 96
  const y = (v: number) => 4 + (1 - (v - lo) / span) * 30
  const line = data.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(2)},${y(v).toFixed(2)}`).join("")
  const last = data[data.length - 1]
  return (
    <span className="relative block size-full">
      <svg
        viewBox="0 0 100 36"
        preserveAspectRatio="none"
        className="absolute inset-0 size-full overflow-visible"
        aria-hidden
      >
        <defs>
          <linearGradient id={`ms${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={flat ? 0 : 0.3} />
            <stop offset="100%" stopColor={color} stopOpacity={0} />
          </linearGradient>
        </defs>
        <path d={`${line}L96,36L0,36Z`} fill={`url(#ms${id})`} />
        <path
          d={line}
          fill="none"
          stroke={color}
          strokeWidth={1.6}
          strokeOpacity={flat ? 0.6 : 1}
          strokeDasharray={flat ? "3 3" : undefined}
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <span
        className="absolute size-[7px] -translate-x-1/2 -translate-y-1/2 rounded-full"
        style={{
          left: "96%",
          top: `${(y(last) / 36) * 100}%`,
          background: color,
          boxShadow: `0 0 0 1.5px ${SURFACE}`,
        }}
      />
    </span>
  )
}
