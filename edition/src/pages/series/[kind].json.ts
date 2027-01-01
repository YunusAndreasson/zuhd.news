import type { APIContext, InferGetStaticPropsType } from 'astro'
import { days, timeAxis } from '../../lib/charts'
import { side } from '../../lib/compare-data'
import { measures, seriesById, isSet, type Measure } from '../../lib/measures'

// Keep /series.json intact for existing readers. The explorer only needs the groups in view.
export const getStaticPaths = () =>
  Object.entries(Object.groupBy(measures, (m) => m.kind)).map(([kind, items]) => ({
    params: { kind },
    props: { items: items! },
  }))
export function explorer(items: Measure[]) {
  const series = seriesById(items)
  return Object.fromEntries(
    items.map((m) => {
      const axis = timeAxis(days(m))
      const placed = side(m)
      const periods = m.periods.map((p, i, list) =>
        list[i - 1] === p || list[i + 1] === p ? p + ' (' + (i - list.indexOf(p) + 1) + ')' : p,
      )
      return [
        m.id,
        {
          ...series[m.id],
          periods,
          axis,
          stepped: isSet(m),
          points: m.unit === '%' || m.kind === 'odds',
          // For the comparison: only what this entry lacks, or the whole where some days had to go.
          ...(placed &&
            (placed.days.length === m.values.length
              ? { label: m.label, days: placed.days, scale: placed.scale }
              : { side: placed })),
        },
      ]
    }),
  )
}
export const GET = ({ props }: APIContext<InferGetStaticPropsType<typeof getStaticPaths>>) =>
  Response.json(explorer(props.items))
