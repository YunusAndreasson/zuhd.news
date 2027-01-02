import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after } from 'node:test'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const home = mkdtempSync(join(tmpdir(), 'learn-'))
after(() => rmSync(home, { recursive: true, force: true }))
process.env.EDITION_LIBRARY = join(home, 'library')
const { asked, down, get, PACE, pictures, stopAt } = await import('./commons.mjs')
const { close, keep, keepSmall, lookup, opened, store, trim } = await import('./library.mjs')
const { cleared, fault, printable, RULE } = await import('./screen.mjs')
for (const host of [
  'en.wikipedia.org',
  'commons.wikimedia.org',
  'upload.wikimedia.org',
  'one.test',
  'two.test',
])
  PACE[host] = { lanes: 1, pause: 0 }
const answer = (body, init) => new Response(typeof body === 'string' ? body : JSON.stringify(body), init)

test('a host that fails three times in a row is left alone, and the others are not', async () => {
  let calls = 0
  globalThis.fetch = async (url) => {
    if (url.includes('two')) return answer('fine')
    calls++
    throw Error('refused')
  }
  const all = await Promise.allSettled(Array.from({ length: 10 }, () => get('https://one.test/a')))
  assert.ok(all.every((r) => r.status === 'rejected'))
  assert.equal(calls, 3)
  assert.ok(down())
  assert.equal(await (await get('https://two.test/a')).text(), 'fine')
})
test('a missing file is not held against its host', async () => {
  globalThis.fetch = async () => answer('', { status: 404 })
  for (let i = 0; i < 5; i++) await assert.rejects(get('https://two.test/a'), /404/)
  assert.equal(asked()['two.test'], 6)
})
test('titles asked for together are one question, and a failure is not remembered as an empty article', async () => {
  const urls = []
  globalThis.fetch = async (url) => {
    urls.push(new URL(url).searchParams)
    if (urls.length > 2) return answer('', { status: 503 })
    const titles = urls.at(-1).get('titles').split('|')
    return answer({
      query: {
        pages: titles.map((title) =>
          title.startsWith('File:')
            ? {
                title,
                imageinfo: [
                  {
                    width: 2000,
                    height: 1200,
                    descriptionurl: `https://commons.test/${title}`,
                    thumburl: 'https://upload.wikimedia.org/1920px-a.jpg',
                    extmetadata: {
                      LicenseShortName: {
                        value: title.includes('Ship') ? 'CC BY 4.0' : 'All rights reserved',
                      },
                      Artist: { value: 'A maker' },
                    },
                  },
                ],
              }
            : { title, pageimage: `${title}.jpg` },
        ),
      },
    })
  }
  const [a, b] = await Promise.all([pictures(['Ship']), pictures(['Harbour', 'Ship'])])
  assert.equal(urls.length, 2)
  assert.equal(a.get('Ship').author, 'A maker')
  // Not free to use, so never offered.
  assert.deepEqual([...b.keys()], ['Ship'])
  assert.equal((await pictures(['Lighthouse'])).size, 0)
  assert.equal(opened('article Lighthouse'), null)
})
const photo = (name, more) => ({
  page: `https://commons.test/${name}`,
  from: `https://upload.test/${name}`,
  subject: name,
  author: 'A maker',
  license: 'CC BY 4.0',
  ...more,
})
test('the library finds a picture by the name it was filed under, and what was just printed comes last', () => {
  close('article Oil tanker', [photo('Front Altair', { day: '2026-05-01' })])
  close('Jane Doe in December 2026', [
    photo('GRM0161', { day: '2026-12-12', used: '2026-12-31' }),
    photo('GRM0150', { day: '2026-12-02' }),
  ])
  close('Summits', [photo('A summit', { day: '2026-12-20', about: 'Jane Doe was thanked there.' })])
  const names = (...a) => lookup(...a).map((p) => p.subject)
  assert.deepEqual(names(['Oil tankers']), ['Front Altair'])
  assert.deepEqual(names(['Jane Doe'], 6, '2027-01-01'), ['GRM0150', 'GRM0161', 'A summit'])
  assert.deepEqual(names(['Jane Doe'], 6, '2027-01-20'), ['GRM0161', 'GRM0150', 'A summit'])
  // Filed under the second name, and the first is only mentioned in what is said of it.
  close('2026 Island crisis', [
    photo('Envoys meet', { day: '2026-05-15', about: 'Mary Roe was told of it.' }),
  ])
  close('Mary Roe', [photo('GRM0201', { day: '2026-12-01' }), photo('GRM0202', { day: '2026-12-02' })])
  assert.deepEqual(names(['Mary Roe', '2026 Island crisis'], 2), ['GRM0202', 'Envoys meet'])
})
test('the library keeps within its size: the never printed go first, and no file is without its licence', async () => {
  const site = join(home, 'printed')
  mkdirSync(site)
  const image = (size) =>
    sharp({
      create: {
        width: size,
        height: size,
        channels: 3,
        noise: { type: 'gaussian', mean: 128, sigma: 30 },
        background: '#000',
      },
    })
  const old = { ...photo('Old bridge'), file: 'aaaaaaaaaaaa.webp' }
  const late = { ...photo('New bridge'), file: 'bbbbbbbbbbbb.webp' }
  for (const p of [old, late]) await image(400).webp().toFile(join(site, p.file))
  keep(old, site, '2026-11-01')
  keep(late, site, '2026-12-31')
  const seen = photo('Seen bridge')
  close('Bridges', [seen])
  await keepSmall(seen, await image(400).jpeg().toBuffer())
  const files = (dir) => readdirSync(join(home, 'library', dir)).sort()
  writeFileSync(join(home, 'library/files/cccccccccccc.webp'), 'nobody knows whose')
  assert.equal(
    JSON.parse(readFileSync(join(home, 'library/files/aaaaaaaaaaaa.json'), 'utf8')).author,
    'A maker',
  )
  trim()
  assert.deepEqual(
    files('files').filter((f) => f.endsWith('.webp')),
    [old.file, late.file],
  )
  assert.equal(files('small').length, 1)
  trim(statSync(join(home, 'library/files', late.file)).size + 10)
  assert.deepEqual(files('files'), ['bbbbbbbbbbbb.json', late.file])
  assert.equal(files('small').length, 0)
  // Its line stays, and leads to where it can be had again.
  assert.equal(lookup(['Old bridge'])[0].file, undefined)
})
test('two steps that write to the library at once lose nothing', () => {
  const path = join(home, 'library/index.json')
  store()
  const other = JSON.parse(readFileSync(path, 'utf8'))
  other.pictures['https://commons.test/theirs'] = { ...photo('theirs'), names: ['Theirs'] }
  other.shelves.Theirs = { at: Date.now(), pages: ['https://commons.test/theirs'] }
  writeFileSync(path, JSON.stringify(other))
  utimesSync(path, new Date(), new Date(Date.now() + 5000))
  close('Ours', [photo('ours')])
  store()
  const now = JSON.parse(readFileSync(path, 'utf8'))
  assert.ok(now.pictures['https://commons.test/theirs'] && now.pictures['https://commons.test/ours'])
  assert.equal(opened('Theirs').length, 1)
})
test('nothing is asked after time is up', async () => {
  globalThis.fetch = async () => assert.fail('asked')
  stopAt(Date.now() - 1)
  await assert.rejects(get('https://two.test/a'), /no time left/)
  stopAt(Infinity)
})

