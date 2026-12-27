// The tests of the compiler: alias resolution, the plain forms, the axes of each token, and the contract checks.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { CompileError, compile, contexts, flatten, resolve } from './compile.ts'
import { type FeedbackSource, feedbackErrors } from './feedback.ts'
import { bounds, type IconSource, iconErrors, segments } from './icons.ts'
import { type ScriptSource, scaled, scriptErrors } from './scripts.ts'

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const tokenMap = (tree: Parameters<typeof flatten>[0]) => new Map(flatten(tree, 'test.json').map((t) => [t.path, t]))

test('an alias resolves through a chain', () => {
  const m = tokenMap({ a: { $type: 'number', b: { $value: 1 }, c: { $value: '{a.b}' }, d: { $value: '{a.c}' } } })
  assert.equal(resolve('{a.d}', m), 1)
})

test('an alias cycle stops the compiler', () => {
  const m = tokenMap({ a: { $type: 'number', b: { $value: '{a.c}' }, c: { $value: '{a.b}' } } })
  assert.throws(() => resolve('{a.b}', m), CompileError)
})

test('an alias to no token stops the compiler', () => {
  const m = tokenMap({ a: { $type: 'number', b: { $value: '{a.none}' } } })
  assert.throws(() => resolve('{a.b}', m), /points to no token/)
})

test('a token with no type stops the compiler', () => {
  assert.throws(() => flatten({ a: { $value: 1 } }, 'test.json'), /has no \$type/)
})

test('the contexts are each combination of the axes', () => {
  const all = contexts({ base: [], axes: { theme: { contexts: { dark: [], light: [] } }, density: { contexts: { pointer: [], touch: [] } } } })
  assert.equal(all.length, 4)
  assert.deepEqual(all[0], { theme: 'dark', density: 'pointer' })
})

test('the IR gives each token one value, or one value for each context of the axes that change it', () => {
  const canonical = JSON.parse(compile().get('canonical.json') as string)
  assert.equal(canonical['opacity.disabled'].value, 0.4)
  assert.deepEqual(canonical['color.role.accent'].axes, ['theme'])
  assert.equal(canonical['color.role.accent'].values['theme=dark'].hex, '#5ca3ff')
  assert.equal(canonical['color.role.accent'].values['theme=light'].hex, '#1f6fe0')
  assert.deepEqual(canonical['size.control-unit'].axes, ['density'])
  assert.equal(canonical['size.control-unit'].values['density=touch'].value, 20)
  assert.deepEqual(canonical['spring.control'].extensions['dev.monorithm'].spring, { stiffness: 900, damping: 60, mass: 1 })
})

test('the switch contract is in the IR with no $schema field', () => {
  const contract = JSON.parse(compile().get('contracts/switch.json') as string)
  assert.equal(contract.id, 'switch')
  assert.equal(contract.$schema, undefined)
  assert.ok(contract.clauses.every((c: { id: string }) => c.id.startsWith('switch/')))
})

test('the manifest has the checksum of each file', () => {
  const files = compile()
  const manifest = JSON.parse(files.get('manifest.json') as string)
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
  assert.equal(manifest.language, pkg.version)
  assert.deepEqual(Object.keys(manifest.files).sort(), [...files.keys()].filter((n) => n !== 'manifest.json').sort())
})

test('the base controls: the button sizes and the radius change with the density', () => {
  const canonical = JSON.parse(compile().get('canonical.json') as string)
  const at = (p: string, ctx: string) => canonical[p].values[`density=${ctx}`].value
  assert.deepEqual(['sm', 'md', 'lg'].map((s) => at(`size.control-${s}`, 'pointer')), [28, 32, 40])
  assert.deepEqual(['sm', 'md', 'lg'].map((s) => at(`size.control-${s}`, 'touch')), [36, 44, 52])
  assert.deepEqual([at('radius.md', 'pointer'), at('radius.md', 'touch')], [8, 10])
  assert.deepEqual([at('size.icon', 'pointer'), at('size.icon', 'touch')], [16, 20])
})

test('the base controls: a soft color keeps its alpha, and spring-quick has its spring', () => {
  const canonical = JSON.parse(compile().get('canonical.json') as string)
  assert.deepEqual(canonical['color.role.danger-soft'].values['theme=dark'], { hex: '#f2555a', srgb: [0.949, 0.3333, 0.3529], alpha: 0.14 })
  assert.equal(canonical['color.role.field-line'].values['theme=light'].hex, '#8a8a8a')
  assert.deepEqual(canonical['spring.quick'].extensions['dev.monorithm'].spring, { stiffness: 1600, damping: 80, mass: 1 })
  assert.equal(canonical['font-weight.strong'].value, 500)
  assert.equal(canonical['scale.press'].value, 0.97)
})

