// What the archive is about: the people, places, companies and things its
// stories name, each with the stories that name it.
//
// The names come with the feed. NewsAPI tags an event with Wikipedia concepts,
// the scaffold keeps up to five on the article (`concepts:`), and until this
// file nothing a reader sees used them. They are raw: one man under two
// spellings (`Gadi Eisenkot`, `Gadi Eizenkot`), one thing under three
// (`Price of oil`, `Brent crude`, `Brent Crude`), and a long tail of words that
// are in the news every day and are the subject of nothing (`Governor`,
// `Tonne`, `Prime minister`). So: `SAME` folds the doubles, `NOT_A_SUBJECT`
// drops the furniture, and a floor (`MIN_STORIES`) keeps out what was named
// twice and never again.
//
// The articles that come by RSS carry no concepts, about one in seven. For
// those, and for a concept list cut at five, a subject's own name in the
// headline or the prose counts too (`nameMatcher`): in five sentences, what is
// named is what the story is about.
//
// A country is not a subject here: it has a page (`/country/XX`), and a second
// one under `/t/` would be a second answer to one question. `countryNames` maps
// the concept to it.

/**
 * How many stories earn a subject its page. At eight there is a shape to look
 * at and a list to read; below it the page is an article's own neighbours,
 * which the thread under the article already gives.
 */
export const MIN_STORIES = 8