/** Run the step with Wikimedia down and one ship in the library. `says`: what the model that looks at it answers. */
const run = async (name, says) => {
  const at = (...path) => join(home, name, ...path)
  const write = (path, data) => writeFileSync(path, typeof data === 'string' ? data : JSON.stringify(data))
  for (const dir of ['src/data/edition', 'bin', 'library/files']) mkdirSync(at(dir), { recursive: true })
  const story = (slug, title) => ({ slug, title, sentences: [`${title} is in the news today.`] })
  write(at('src/data/edition/feed.json'), {
    categories: { a: [story('b', 'A lighthouse'), story('a', 'A ship')] },
  })
  write(at('src/data/edition/edit.json'), { rank: ['a', 'b'] })
  const page = 'https://commons.test/ship'
  const file = createHash('sha1').update(page).digest('hex').slice(0, 12) + '.webp'
  const image = sharp({ create: { width: 1200, height: 800, channels: 3, background: '#468' } })
  await image.webp().toFile(at('library/files', file))
  write(at('library/index.json'), {
    pictures: {
      [page]: {
        page,
        file,
        width: 1200,
        height: 800,
        from: page,
        subject: 'Ship',
        names: ['Ship'],
        author: 'A maker',
        license: 'CC BY 4.0',
      },
    },
    shelves: {},
  })
  // Three pictures of the last edition, whose stories are gone. Only one of them may be printed.
  const before = (n, screen) => {
    writeFileSync(at('public/photo', n.repeat(12) + '.webp'), 'x')
    writeFileSync(at('public/photo', n.repeat(12) + '-240.webp'), 'x')
    return { photo: { file: n.repeat(12) + '.webp', page: 'https://commons.test/' + n, screen } }
  }
  mkdirSync(at('public/photo'), { recursive: true })
  write(at('src/data/edition/learn.json'), {
    c: before('c', { rule: RULE, ok: true, last: true }),
    d: before('d', { rule: RULE, ok: false, last: true }),
    e: before('e'),
  })
  // The model, as a script that answers each kind of question.
  write(
    at('bin/claude'),
    `#!${process.execPath}
import { readFileSync } from 'node:fs'
// A question with pictures comes on the standard input.
const shown = process.argv.includes('stream-json')
const ask = shown
  ? JSON.parse(readFileSync(0, 'utf8')).message.content.map((c) => c.text ?? c.source.media_type).join(' ')
  : process.argv.at(-1)
if (shown && !ask.includes('image/jpeg')) process.exit(3)
const out = ask.includes('"terms"')
  ? { stories: [...ask.matchAll(/^Story (\\d+): A (\\w+)/gm)].map(([, n, t]) => ({ n: +n, look: [t[0].toUpperCase() + t.slice(1)] })) }
  : ask.includes('"picks"') ? { picks: [{ n: 1, code: '1A', caption: 'A ship.', alt: 'A ship.' }] }
  : ask.includes('"photos"') ? { photos: ${JSON.stringify(says)}[process.argv.join(' ').includes('haiku') ? 0 : 1] }
  : ask.includes('"fits"') ? { fits: [{ n: 1, fit: 'subject' }] } : { stories: [] }
console.log(JSON.stringify({ type: 'result', result: JSON.stringify(out) }))
`,
  )
  chmodSync(at('bin/claude'), 0o755)
  write(at('down.mjs'), `globalThis.fetch = async () => { throw Error('refused') }`)
  const res = spawnSync(
    process.execPath,
    ['--import', at('down.mjs'), fileURLToPath(new URL('learn.mjs', import.meta.url))],
    {
      encoding: 'utf8',
      timeout: 60_000,
      env: {
        ...process.env,
        EDITION_ROOT: at(),
        EDITION_LIBRARY: at('library'),
        EDITION_PICTURE_MINUTES: '1',
        EDITION_CALLS_LOG: at('calls.jsonl'),
        EDITION_SLOTS: at('slots'),
        PATH: `${at('bin')}:${process.env.PATH}`,
      },
    },
  )
  assert.equal(res.status, 0, res.stderr)
  const read = (path) => JSON.parse(readFileSync(at(path), 'utf8'))
  return {
    res,
    learn: read('src/data/edition/learn.json'),
    line: read('library/index.json').pictures[page],
    there: readdirSync(at('public/photo')),
  }
}
const clean = [{ n: 1, who: 'nobody', women: [], indecent: '' }]
const bare = [
  {
    n: 1,
    who: 'a woman',
    women: [{ where: 'left', hair: 'shows', neck: 'covered', body: 'covered' }],
    indecent: '',
  },
]

