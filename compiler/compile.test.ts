// The tests of the compiler: alias resolution, the plain forms, the axes of each token, and the contract checks.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { CompileError, compile, contexts, flatten, resolve } from './compile.ts'
import { type FeedbackSource, feedbackErrors } from './feedback.ts'
import { bounds, type IconSource, iconErrors, segments } from './icons.ts'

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
})