/** Every spelling that is one subject, under the name it is printed by. */
const SAME = {
  'AI agents': ['AI agent', 'Intelligent agent', 'Agentic AI'],
  'AI safety': ['AI alignment'],
  Alibaba: ['Alibaba Group'],
  Amazon: ['Amazon (company)', 'Amazon.com'],
  'Amazon rainforest': ['Amazon basin'],
  Android: ['Android (operating system)'],
  Apple: ['Apple Inc.'],
  'Artificial intelligence': ['Generative artificial intelligence', 'Generative AI', 'AI'],
  Balochistan: ['Balochistan, Pakistan'],
  Batteries: ['Electric battery', 'Lithium-ion battery'],
  Bribery: ['Bribe'],
  Cybersecurity: ['Computer security', 'Cyber security'],
  Cyberattacks: ['Cyberattack', 'Security hacker', 'Hacker', 'Cybercrime'],
  'Data centres': ['Data center', 'Data centers'],
  'Death penalty': ['Capital punishment'],
  'Digital yuan': ['Digital renminbi'],
  Drones: ['Unmanned aerial vehicle', 'Drone warfare', 'Unmanned combat aerial vehicle', 'Loitering munition'],
  Ebola: ['Ebola virus disease', 'Western African Ebola virus epidemic'],
  'Electric vehicles': ['Electric vehicle', 'Electric car', 'Battery electric vehicle'],
  'European Union': ['EU'],
  Floods: ['Flood', 'Flash flood'],
  'Gadi Eisenkot': ['Gadi Eizenkot'],
  Gaza: ['Gaza Strip', 'Gaza City'],
  Heatwaves: ['Heat wave'],
  Houthis: ['Houthi movement', 'Houthi', 'Ansarallah'],
  ICE: ['U.S. Immigration and Customs Enforcement', 'Immigration and Customs Enforcement'],
  IMF: ['International Monetary Fund'],
  Inflation: ['Consumer price index'],
  'Interest rates': ['Interest rate'],
  'International Atomic Energy Agency': ['IAEA'],
  iPhone: ['IPhone'],
  'Islamic State': ['ISIS', 'Islamic State of Iraq and the Levant'],
  Landslides: ['Landslide'],
  'Large language models': ['Large language model'],
  LNG: ['Liquefied natural gas'],
  LPG: ['Liquefied petroleum gas'],
  'Mars exploration': ['Mars'],
  Meta: ['Meta Platforms'],
  Migration: ['Human migration', 'Immigration', 'Illegal immigration'],
  Missiles: ['Ballistic missile', 'Cruise missile', 'Missile'],
  'Nuclear weapons': ['Nuclear weapon'],
  Oil: ['Petroleum', 'Crude oil'],
  'Oil price': ['Price of oil', 'Oil prices', 'Brent crude', 'Brent Crude', 'West Texas Intermediate'],
  'Oil refineries': ['Oil refinery'],
  'Oil tankers': ['Oil tanker', 'Tanker (ship)', 'Supertanker'],
  'Pakistani Taliban': ['Tehrik-i-Taliban Pakistan', 'Tehreek-e-Taliban Pakistan'],
  Pentagon: ['The Pentagon', 'United States Department of Defense', 'United States Department of War'],
  Petrol: ['Gasoline'],
  'Pope Leo XIV': ['Pope', 'Pope Leo'],
  'Prediction markets': ['Prediction market'],
  Pipelines: ['Pipeline transport'],
  'Quantum computing': ['Quantum computer'],
  'Rapid Support Forces': ['Rapid Support Forces (Sudan)'],
  Refugees: ['Refugee'],
  'Revolutionary Guards': ['Islamic Revolutionary Guard Corps', 'Islamic Revolutionary Guard Corps Navy', 'IRGC'],
  Samsung: ['Samsung Electronics', 'Samsung Group'],
  Sanctions: ['Economic sanctions', 'International sanctions'],
  SEC: ['U.S. Securities and Exchange Commission'],
  Semiconductors: ['Semiconductor', 'Integrated circuit', 'Semiconductor industry'],
  'Sea mines': ['Naval mine'],
  Shipping: ['Maritime transport', 'Freight transport'],
  Stablecoins: ['Stablecoin'],
  Strikes: ['Strike action'],
  Tariffs: ['Tariff'],
  Telegram: ['Telegram (messaging service)', 'Telegram (software)'],
  Tesla: ['Tesla, Inc.'],
  'UN General Assembly': ['United Nations General Assembly'],
  Vaccines: ['Vaccine', 'Vaccination'],
  'Volodymyr Zelenskyy': ['Volodymyr Zelensky', 'Volodymyr Zelenskiy'],
  Wildfires: ['Wildfire'],
  'World Health Organization': ['WHO'],
  Yen: ['Japanese yen'],
  Yuan: ['Renminbi'],
  Naira: ['Nigerian naira'],
  Rupee: ['Indian rupee'],
  Dollar: ['United States dollar'],
  'Trump administration': ['Presidency of Donald Trump', 'Second presidency of Donald Trump', 'Federal government of the United States'],
  'US Congress': ['United States Congress'],
  'US Senate': ['United States Senate'],
  'US House': ['United States House of Representatives'],
  'US Navy': ['United States Navy'],
  'US Army': ['United States Army'],
  'US military': ['United States Armed Forces'],
  'US Central Command': ['United States Central Command', 'CENTCOM'],
  'US Justice Department': ['United States Department of Justice'],
  'US State Department': ['United States Department of State'],
  'US Treasury': ['United States Department of the Treasury'],
  'US Homeland Security': ['United States Department of Homeland Security', 'Department of Homeland Security'],
  'US Supreme Court': ['Supreme Court of the United States'],
  'US Democrats': ['Democratic Party (United States)'],
  'US Republicans': ['Republican Party (United States)'],
  'Israeli settlements': ['Israeli settlement', 'Israeli settlers', 'Israeli settler'],
  'US Air Force': ['United States Air Force'],
  'US Space Force': ['United States Space Force'],
  'US sanctions on Iran': ['United States sanctions against Iran'],
  'Bab al-Mandab': ['Bab-el-Mandeb', 'Bab el-Mandeb'],
  'Climate change': ['Climate'],
  CDC: ['Centers for Disease Control and Prevention'],
  CIA: ['Central Intelligence Agency'],
  'European Space Agency': ['ESA'],
  FBI: ['Federal Bureau of Investigation'],
  FDA: ['Food and Drug Administration'],
  'Federal Reserve': ['Chair of the Federal Reserve'],
  'Fossil fuels': ['Fossil fuel'],
  'GLP-1 drugs': ['GLP-1', 'Glucagon-like peptide-1'],
  iOS: ['IOS'],
  'Migrant workers': ['Migrant worker'],
  NEET: ['National Eligibility cum Entrance Test'],
  'New York': ['New York City'],
  NNPC: ['NNPC Limited'],
  'Open-source software': ['Open source'],
  Oracle: ['Oracle Corporation'],
  'Power grids': ['Power grid', 'Electrical grid', 'Electric power transmission'],
  Punjab: ['Punjab, Pakistan', 'Punjab, India'],
  'Recep Tayyip Erdoğan': ['Recep Tayyip Erdogan'],
  'Shell': ['Shell plc'],
  'Sohail Afridi': ['Afridi'],
  'Solar power': ['Solar energy'],
  USDC: ['USD Coin'],
  Layoffs: ['Layoff'],
  Deepfakes: ['Deepfake'],
  Earthquakes: ['Earthquake'],
  Chatbots: ['Chatbot'],
  Deportations: ['Deportation'],
  Airstrikes: ['Airstrike'],
  Glaciers: ['Glacier'],
  Typhoons: ['Typhoon', 'Tropical cyclone'],
  'War crimes': ['War crime'],
  'Humanoid robots': ['Humanoid robot'],
  'Supply chain attacks': ['Supply chain attack'],
  'Exchange-traded funds': ['Exchange-traded fund'],
  'Initial public offerings': ['Initial public offering'],
  'Data breaches': ['Data breach'],
  'Travel visas': ['Travel visa'],
  'Uranium enrichment': ['Enriched uranium', 'Uranium'],
  'Israeli military': ['Israel Defense Forces'],
}