test('with Wikimedia down the step ends soon and prints what the library has', async () => {
  const { res, learn, line } = await run('site', [clean, clean])
  assert.equal(line.screen.last, true)
  assert.equal(learn.a.photo?.fit, 'subject', res.stderr)
  // It had no fair chance, so none is counted against it.
  assert.equal(learn.b.photo, undefined)
  assert.equal(learn.b.tries, undefined)
  assert.match(
    res.stdout.trim().split('\n').at(-1),
    /1 of 2 stories have a picture, 1 of the top 2.*Without: b\.$/,
  )
})

test('a picture of a woman without hijab is not printed, whoever of the two sees it', async () => {
  const all = await Promise.all([run('small', [bare, clean]), run('large', [clean, bare])])
  for (const { learn, line, there } of all) {
    assert.ok(!learn.a.photo)
    assert.equal(line.screen.ok, false)
    // Nor can it be opened by its address, while what the last edition rightly printed stays for its readers.
    assert.deepEqual(there.sort(), ['c'.repeat(12) + '-240.webp', 'c'.repeat(12) + '.webp'])
  }
  assert.match(all[1].res.stderr, /not printed: Ship: a woman without hijab: left/)
})
test('a picture nobody gave an answer about is not printed, and is asked about again', async () => {
  const all = await Promise.all([run('silent', [[], clean]), run('silent-last', [clean, []])])
  for (const { learn, line } of all) {
    assert.ok(!learn.a.photo)
    assert.notEqual(line.screen?.ok, false)
  }
})
test('only a clear answer clears a picture', () => {
  const woman = (more) => ({
    women: [{ where: 'left', hair: 'covered', neck: 'covered', body: 'covered', ...more }],
    indecent: '',
  })
  assert.equal(fault({ women: [], indecent: '' }), '')
  assert.equal(fault(woman({})), '')
  for (const part of ['hair', 'neck', 'body'])
    for (const said of ['shows', 'unsure', undefined])
      assert.match(fault(woman({ [part]: said })), /without hijab/)
  assert.equal(fault({ women: [], indecent: 'a corpse' }), 'a corpse')
  for (const said of [{}, { women: 'none', indecent: '' }, { women: [] }]) assert.ok(fault(said))
  const old = { screen: { rule: RULE - 1, ok: true, last: true } }
  assert.equal(cleared(old), null)
  assert.ok(!printable(old) && !printable({}) && !printable({ screen: { rule: RULE, ok: true } }))
  assert.ok(printable({ screen: { rule: RULE, ok: true, last: true } }))
})