test('the IR has the contracts of the base controls, each with clause ids of its own contract', () => {
  const files = compile()
  for (const id of ['button', 'icon-button', 'checkbox', 'radio-group']) {
    const c = JSON.parse(files.get(`contracts/${id}.json`) as string)
    assert.equal(c.id, id)
    assert.ok(c.clauses.every((k: { id: string }) => k.id.startsWith(`${id}/`)), id)
    assert.equal(new Set(c.clauses.map((k: { id: string }) => k.id)).size, c.clauses.length, `${id}: a clause id occurs two times`)
  }
})

test('a released IR does not change: each file of each ir/<version>/ matches the checksum of its manifest', () => {
  const dir = path.join(ROOT, 'ir')
  for (const v of fs.readdirSync(dir)) {
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, v, 'manifest.json'), 'utf8'))
    assert.equal(manifest.language, v)
    for (const [name, sum] of Object.entries(manifest.files as Record<string, string>)) {
      const actual = createHash('sha256').update(fs.readFileSync(path.join(dir, v, name))).digest('hex')
      assert.equal(actual, sum, `ir/${v}/${name}`)
    }
  }
})

test('a shadow with many layers keeps each layer, with the plain form of its color', () => {
  const canonical = JSON.parse(compile().get('canonical.json') as string)
  const overlay = canonical['shadow.overlay'].values['theme=dark']
  assert.ok(Array.isArray(overlay) && overlay.length === 3)
  assert.deepEqual(Object.keys(overlay[0].color).sort(), ['alpha', 'hex', 'srgb'])
  assert.equal(canonical['shadow.knob'].value.color.hex, '#000000')
})

test('the foundation tokens: the chart colors change with the theme, and the type sizes change with the density', () => {
  const canonical = JSON.parse(compile().get('canonical.json') as string)
  assert.equal(canonical['color.chart.c1'].values['theme=dark'].hex, '#5ca3ff')
  assert.equal(canonical['color.chart.c2'].values['theme=light'].hex, '#c07a00')
  assert.equal(canonical['font-size.title-1'].values['density=pointer'].value, 24)
  assert.equal(canonical['font-size.prose'].values['density=touch'].value, 16)
  assert.equal(canonical['line-height.prose'].values['density=touch'].value, 24)
  assert.deepEqual(['0-5', '1', '1-5', '2', '2-5', '3', '4', '5', '6', '8', '10', '16'].map((s) => canonical[`space.${s}`].value.value), [2, 4, 6, 8, 10, 12, 16, 20, 24, 32, 40, 64])
})

test('a font family is a list of names in the IR', () => {
  const canonical = JSON.parse(compile().get('canonical.json') as string)
  assert.deepEqual(canonical['font-family.code'].value, ['JetBrains Mono', 'ui-monospace', 'Menlo', 'monospace'])
})

test('the IR has the icons with the grid and the stroke, and no name occurs two times', () => {
  const ir = JSON.parse(compile().get('icons.json') as string)
  assert.deepEqual([ir.grid, ir.live, ir.stroke], [24, 20, 1.75])
  assert.equal(new Set(ir.icons.map((i: IconSource) => i.name)).size, ir.icons.length)
  assert.ok(ir.icons.length >= 142)
  assert.equal(ir.icons.find((i: IconSource) => i.name === 'list-number').mirror, 'redraw')
})

test('the path data: a relative command, the compressed flags of an arc, and the lines after a move', () => {
  assert.deepEqual(bounds('M4 4h8v8h-8z'), [4, 4, 12, 12])
  assert.deepEqual(segments('M3 12a9 9 0 1018 0').at(-1), { command: 'a', args: [9, 9, 0, 1, 0, 18, 0] })
  assert.deepEqual(segments('M3 4 5 6').map((s) => s.command), ['M', 'L'])
  assert.throws(() => segments('M3'), /has 1 numbers, not 2/)
  assert.throws(() => segments('M3 3X4'), /the command X is not known/)
  assert.throws(() => segments('L3 3'), /the first command is not M/)
})

test('an icon with an error stops the compiler: a name two times, a path out of the live area, a redraw with no drawing', () => {
  const icon: IconSource = { name: 'a', group: 'actions', mirror: 'no', meaning: 'A sample.', path: 'M4 4h8' }
  const errors = (icons: IconSource[]) => iconErrors(icons, 24, 20)
  assert.deepEqual(errors([icon]), [])
  assert.match(errors([icon, icon])[0] as string, /occurs two times/)
  assert.match(errors([{ ...icon, path: 'M4 4h20' }])[0] as string, /out of the live area/)
  assert.match(errors([{ ...icon, mirror: 'redraw' }])[0] as string, /redraw/)
  assert.match(errors([{ ...icon, fill: true }])[0] as string, /-filled/)
  assert.match(errors([{ ...icon, cut: 'M4 4h2' }])[0] as string, /only a filled icon/)
})

