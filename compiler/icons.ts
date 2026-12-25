// The checks of the icon source that a JSON schema cannot make: the names, the drawings for right-to-left, the filled
// icons, and the bounds of each path in the live area.

export interface IconSource {
  name: string
  group: string
  mirror: 'no' | 'yes' | 'redraw'
  meaning: string
  path: string
  rtlPath?: string
  cut?: string
  fill?: true
}

/** The number of arguments of each command of the SVG path data. */
const ARITY: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 }
const NUMBER = /^[\s,]*([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/
const FLAG = /^[\s,]*([01])/

/** The segments of path data, with one command for each segment. A path that is not valid gives an error. */
export function segments(d: string): { command: string; args: number[] }[] {
  const out: { command: string; args: number[] }[] = []
  let rest = d.trim()
  let command = ''
  while (rest) {
    const letter = /^[\s,]*([a-zA-Z])/.exec(rest)
    if (letter) {
      command = letter[1] as string
      rest = rest.slice(letter[0].length)
    } else if (!command || command.toUpperCase() === 'Z') throw new Error(`a number has no command near "${rest.slice(0, 12)}"`)
    const arity = ARITY[command.toUpperCase()]
    if (arity === undefined) throw new Error(`the command ${command} is not known`)
    if (!out.length && command.toUpperCase() !== 'M') throw new Error('the first command is not M')
    const args: number[] = []
    for (let i = 0; i < arity; i++) {
      // The two flags of an arc can have no space after them.
      const m = (command.toUpperCase() === 'A' && (i === 3 || i === 4) ? FLAG : NUMBER).exec(rest)
      if (!m) throw new Error(`the command ${command} has ${i} numbers, not ${arity}`)
      args.push(Number(m[1]))
      rest = rest.slice(m[0].length)
    }
    out.push({ command, args })
    // The numbers after a move are lines.
    if (command === 'M') command = 'L'
    else if (command === 'm') command = 'l'
    rest = rest.trim()
  }
  return out
}

/** The bounds of the end points of path data: [left, top, right, bottom]. */
export function bounds(d: string): [number, number, number, number] {
  let x = 0
  let y = 0
  let startX = 0
  let startY = 0
  const box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const { command, args } of segments(d)) {
    const kind = command.toUpperCase()
    const relative = command !== kind
    if (kind === 'Z') [x, y] = [startX, startY]
    else if (kind === 'H') x = (relative ? x : 0) + (args[0] as number)
    else if (kind === 'V') y = (relative ? y : 0) + (args[0] as number)
    else {
      const [dx, dy] = args.slice(-2) as [number, number]
      x = (relative ? x : 0) + dx
      y = (relative ? y : 0) + dy
    }
    if (kind === 'M') [startX, startY] = [x, y]
    box[0] = Math.min(box[0], x)
    box[1] = Math.min(box[1], y)
    box[2] = Math.max(box[2], x)
    box[3] = Math.max(box[3], y)
  }
  return box
}

/** The errors of the icon source, one line for each error. No error gives an empty list. */
export function iconErrors(icons: IconSource[], grid: number, live: number): string[] {
  const out: string[] = []
  const low = (grid - live) / 2
  const high = grid - low
  const names = new Set<string>()
  for (const icon of icons) {
    const say = (text: string): void => void out.push(`the icon ${icon.name}: ${text}`)
    if (names.has(icon.name)) say('the name occurs two times')
    names.add(icon.name)
    if ((icon.mirror === 'redraw') !== (icon.rtlPath !== undefined)) say('the mirror value redraw and the rtlPath go together')
    if ((icon.fill === true) !== icon.name.endsWith('-filled')) say('a filled icon has a name that ends with -filled, and no other icon has it')
    if (icon.cut !== undefined && !icon.fill) say('only a filled icon has a cut')
    for (const key of ['path', 'rtlPath', 'cut'] as const) {
      const d = icon[key]
      if (d === undefined) continue
      try {
        const box = bounds(d)
        if (box[0] < low || box[1] < low || box[2] > high || box[3] > high) say(`the ${key} goes out of the live area ${low} to ${high}: ${box.map((n) => Number(n.toFixed(2))).join(', ')}`)
      } catch (e) {
        say(`the ${key} is not valid: ${(e as Error).message}`)
      }
    }
  }
  return out
}
