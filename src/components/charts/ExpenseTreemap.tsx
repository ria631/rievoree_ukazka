import { ResponsiveTreeMap } from "@nivo/treemap"
import type { Slice } from "@/lib/data/aggregate"
import { RAMP } from "./palette"

const eur = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 })

/** Cost mix as a TREEMAP (not a pie). One hue, lighter = bigger, each tile
 *  labelled with its share — magnitude, not a rainbow of alarm colours. */
export function ExpenseTreemap({ data, height = 300 }: { data: Slice[]; height?: number }) {
  const sorted = [...data].sort((a, b) => b.value - a.value)
  const total = sorted.reduce((s, d) => s + d.value, 0) || 1
  const shade = new Map(sorted.map((d, i) => [d.name, RAMP[Math.min(i, RAMP.length - 1)]]))
  const root = { name: "Costs", children: sorted.map((d) => ({ name: d.name, value: d.value })) }
  return (
    <div style={{ height }}>
      <ResponsiveTreeMap
        data={root}
        identity="name"
        value="value"
        valueFormat={(v) => eur.format(Number(v))}
        leavesOnly
        innerPadding={3}
        outerPadding={0}
        enableParentLabel={false}
        colors={(node) => shade.get(String(node.id)) ?? RAMP[RAMP.length - 1]}
        nodeOpacity={1}
        borderWidth={0}
        labelSkipSize={28}
        label={(node) => {
          const pct = `${Math.round((node.value / total) * 100)}%`
          const room = Math.max(node.width, node.height) - 12 // orientLabel turns text along the long side
          if (Math.min(node.width, node.height) < 16) return ""
          return [`${node.id} · ${pct}`, String(node.id), pct].find((t) => t.length * 7.5 <= room) ?? ""
        }}
        orientLabel
        labelTextColor="#061716"
        animate={false}
        theme={{
          labels: { text: { fontFamily: "JetBrains Mono", fontSize: 12, fontWeight: 600 } },
          tooltip: {
            container: {
              background: "#04100F",
              color: "#E4F2EC",
              fontFamily: "JetBrains Mono",
              fontSize: 12,
              borderRadius: 10,
            },
          },
        }}
      />
    </div>
  )
}