/**
 * Words the tagger returns that name no subject: offices, units, institutions
 * without a country, the news trade's own outlets, the continents. A page for
 * `Governor` would list a Nigerian, an Indian and an American who share a title.
 */
const NOT_A_SUBJECT = new Set([
  // Offices and roles
  'Governor', 'Chief executive officer', 'Prime minister', 'Chief minister', 'President', 'Minister', 'Politician',
  'Member of parliament', 'Parliament', 'Lawyer', 'Journalist', 'Police', 'Judge', 'Diplomat', 'Senator', 'Spokesperson',
  'Foreign minister', 'Finance minister', 'Attorney general', 'Head of state', 'Head of government', 'Vice president',
  'Chairman', 'Chairperson', 'Mayor', 'Ombudsman', 'Investor', 'Farmer', 'Scientist', 'Researcher', 'Shareholder', 'Employment',
  // Units, measures and calendar
  'Tonne', 'Barrel (unit)', 'Crore', 'Lakh', 'Fiscal year', 'Temperature', 'Percentage', 'Metre', 'Kilometre', 'Watt',
  'Basis point', 'Year-over-year', 'Market capitalization', 'Orders of magnitude (numbers)',
  // Words for how things are arranged
  'Province', 'State (polity)', 'Private sector', 'Public sector', 'Constitution', 'Government', 'Civil society',
  'Local government areas of Nigeria', 'General election', 'Two-round system', 'Coalition government', 'Election', 'Voting',
  'Citizenship', 'Democracy', 'Accountability', 'Sovereignty', 'Diplomacy', 'Geopolitics', 'National security',
  'Memorandum of understanding', 'First information report', 'Lawsuit', 'Peer review', 'Early access', 'Trade', 'Finance',
  'Economy', 'Economic growth', 'Currency', 'Commodity', 'Bank', 'Stock', 'Insurance', 'Logistics', 'Infection', 'Virus',
  'Species', 'Explosive', 'Rocket', 'Satellite', 'Spacecraft', 'Software', 'API', 'Internet', 'Smartphone', 'Mobile app',
  'Airport', 'Port', 'Strait', 'Airline', 'Aviation', 'Mosque', 'Church', 'Tourism', 'Manufacturing', 'Agriculture',
  'Information technology', 'Startup company', 'Telecommunications', 'Subsidy', 'Murder', 'Fraud', 'Collateral (finance)',
  'Derivative (finance)', 'Futures contract', 'Volatility (finance)', 'Bond (finance)', 'Market liquidity', 'Liquidation',
  'Equity (finance)', 'Investment', 'Revenue', 'Profit (accounting)', 'Hedge fund', 'Venture capital', 'Asset', 'Research',
  'Technology', 'Science', 'Algorithm', 'Data', 'Computer', 'Brain', 'Human', 'Mouse', 'Water', 'Energy', 'Electricity', 'Heat',
  'Livestock', 'Passport', 'Commerce', 'Business', 'Industry', 'Infrastructure', 'Critical infrastructure', 'Supply chain',
  'Robot', 'Medicine', 'Physician', 'Hospital', 'Health care', 'Public health', 'Pharmaceutical industry', 'Clinical trial',
  'Mathematics', 'Genetics', 'Biomarker', 'Tokenization', 'Digital asset', 'Foreign exchange market', 'Wall Street',
  'Biotechnology', 'Fintech', 'Social media', 'Airspace', 'Terrorism', 'Gross domestic product', 'Ceasefire', 'Blockade',
  'Central bank', 'Software bug', 'Electric power transmission', 'Deep learning', 'Cryptography',
  'Automotive industry', 'Arms industry', 'Purchasing Managers\' Index', 'S&P Global', 'Chief Election Commissioner of India',
  'Submarine', 'Fighter aircraft', 'Drone strike', 'Mining', 'Cloud computing', 'Nuclear power plant',
  'Security', 'University', 'Supreme court', 'Supreme Court', 'Customs', 'Military', 'Education', 'National Assembly', 'Cabinet', 'Muhammad',
  'Vulnerability', 'Vulnerability (computing)', 'Coalition', 'Settlement', 'Judiciary', 'Email', 'Audit', 'Theft', 'Wallet',
  'Atmosphere', 'Ecosystem', 'Executive order', 'Kilowatt-hour', 'Cohort study', 'Laptop', 'Evolution', 'Physics', 'Referendum',
  'Token coin', 'Coin', 'Preferred stock', 'Dividend', 'Mineral', 'Electronics', 'Sustainability', 'Military dictatorship',
  'State police', 'State-owned enterprise', 'Ministry of Defence', 'Ministry of Foreign Affairs', 'Coast guard', 'Cartel',
  'Democratic Party', "People's Party", 'Labour Party', 'Healthcare', 'Director of National Intelligence', 'Mortality rate',
  'Ultrasound', 'Astronomy', 'Auditor-General', 'Search and Rescue', 'Air traffic control', 'Catalysis', 'Biology', 'Chemistry',
  'Free Trade Agreement', 'Free trade agreement', 'Monetary Policy Committee', 'Gulf states', 'Real estate', 'Diesel engine',
  'Counterterrorism', 'Energy Transition', 'Sub-Saharan Africa', 'Amnesty', 'Organized crime', 'Organized Crime', 'Gulf war',
  'Smart contract', 'Unemployment', 'Cement', 'Supreme National Security Council', 'Core inflation', 'Sun',
  // The outlets themselves
  'The National', 'Vox', 'TechCrunch', 'The Verge', 'Wired (magazine)', 'The Register', 'Premium Times', 'Daily Maverick',
  'TASS', 'Reuters', 'BBC', 'BBC News', 'CNN', 'Fox News', 'Al Jazeera', 'Al Jazeera Media Network', 'Associated Press',
  'Agence France-Presse', 'Bloomberg L.P.', 'Bloomberg News', 'The New York Times', 'The Wall Street Journal',
  'The Washington Post', 'The Guardian', 'The Economist', 'Financial Times', 'CoinDesk', 'Dawn (newspaper)', 'Axios (website)',
  'Stat (website)', 'Bellingcat', 'Hacker News', 'Politico', 'CNBC', 'NBC News', 'CBS News', 'ABC News', '404 Media',
  'The Times of Israel', 'Haaretz', 'Interfax', 'RIA Novosti', 'Xinhua News Agency', 'Mehr News Agency', 'Nature (journal)',
  'Science (journal)', 'The Lancet', 'Reddit', 'YouTube', 'GitHub', 'Newsletter', 'Twitter',
  // The continents, and the regions the desk is told not to call by one name
  'Africa', 'Asia', 'Europe', 'North America', 'South America', 'Latin America', 'Southeast Asia', 'South Asia', 'East Asia',
  'Central Asia', 'West Africa', 'East Africa', 'Middle East', 'Western world', 'Pacific Ocean', 'Atlantic Ocean', 'Earth',
  'Western Europe', 'Eastern Europe', 'Global South',
])