test('the IR has the feedback: each moment, the web patterns, and the sounds', () => {
  const ir = JSON.parse(compile().get('feedback.json') as string)
  assert.equal(Object.keys(ir.moments).length, 15)
  const web = Object.entries(ir.haptics.patterns as Record<string, { web: unknown }>).filter(([, p]) => p.web)
  assert.deepEqual(web.map(([id]) => id), ['success', 'error', 'ring'])
  assert.deepEqual(ir.haptics.patterns.error.web.cycle, [28, 62, 28, 62, 28])
  assert.equal(Object.keys(ir.sounds.sounds).length, 9)
})

test('each haptic pattern has a form for iOS, and each one but warning has a form for Android', () => {
  const patterns = JSON.parse(compile().get('feedback.json') as string).haptics.patterns as FeedbackSource['haptics']['patterns']
  assert.equal(Object.keys(patterns).length, 10)
  assert.ok(Object.values(patterns).every((p) => p.ios))
  assert.deepEqual(Object.entries(patterns).filter(([, p]) => !p.android).map(([id]) => id), ['warning'])
  assert.deepEqual(patterns.arm?.ios, { generator: 'impact', style: 'rigid', minVersion: 13, fallback: 'medium' })
  assert.deepEqual(patterns.lift?.android, { constant: 'DRAG_START', minApi: 34, fallback: 'LONG_PRESS' })
})

test('the feedback with an error stops the compiler', () => {
  const source = () => JSON.parse(compile().get('feedback.json') as string) as FeedbackSource
  const errors = (change: (s: FeedbackSource) => void) => {
    const s = source()
    change(s)
    return feedbackErrors(s, ['press', 'success']).join('; ')
  }
  const moment = (s: FeedbackSource, id: string) => s.moments[id] as FeedbackSource['moments'][string]
  assert.equal(errors(() => {}), '')
  assert.match(errors((s) => { delete s.moments.press }), /press of the contract schema has no row/)
  assert.match(errors((s) => { moment(s, 'warning').haptic = 'success' }), /success and warning share the pattern success/)
  assert.match(errors((s) => { moment(s, 'send').sound = 'none' }), /the sound none, which does not exist/)
  assert.match(errors((s) => { delete moment(s, 'press').hapticCause }), /a null haptic has a cause/)
  assert.match(errors((s) => { s.ring.accentsMs = [0, 500, 3000, 3400] }), /not on the accents/)
  assert.match(errors((s) => { (s.sounds.sounds.send as { cycleMs?: number }).cycleMs = 1000 }), /a tail or a cycle/)
  assert.match(errors((s) => { s.ring.limitMs = 60000 }), /does not end at the limit/)
  const pattern = (s: FeedbackSource, id: string) => s.haptics.patterns[id] as FeedbackSource['haptics']['patterns'][string]
  assert.match(errors((s) => { delete pattern(s, 'arm').ios.fallback }), /arm: only a style/)
  assert.match(errors((s) => { pattern(s, 'lift').ios.fallback = 'light' }), /lift: only a style/)
  assert.match(errors((s) => { pattern(s, 'tick').android = { constant: 'CLOCK_TICK', minApi: 34, fallback: 'CLOCK_TICK' } }), /the constant itself/)
  assert.match(errors((s) => { pattern(s, 'tick').android = { constant: 'CLOCK_TICK', minApi: 21, fallback: 'LONG_PRESS' } }), /a fallback has no use/)
  assert.match(errors((s) => { pattern(s, 'ring').android = { channel: { cycle: [250, 5750], insistent: true } } }), /\(Android\) are not on the accents/)
})

