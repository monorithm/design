// The checks of the script source that a JSON schema cannot make: each code and each language is valid, no language and
// no code occurs two times, and the scale of each script gives its line heights of the body text.

export interface ScriptEntry {
  id: string
  name: string
  code: string
  languages: string[]
  tags?: string[]
  font: string
  letterSpacing: boolean
  italic: boolean
  lineHeight: { scale: number; pointer: number; touch: number }
}
export interface ScriptSource {
  round: number
  scripts: ScriptEntry[]
  other: { codes: string[]; languages: string[]; tags?: string[] }
}

/** The line height of a text style in a script: the scale, then up to the next multiple of round. The scale 1 changes nothing. */
export const scaled = (lineHeight: number, scale: number, round: number): number =>
  // The small number removes the error of the binary fractions, for example 20 * 1.1 = 22.000000000000004.
  scale === 1 ? lineHeight : Math.ceil((lineHeight * scale) / round - 1e-9) * round

// The names of the Unicode CLDR in the runtime. A code with no name is not a known code.
const names = (type: 'script' | 'language' | 'region') => new Intl.DisplayNames('en', { type, fallback: 'none' })
const NAMES = { script: names('script'), language: names('language'), region: names('region') }

/**
 * A known language: the CLDR has its name or its usual script. Many large languages have no name there, for example pnb and
 * apc. A subtag that has a different canonical form is valid also, because pages use it: cmn for zh, and iw for he.
 */
const isLanguage = (subtag: string): boolean => NAMES.language.of(subtag) !== undefined || new Intl.Locale(subtag).maximize().script !== undefined

/** The errors of the script source, one line for each error. The body is the first font and the line heights of the tokens. */
export function scriptErrors(source: ScriptSource, body: { font: string; pointer: number; touch: number }): string[] {
  const out: string[] = []
  const { scripts, other, round } = source
  const users = new Map<string, string>()
  const use = (kind: string, value: string, id: string): void => {
    const first = users.get(`${kind} ${value}`)
    if (first) out.push(`the ${kind} ${value} is in ${first} and in ${id}`)
    users.set(`${kind} ${value}`, id)
  }
  const groups = [...scripts.map((s) => ({ id: s.id, codes: [s.code], languages: s.languages, tags: s.tags ?? [] })), { id: 'other', codes: other.codes, languages: other.languages, tags: other.tags ?? [] }]
  for (const { id, codes, languages, tags } of groups) {
    use('id', id, id)
    for (const code of codes) {
      if (NAMES.script.of(code) === undefined) out.push(`${id}: the script code ${code} is not known`)
      use('code', code, id)
    }
    for (const language of languages) {
      if (!isLanguage(language)) out.push(`${id}: the language ${language} is not known`)
      use('language', language, id)
    }
    for (const tag of tags) {
      const [language = '', region = ''] = tag.split('-')
      if (!isLanguage(language) || NAMES.region.of(region) === undefined) out.push(`${id}: the tag ${tag} is not known`)
      if (languages.includes(language)) out.push(`${id}: the tag ${tag} is not necessary, because ${language} is in the languages`)
      use('tag', tag, id)
    }
  }

  const latin = scripts.find((s) => s.code === 'Latn')
  if (!latin) out.push('the script Latn has no entry')
  else if (latin.font !== body.font || latin.lineHeight.scale !== 1) out.push(`${latin.id}: it needs the scale 1 and the font ${body.font} of the tokens`)
  for (const { id, code, letterSpacing, lineHeight } of scripts) {
    if (letterSpacing !== (code === 'Latn')) out.push(`${id}: only Latin has the letter spacing`)
    for (const density of ['pointer', 'touch'] as const) {
      const height = scaled(body[density], lineHeight.scale, round)
      if (height !== lineHeight[density]) out.push(`${id}: the scale ${lineHeight.scale} gives a line height of ${height} px for ${density}, not ${lineHeight[density]} px`)
    }
  }
  return out
}