/**
 * Countries under a name neither the atlas nor the page uses. A capital is its
 * country too (`countryNames` brings the atlas's list): `Tehran rejected the
 * offer` is about Iran, and a page for the city would be the country's again.
 */
const COUNTRY_ALSO = {
  'United States': 'US',
  'United Kingdom': 'GB',
  Turkey: 'TR',
  Palestine: 'PS',
  Palestinians: 'PS',
  'State of Palestine': 'PS',
  'Democratic Republic of the Congo': 'CD',
  'Republic of the Congo': 'CG',
  'Czech Republic': 'CZ',
  'Ivory Coast': 'CI',
  'The Gambia': 'GM',
  'The Bahamas': 'BS',
  'East Timor': 'TL',
  "People's Republic of China": 'CN',
  'Democratic Republic of Congo': 'CD',
  UAE: 'AE',
  // The capitals a sentence uses for a government, beyond the atlas's own list.
  Sanaa: 'YE',
  Washington: 'US',
  'Washington, D.C.': 'US',
  Delhi: 'IN',
  'New Delhi': 'IN',
  'Republic of Ireland': 'IE',
}

const canonical = new Map()
for (const [label, spellings] of Object.entries(SAME)) {
  canonical.set(label, label)
  for (const s of spellings) canonical.set(s, label)
}

