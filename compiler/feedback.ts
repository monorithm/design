// The checks of the feedback source that a JSON schema cannot make: the references from the moments to the patterns and
// the sounds, one meaning for each of them, a cause for each null, and the shared cycle of the ring.

export interface FeedbackSource {
  moments: Record<string, { haptic: null | string | { on: string; off: string }; hapticCause?: string; sound: string | null; soundCause?: string }>
  ring: { cycleMs: number; accentsMs: number[]; leadMs: number; limitMs: number }
  haptics: { minGapMs: number; patterns: Record<string, { web: { cycle: number[]; cycles: number } | null }> }
  sounds: { rooms: Record<string, unknown>; sounds: Record<string, { room: string; tailMs?: number; cycleMs?: number; notes: { t: number }[] }> }
}

/** The start times of the pulses of a web pattern, in one cycle. */
const pulses = (cycle: number[]): number[] => cycle.map((_, i) => cycle.slice(0, i).reduce((a, b) => a + b, 0)).filter((_, i) => i % 2 === 0)

/** The errors of the feedback source, one line for each error. The contract moments are the moments that a component emits. */
export function feedbackErrors(source: FeedbackSource, contractMoments: string[]): string[] {
  const out: string[] = []
  const { moments, ring, haptics, sounds } = source
  for (const id of contractMoments) if (!(id in moments)) out.push(`the moment ${id} of the contract schema has no row`)

  const users = new Map<string, string>()
  const use = (kind: string, id: string, known: object, moment: string): void => {
    if (!(id in known)) out.push(`the moment ${moment} points to the ${kind} ${id}, which does not exist`)
    const first = users.get(`${kind} ${id}`)
    if (first) out.push(`the moments ${first} and ${moment} share the ${kind} ${id}`)
    users.set(`${kind} ${id}`, moment)
  }
  for (const [id, m] of Object.entries(moments)) {
    if ((m.haptic === null) !== (m.hapticCause !== undefined)) out.push(`the moment ${id}: a null haptic has a cause, and a haptic has none`)
    if ((m.sound === null) !== (m.soundCause !== undefined)) out.push(`the moment ${id}: a null sound has a cause, and a sound has none`)
    for (const p of m.haptic === null ? [] : typeof m.haptic === 'string' ? [m.haptic] : [m.haptic.on, m.haptic.off]) use('pattern', p, haptics.patterns, id)
    if (m.sound !== null) use('sound', m.sound, sounds.sounds, id)
  }
  for (const id of Object.keys(haptics.patterns)) if (!users.has(`pattern ${id}`)) out.push(`no moment has the pattern ${id}`)
  for (const [id, s] of Object.entries(sounds.sounds)) {
    if (!users.has(`sound ${id}`)) out.push(`no moment has the sound ${id}`)
    if ((s.tailMs === undefined) === (s.cycleMs === undefined)) out.push(`the sound ${id} needs a tail or a cycle, not the two`)
    if (!(s.room in sounds.rooms)) out.push(`the sound ${id} points to the room ${s.room}, which does not exist`)
  }

  // The three channels of a ring have one cycle and the same accents.
  const pattern = typeof moments.ring?.haptic === 'string' ? haptics.patterns[moments.ring.haptic]?.web : null
  if (pattern) {
    if (pattern.cycle.reduce((a, b) => a + b, 0) !== ring.cycleMs) out.push('the cycle of the ring pattern is not the cycle of the ring')
    if (JSON.stringify(pulses(pattern.cycle)) !== JSON.stringify(ring.accentsMs)) out.push('the pulses of the ring pattern are not on the accents')
    if (pattern.cycles * ring.cycleMs !== ring.limitMs) out.push('the ring pattern does not end at the limit of the ring')
  }
  const sound = moments.ring?.sound ? sounds.sounds[moments.ring.sound] : undefined
  if (sound) {
    if (sound.cycleMs !== ring.cycleMs) out.push('the cycle of the ring sound is not the cycle of the ring')
    for (const t of ring.accentsMs) if (!sound.notes.some((n) => n.t === t)) out.push(`the ring sound has no note on the accent ${t}`)
  }
  return out
}