test('each font size has a letter spacing, a multiple of the font size that does not change with the density', () => {
  const canonical = JSON.parse(compile().get('canonical.json') as string)
  const styles = (group: string) => Object.keys(canonical).filter((p) => p.startsWith(`${group}.`)).map((p) => p.slice(group.length + 1))
  assert.deepEqual(styles('letter-spacing'), styles('font-size'))
  const values = Object.fromEntries(styles('letter-spacing').map((s) => [s, canonical[`letter-spacing.${s}`].value])) as Record<string, number>
  for (const s of styles('letter-spacing')) {
    assert.equal(canonical[`letter-spacing.${s}`].type, 'number')
    assert.match(canonical[`letter-spacing.${s}`].description, /a multiple of the font size/)
    // A text of 12 px or less has no letter spacing.
    const sizes = Object.values(canonical[`font-size.${s}`].values ?? { all: canonical[`font-size.${s}`].value }) as { value: number }[]
    if (sizes.some((size) => size.value <= 12)) assert.equal(values[s], 0, s)
  }
  assert.deepEqual(values, {
    'accordion-title': -0.02, body: -0.02, 'body-strong': -0.01, caption: 0, code: 0, 'command-input': -0.02, display: -0.03,
    micro: 0, prose: -0.02, small: -0.01, 'tab-label': 0, 'title-1': -0.01, 'title-2': -0.02, 'title-3': -0.01,
  })
})

const scripts = (): ScriptSource => JSON.parse(compile().get('scripts.json') as string)
/** The script of a language tag, from the source: the subtag of the script, then the region, then the language. */
const scriptOf = (tag: string, { scripts: list, other } = scripts()): string => {
  const [language = '', second = ''] = tag.split('-')
  const groups = [...list.map((s) => ({ ...s, codes: [s.code] })), { ...other, id: 'other' }]
  const found = groups.find((s) => s.codes.includes(second)) ?? groups.find((s) => s.tags?.includes(tag)) ?? groups.find((s) => s.languages.includes(language))
  return found?.id ?? 'latin'
}

test('the IR has the scripts: only Latin has the letter spacing, and each script has its font and its line heights', () => {
  const rows = scripts().scripts.map((s) => [s.code, s.font, s.letterSpacing, s.lineHeight.pointer, s.lineHeight.touch, scaled(28, s.lineHeight.scale, 2)])
  assert.deepEqual(rows, [
    ['Latn', 'Inter', true, 20, 22, 28],
    ['Cyrl', 'Inter', false, 20, 22, 28],
    ['Grek', 'Inter', false, 20, 22, 28],
    ['Arab', 'Noto Sans Arabic', false, 24, 28, 34],
    ['Hebr', 'Noto Sans Hebrew', false, 22, 24, 30],
    ['Deva', 'Noto Sans Devanagari', false, 24, 28, 34],
    ['Beng', 'Noto Sans Bengali', false, 24, 28, 34],
    ['Thai', 'Noto Sans Thai', false, 24, 28, 34],
    ['Hans', 'Noto Sans SC', false, 22, 26, 32],
    ['Hant', 'Noto Sans TC', false, 22, 26, 32],
    ['Jpan', 'Noto Sans JP', false, 22, 26, 32],
    ['Kore', 'Noto Sans KR', false, 22, 26, 32],
  ])
})

test('Arabic, Hebrew, Chinese, Japanese, and Korean have no italic form', () => {
  const codes = scripts().scripts.filter((s) => !s.italic).map((s) => s.code)
  assert.deepEqual(codes, ['Arab', 'Hebr', 'Hans', 'Hant', 'Jpan', 'Kore'])
})

test('a scale goes up to the next multiple, and the scale 1 changes nothing', () => {
  assert.deepEqual([scaled(17, 1, 2), scaled(17, 1.19, 2), scaled(20, 1.1, 2), scaled(20, 1.19, 2)], [17, 22, 22, 24])
})

test('the script of a tag: the script subtag, then the region, then the language', () => {
  const tags = { sr: 'cyrillic', 'sr-Latn': 'latin', 'sr-ME': 'latin', 'uz-Cyrl': 'cyrillic', 'uz-AF': 'arabic', 'zh-Hans': 'chinese-simplified', 'zh-TW': 'chinese-traditional', ta: 'other', 'ff-Adlm': 'other', de: 'latin', qaa: 'latin' }
  for (const [tag, id] of Object.entries(tags)) assert.equal(scriptOf(tag), id, tag)
})