/**
 * A concept as the site prints it: its double folded, and Wikipedia's
 * disambiguation taken off (`Solana (blockchain platform)`). `null` for one that
 * is no subject.
 *
 * @param {string} concept
 * @returns {string | null}
 */
export function subjectLabel(concept) {
  const known = canonical.get(concept)
  if (known) return known
  if (NOT_A_SUBJECT.has(concept)) return null
  const plain = concept.replace(/ \([^)]*\)$/, '').trim()
  if (!plain || NOT_A_SUBJECT.has(plain)) return null
  return canonical.get(plain) ?? plain
}

/**
 * A subject's address, `/t/{id}`. Letters keep their place without their marks,
 * as a story's slug has them (`utils.js` `slugify`).
 *
 * @param {string} label
 */
export const subjectId = (label) =>
  label
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

/** Letters and digits, with the marks that sit inside a name. */
const WORD = /[\p{L}\p{N}][\p{L}\p{N}.'’&-]*[\p{L}\p{N}]|[\p{L}\p{N}]/gu

/** A word as names are compared: a possessive is the name. */
const bare = (w) => w.replace(/[’']s?$/, '')

/**
 * Finds which of `labels` a text names, by whole words and by case.
 *
 * By case, because a subject that is also a word is only a name with its
 * capital (`Meta`, `Apple`, `Claude`), and a single word at the head of a
 * sentence has a capital whatever it is. So a one-word name counts only inside
 * a sentence, or where a second capital says it is a name (`OpenAI`, `NATO`).
 * A headline capitalises every word, so it is asked for the longer names and
 * no others: `US Strikes Iran` is not about a strike.
 *
 * @param {Iterable<[string, string]>} names each a spelling and what it stands for
 * @returns {(title: string, blocks: string[]) => Set<string>}
 */
export function nameMatcher(names) {
  /** @type {Map<string, Array<{ words: string[], id: string }>>} */
  const byFirst = new Map()
  for (const [name, id] of names) {
    const words = (name.match(WORD) ?? []).map(bare)
    if (!words.length || !/\p{Lu}/u.test(name)) continue
    const at = byFirst.get(words[0])
    if (at) at.push({ words, id })
    else byFirst.set(words[0], [{ words, id }])
  }
  const read = (text, found, headline) => {
    const words = []
    const opens = []
    let end = 0
    for (const m of text.matchAll(WORD)) {
      const gap = text.slice(end, m.index)
      opens.push(words.length === 0 || /[.!?:“"]\s*$|\n/.test(gap))
      words.push(bare(m[0]))
      end = m.index + m[0].length
    }
    for (let i = 0; i < words.length; i++) {
      for (const { words: name, id } of byFirst.get(words[i]) ?? []) {
        if (name.length === 1) {
          if ((opens[i] || headline) && !/.\p{Lu}/u.test(name[0])) continue
        } else if (!name.every((w, k) => words[i + k] === w)) continue
        found.add(id)
      }
    }
  }
  return (title, blocks) => {
    const found = new Set()
    read(title, found, true)
    for (const block of blocks) read(block, found, false)
    return found
  }
}

/**
 * @typedef {object} Subject
 * @property {string} id the address, or a country's ISO2
 * @property {string} label
 * @property {'subject' | 'country'} kind
 * @property {string} href
 * @property {import('./archive.js').ArchiveStory[]} stories oldest first
 */

/**
 * Every subject with a page, and which of them each story is about.
 *
 * @param {import('./archive.js').ArchiveStory[]} stories oldest first
 * @param {{
 *   countryNames: Map<string, string>,
 *   countryLabel: (iso2: string) => string,
 *   hasCountryPage: (iso2: string) => boolean,
 *   placeLabel?: (label: string) => string,
 *   minStories?: number,
 * }} opts `countryNames`: a country's name, and
 *   its capital's, to its ISO2; `placeLabel`: `displayLocation`, so a town is
 *   called here what the map calls it
 * @returns {{ subjects: Map<string, Subject>, countries: Map<string, Subject>, byStory: Map<string, Subject[]> }}
 *   `byStory` lists a story's subjects rarest first, countries after them
 */
export function indexSubjects(stories, { countryNames, countryLabel, hasCountryPage, placeLabel = (l) => l, minStories = MIN_STORIES }) {
  const countryOf = (label) => COUNTRY_ALSO[label] ?? countryNames.get(label) ?? null

  // First pass: what the tagger said, to learn which names are subjects.
  const tagged = new Map()
  /** @type {Map<string, Map<string, number>>} */
  const printed = new Map()
  const spellings = new Map()
  for (const story of stories) {
    for (const concept of story.concepts) {
      const label = subjectLabel(concept)
      if (!label || countryOf(label) || countryOf(concept)) continue
      const id = subjectId(label)
      if (!id) continue
      if (!printed.has(id)) printed.set(id, new Map())
      printed.get(id).set(label, (printed.get(id).get(label) ?? 0) + 1)
      if (!tagged.has(id)) tagged.set(id, new Set())
      tagged.get(id).add(story)
      if (!spellings.has(id)) spellings.set(id, new Set([label]))
      spellings.get(id).add(concept.replace(/ \([^)]*\)$/, ''))
    }
  }

  // Printed as `SAME` has it, or as the tagger mostly wrote it: `Critical
  // minerals` arrives capitalised three ways.
  const labelOf = (id) => {
    const seen = [...printed.get(id)]
    const [label] = seen.find(([l]) => Object.hasOwn(SAME, l)) ?? seen.sort((a, b) => b[1] - a[1])[0]
    return Object.hasOwn(SAME, label) ? label : label.charAt(0).toUpperCase() + label.slice(1)
  }

  // Second pass: the same names where a story's own words use them.
  const candidates = [...tagged].filter(([, set]) => set.size >= Math.ceil(minStories / 2)).map(([id]) => id)
  /** @type {Array<[string, string]>} */
  const names = candidates.flatMap((id) => [...spellings.get(id)].map((s) => /** @type {[string, string]} */ ([s, id])))
  const namedIn = nameMatcher(names)
  const isCandidate = new Set(candidates)

  /** @type {Map<string, Subject>} */
  const all = new Map()
  /** @type {Map<string, Subject>} */
  const countries = new Map()
  /** @type {Map<string, Subject[]>} */
  const byStory = new Map()
  const about = new Map()
  for (const story of stories) {
    const ids = new Set()
    for (const id of namedIn(story.title, story.blocks)) ids.add(id)
    const isos = new Set(story.countries)
    for (const concept of story.concepts) {
      const label = subjectLabel(concept)
      const iso = (label && countryOf(label)) || countryOf(concept)
      if (iso) isos.add(iso)
      else if (label && isCandidate.has(subjectId(label))) ids.add(subjectId(label))
    }
    about.set(story, { ids, isos })
    for (const id of ids) {
      if (!all.has(id)) all.set(id, { id, label: placeLabel(labelOf(id)), kind: 'subject', href: `/t/${id}`, stories: [] })
      all.get(id).stories.push(story)
    }
    for (const iso of isos) {
      if (!hasCountryPage(iso)) continue
      if (!countries.has(iso)) countries.set(iso, { id: iso, label: countryLabel(iso), kind: 'country', href: `/country/${iso}`, stories: [] })
      countries.get(iso).stories.push(story)
    }
  }

  const subjects = new Map([...all].filter(([, s]) => s.stories.length >= minStories))
  for (const [story, { ids, isos }] of about) {
    const mine = [...ids]
      .map((id) => subjects.get(id))
      .filter((s) => s !== undefined)
      .sort((a, b) => a.stories.length - b.stories.length)
    byStory.set(story.slug, [...mine, ...[...isos].map((iso) => countries.get(iso)).filter((c) => c !== undefined)])
  }
  return { subjects, countries, byStory }
}
