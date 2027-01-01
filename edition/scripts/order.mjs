// What the steps that work on the stories one by one have in common: their order, and the names that say little.
/**
 * By the front page order if it was made for this very feed. The steps run side by side, so it may not be there
 * yet: then the stories that are new go first, and the widely reported before the rest.
 * @param {{ generated?: string, categories: Record<string, any[]> }} feed
 * @param {{ edition?: string, rank?: string[] }} edit
 */
export const ordered = (feed, edit) => {
  const stories = Object.values(feed.categories ?? {}).flat()
  const rank = edit.edition === feed.generated ? (edit.rank ?? []) : []
  const place = new Map(rank.map((slug, i) => [slug, i]))
  const newest = Math.max(0, ...stories.map((s) => s.addedAt ?? 0))
  const fresh = (s) => (s.addedAt ?? 0) > newest - 36e5
  return stories.toSorted(
    (a, b) =>
      (place.get(a.slug) ?? 999) - (place.get(b.slug) ?? 999) ||
      fresh(b) - fresh(a) ||
      (b.eventCoverage ?? 0) - (a.eventCoverage ?? 0),
  )
}

const regions = new Intl.DisplayNames(['en'], { type: 'region' })
/** The names of countries. As the name of what a picture shows, one brings anything at all. */
export const COUNTRIES = new Set(
  'AF AL DZ AO AR AM AU AT AZ BD BY BE BJ BO BA BR BG BF BI KH CM CA CF TD CL CN CO CD CG CR HR CU CY CZ DK DJ DO EC EG SV ER EE ET FI FR GA GM GE DE GH GR GT GN HT HN HU IS IN ID IR IQ IE IL IT CI JP JO KZ KE KW KG LA LV LB LR LY LT MG MW MY ML MR MX MD MN ME MA MZ MM NA NP NL NZ NI NE NG KP NO OM PK PS PA PY PE PH PL PT QA RO RU RW SA SN RS SL SG SK SI SO ZA KR SS ES LK SD SE CH SY TW TJ TZ TH TG TN TR TM UG UA AE GB US UY UZ VE VN YE ZM ZW'
    .split(' ')
    .map((code) => regions.of(code))
    .concat('Turkey', 'Palestine', 'Democratic Republic of the Congo', 'Myanmar', 'Ivory Coast'),
)
