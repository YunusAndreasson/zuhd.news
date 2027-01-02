// An outlet by its name, where a feed gives its web address.
//
// NewsAPI titles a source by whatever the site calls itself, which for some is
// the domain: `www.Bluewin.ch`, `semafor.com`, and for others the company, or
// the name in its own script. Only names that are not the outlet's own are here. Phys.org, Investing.com and netzpolitik.org are.

const NAMES = new Map(
  Object.entries({
    'albeu.com': 'Albeu',
    'ansa.it': 'ANSA',
    'bankingnews.gr': 'Bankingnews',
    'birgun.net': 'BirGün',
    'bluewin.ch': 'Bluewin',
    'caixinglobal.com': 'Caixin Global',
    'chosun.com': 'Chosun Ilbo',
    'cnbctv18.com': 'CNBC-TV18',
    'donga.com': 'Dong-A Ilbo',
    'en.yabiladi.com': 'Yabiladi',
    'epicenter.bg': 'Epicenter',
    'espn.com': 'ESPN',
    'etauto.com': 'ETAuto',
    'etcfo.com': 'ETCFO',
    'etcio.com': 'ETCIO',
    'ettelecom.com': 'ETTelecom',
    'global.chinadaily.com.cn': 'China Daily',
    'gov.uk': 'UK government',
    'haaretz.com': 'Haaretz',
    'hromadske.ua': 'Hromadske',
    'kontan.co.id': 'Kontan',
    "l'arena.it": 'L’Arena',
    'malaysiakini.com': 'Malaysiakini',
    'maltatoday.com.mt': 'MaltaToday',
    'ndtvsports.com': 'NDTV Sports',
    'news.rthk.hk': 'RTHK',
    'novinite.com': 'Novinite',
    'odessa-journal.com': 'The Odessa Journal',
    'pbs.org': 'PBS',
    'philstar.com': 'Philstar',
    'protothemanews.com': 'Proto Thema',
    'rediff.com': 'Rediff',
    'rte.ie': 'RTÉ',
    'semafor.com': 'Semafor',
    'tabnak.ir': 'Tabnak',
    'tempo.co': 'Tempo',
    'tengrinews.kz': 'Tengrinews',
    'theregister.com': 'The Register',
    'today.com': 'Today',
    'vaticannews.va': 'Vatican News',
    'vrtnws.be': 'VRT NWS',
    'yle.fi': 'Yle',
    'zawya.com': 'Zawya',
    'al jazeera online': 'Al Jazeera',
    'anadolu ajansı': 'Anadolu Agency',
    'arabianbusiness.com': 'Arabian Business',
    'asianet news network pvt ltd': 'Asianet News',
    'financial times news': 'Financial Times',
    'gulfbusiness.com': 'Gulf Business',
    'livescience.com': 'Live Science',
    'pv magazine international': 'pv magazine',
    'science.org': 'Science',
    'the africa report.com': 'The Africa Report',
    'the decoder': 'The Decoder',
    'the khaama press news agency': 'Khaama Press',
    'wafa agency': 'WAFA',
    'українська правда': 'Ukrainska Pravda',
    'ایران اینترنشنال': 'Iran International',
    'مدى مصر': 'Mada Masr',
  }),
)

/**
 * @param {string} name as the feed or the article has it
 * @returns {string}
 */
export const outletName = (name) => {
  const bare = name.replace(/^www\./i, '')
  return NAMES.get(bare.toLowerCase()) ?? bare
}

/**
 * An article's sources, each under its outlet's name.
 *
 * @template {{ name?: unknown }} T
 * @param {T[]} sources
 * @returns {T[]}
 */
export const namedOutlets = (sources) =>
  sources.map((s) => {
    if (typeof s?.name !== 'string') return s
    const name = outletName(s.name)
    return name === s.name ? s : { ...s, name }
  })