test('no language gets the letter spacing of Latin if the Unicode CLDR gives it a different script', () => {
  const letters = 'abcdefghijklmnopqrstuvwxyz'
  const language = new Intl.DisplayNames('en', { type: 'language', fallback: 'none' })
  const source = scripts()
  const isLatin = (tag: string) => scriptOf(tag, source) === 'latin'
  // The Gaelic letters are a form of Latin, and a sign language has no letters.
  const skip = ['mga', 'ase']
  const subtags = [...letters].flatMap((a) => [...letters].flatMap((b) => ['', ...letters].map((c) => a + b + c)))
  // The lists do not have the small languages with no name in the CLDR. The next test examines the large ones.
  const known = subtags.filter((s) => language.of(s) !== undefined && Intl.getCanonicalLocales(s)[0] === s && !skip.includes(s))
  assert.ok(known.length > 400)
  const usual = (tag: string) => new Intl.Locale(tag).maximize().script
  const wrong = known.filter((s) => usual(s) !== undefined && (usual(s) === 'Latn') !== isLatin(s))
  assert.deepEqual(wrong, [])
  // The regions of the languages of two letters that usually use Latin, for example uz-AF in the Arabic script.
  const regions = [...letters].flatMap((a) => [...letters].map((b) => (a + b).toUpperCase()))
  const latin = known.filter((s) => s.length === 2 && isLatin(s))
  const inRegion = latin.flatMap((s) => regions.map((r) => `${s}-${r}`)).filter((t) => Intl.getCanonicalLocales(t)[0] === t && usual(t) !== 'Latn')
  assert.ok(inRegion.includes('uz-AF'))
  assert.deepEqual(inRegion.filter(isLatin), [])
})

test('the languages with many speakers and no name in the CLDR, and the old codes, are in the list of their script', () => {
  const source = scripts()
  const tags = {
    arabic: ['pnb', 'pnb-PK', 'skr', 'azb', 'prs', 'pes', 'arb', 'apc', 'apd', 'acm', 'acq', 'aec', 'afb', 'ayl', 'haz', 'pbt', 'uzs'],
    hebrew: ['iw', 'iw-IL', 'ji'],
    devanagari: ['hne', 'bns', 'gom', 'mtr', 'npi'],
    bengali: ['ctg', 'rkt', 'syl'],
    thai: ['sou', 'tts'],
    'chinese-simplified': ['cdo', 'cjy', 'cmn', 'cmn-CN', 'cmn-Hans'],
    'chinese-traditional': ['cmn-Hant', 'cmn-TW'],
    cyrillic: ['khk', 'kjh'],
    other: ['hyw', 'ksw', 'mvf', 'nod', 'rki', 'spv'],
  }
  for (const [id, list] of Object.entries(tags)) for (const tag of list) assert.equal(scriptOf(tag, source), id, tag)
})

test('each language is in the list of the script that the Unicode CLDR gives it', () => {
  const { scripts: list, other } = scripts()
  const codes = new Map([...list.map((s) => [s.code, s.id] as const), ...other.codes.map((c) => [c, 'other'] as const)])
  // Each version of Node has its version of the CLDR. The CLDR 49 changed the script of these two small languages.
  const changed = new Set(['cpx', 'mnp'])
  // A script with no entry, for example an ancient one, is in the part other. The CLDR has no script for some languages.
  const isWrong = (id: string, language: string) => {
    const code = new Intl.Locale(language).maximize().script
    return code !== undefined && (codes.get(code) ?? 'other') !== id && !changed.has(language)
  }
  assert.deepEqual([...list, { ...other, id: 'other' }].flatMap(({ id, languages }) => languages.filter((l) => isWrong(id, l)).map((l) => `${l}: ${id}`)), [])
})

test('a script source with an error stops the compiler', () => {
  const errors = (change: (s: ScriptSource) => void) => {
    const s = scripts()
    change(s)
    return scriptErrors(s, { font: 'Inter', pointer: 20, touch: 22 }).join('; ')
  }
  const at = (s: ScriptSource, id: string) => s.scripts.find((e) => e.id === id) as ScriptSource['scripts'][number]
  assert.equal(errors(() => {}), '')
  assert.match(errors((s) => { at(s, 'arabic').languages.push('ru') }), /the language ru is in cyrillic and in arabic/)
  assert.match(errors((s) => { s.other.languages.push('ar') }), /the language ar is in arabic and in other/)
  assert.match(errors((s) => { at(s, 'thai').languages.push('qqq') }), /the language qqq is not known/)
  assert.match(errors((s) => { at(s, 'thai').code = 'Thaj' }), /the script code Thaj is not known/)
  assert.match(errors((s) => { s.other.codes.push('Arab') }), /the code Arab is in arabic and in other/)
  assert.match(errors((s) => { at(s, 'arabic').tags = ['uz-QQ'] }), /the tag uz-QQ is not known/)
  assert.match(errors((s) => { at(s, 'arabic').tags = ['ar-EG'] }), /ar-EG is not necessary/)
  assert.match(errors((s) => { at(s, 'greek').letterSpacing = true }), /only Latin has the letter spacing/)
  assert.match(errors((s) => { at(s, 'arabic').lineHeight.touch = 26 }), /gives a line height of 28 px for touch, not 26 px/)
  assert.match(errors((s) => { at(s, 'latin').font = 'Arial' }), /the font Inter of the tokens/)
})
