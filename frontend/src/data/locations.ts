import type { Locale } from '../types'

/** Province values are stored exactly as `value`; the database validates against the same list. */
export const rwandaProvinces: { value: string; rw: string; districts: string[] }[] = [
  { value: 'Kigali City', rw: 'Umujyi wa Kigali', districts: ['Gasabo', 'Kicukiro', 'Nyarugenge'] },
  { value: 'Northern Province', rw: 'Intara y’Amajyaruguru', districts: ['Burera', 'Gakenke', 'Gicumbi', 'Musanze', 'Rulindo'] },
  { value: 'Southern Province', rw: 'Intara y’Amajyepfo', districts: ['Gisagara', 'Huye', 'Kamonyi', 'Muhanga', 'Nyamagabe', 'Nyanza', 'Nyaruguru', 'Ruhango'] },
  { value: 'Eastern Province', rw: 'Intara y’Iburasirazuba', districts: ['Bugesera', 'Gatsibo', 'Kayonza', 'Kirehe', 'Ngoma', 'Nyagatare', 'Rwamagana'] },
  { value: 'Western Province', rw: 'Intara y’Iburengerazuba', districts: ['Karongi', 'Ngororero', 'Nyabihu', 'Nyamasheke', 'Rubavu', 'Rusizi', 'Rutsiro'] },
]

export function provinceLabel(value: string, locale: Locale): string {
  const province = rwandaProvinces.find((p) => p.value === value)
  return province ? (locale === 'rw' ? province.rw : province.value) : value
}

// ISO 3166-1 alpha-2 codes. Names come from the browser (Intl.DisplayNames).
const countryCodes = ('AD AE AF AG AI AL AM AO AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BW BY BZ ' +
  'CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR ' +
  'GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GT GU GW GY HK HN HR HT HU ID IE IL IM IN IQ IR IS IT JE JM JO JP ' +
  'KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ ' +
  'NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW ' +
  'SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TG TH TJ TK TL TM TN TO TR TT TV TW TZ ' +
  'UA UG US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW').split(' ')

let cachedCountries: { code: string; name: string }[] | null = null

/** All countries with Rwanda first, then alphabetical by English name. */
export function countries(): { code: string; name: string }[] {
  if (cachedCountries) return cachedCountries
  let display: Intl.DisplayNames | null = null
  try { display = new Intl.DisplayNames(['en'], { type: 'region' }) } catch { display = null }
  const named = countryCodes.map((code) => {
    let name: string | undefined
    try { name = display?.of(code) } catch { name = undefined }
    return { code, name: name || code }
  }).sort((a, b) => a.name.localeCompare(b.name))
  cachedCountries = [...named.filter((c) => c.code === 'RW'), ...named.filter((c) => c.code !== 'RW')]
  return cachedCountries
}

export function countryName(code: string): string {
  return countries().find((c) => c.code === code)?.name ?? code
}
