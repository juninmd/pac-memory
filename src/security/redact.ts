const MASK = '***'

// Every quantifier is bounded or anchored so that a hostile 60 KB text cannot make the event loop hang.
const NAME = '(?!ERR_)[\\w.-]{0,40}(?:password|passwd|passphrase|pwd|pass|senha|secret|token|credentials?|[_-]auth'
  + '|(?:api|account|access|private|encryption|secret|client|master|signing)[_-]?key(?:[_-]base)?)'
  + '(?:[_-](?:prod|production|dev|staging|test|live|old|new|\\d{1,4}))?'
const QUOTED = '(?:"(?:\\\\.|[^"\\\\\\r\\n]){1,2000}"|\\\\"[^"\\\\\\r\\n]{1,2000}\\\\"|\'(?:\\\\.|[^\'\\\\\\r\\n]){1,2000}\'|`[^`\\r\\n]{1,500}`)'
// Words that follow a secret's name in types and messages: "password: string", "token: expired"
const NOT_A_VALUE = '(?![|>][-+]?\\s)(?!(?:string|number|boolean|any|unknown|undefined|null|none|true|false|required|optional|unexpected|invalid|missing|expired|not|is|was)(?![\\w-]))'
const VALUE = `${NOT_A_VALUE}(?:${QUOTED}[^\\s,;})\\]]{0,200}|[^\\s;"'\`<>]{1,2000})`
const ASSIGN = '\\\\?["\'`*]{0,3}\\]?\\s{0,5}(?::=|=>|=(?!=)|:(?![:/]))(?:\\*\\*(?!\\*))?\\s{0,5}'

const rule = (source: string, flags: string): RegExp => new RegExp(source, flags)

const RULES: [RegExp, string][] = [
  // Private key blocks, also when the end was cut off
  [/-----BEGIN [A-Z ]{0,30}PRIVATE KEY(?: BLOCK)?-----(?:(?!-----END )[\s\S]){0,20000}(?:-----END [A-Z ]{0,30}PRIVATE KEY(?: BLOCK)?-----)?/g, MASK],
  // scheme://user:password@host, up to the last @ before the path: passwords may contain @
  [/(?<![a-z0-9+.-])([a-z][a-z0-9+.-]{0,30}:\/\/)[^\s/?#"'<>]{1,500}@/gi, `$1${MASK}@`],
  // Same, when an unescaped / ? or # inside the password ends the authority early. A port is digits then / or the end
  [/(?<![a-z0-9+.-])([a-z][a-z0-9+.-]{0,30}:\/\/)(?![^\s/:@]{1,253}:\d{1,5}(?:\/@|(?:[/?#][^\s@]{0,300})?(?:[\s"'<>)]|$)))[^\s/:@"'<>]{0,200}:[^\s@"'<>]{1,300}@(?=[\w.-]{1,253}(?::\d|\/|\s|$))/gi, `$1${MASK}@`],
  // user:password@tcp(host) DSNs, which have no scheme
  [/(?<![^\s"'=,;`])[^\s:@/"'=,;`]{1,100}:[^\s@]{1,200}@(?=\w{1,10}\()/g, `${MASK}@`],
  // Headers, including %20 encoded ones
  [/(\bauthorization["']?\s{0,3}[=:]\s{0,3}["']?)[^,;"'`\r\n]{1,2000}/gi, `$1${MASK}`],
  [/\b(Bearer)(\s{1,3}|%20)[\w.~+/=-]{8,2000}/gi, `$1$2${MASK}`],
  [/(\bcookie["']?\s{0,3}:\s{0,3})(?=["']?[^\s=;"']{1,100}=)[^\r\n]{1,4000}/gi, `$1${MASK}`],
  // ;Password=...; in connection strings, where the value may hold spaces and commas
  [/((?:^|[;"'\s])(?:password|pwd)\s{0,3}=\s{0,3})[^;\r\n]{1,500}(?=;[\w ]{1,40}=)/gi, `$1${MASK}`],
  // ?name=value in URLs
  [rule(`([?&](?:${NAME}|key|sig|signature|auth|code)=)[^\\s&"'\`)<>]{1,2000}`, 'gi'), `$1${MASK}`],
  // YAML block and name/value pairs, XML elements, Dockerfile ENV
  [rule(`((?<![\\w.-])${NAME}["']?:\\s{0,3}[|>][-+]?[ \\t]{0,5}\\r?\\n)(?:[ \\t]{1,40}[^\\r\\n]{1,500}(?:\\r?\\n|$)){1,60}`, 'gi'), `$1  ${MASK}\n`],
  [rule(`(\\b(?:name|key)["']?\\s{0,3}[:=]\\s{0,3}["']?${NAME}["']?\\s{0,3},?\\s{0,40}["']?value["']?\\s{0,3}[:=]\\s{0,3})${VALUE}`, 'gi'), `$1${MASK}`],
  [rule(`(<${NAME}>)[^<]{1,500}(?=</)`, 'gi'), `$1${MASK}`],
  [rule(`(^[ \\t]{0,20}(?:ENV|ARG|set|setx)[ \\t]{1,5}${NAME}[ \\t]{1,5})${VALUE}`, 'gim'), `$1${MASK}`],
  [/(\blogin\s{1,5}\S{1,100}\s{1,5}password\s{1,5})\S{1,500}/g, `$1${MASK}`],
  // | NAME | value | in a table
  [rule(`(\\|[ \\t]{0,20}\`?${NAME}\`?[ \\t]{0,20}\\|[ \\t]{0,20})${VALUE}(?=[ \\t]{0,20}\\|)`, 'gi'), `$1${MASK}`],
  // --password value, curl -u user:value, mysql -pvalue
  [rule(`((?<![\\w-])--?${NAME}(?:[ \\t]{1,3}|=))(?!-|[|<[({])${VALUE}`, 'gi'), `$1${MASK}`],
  [rule(`((?<![\\w-])--?requirepass(?:[ \\t]{1,3}|=))${VALUE}`, 'gi'), `$1${MASK}`],
  [rule(`(\\bcurl\\b[^\\r\\n]{0,300}?[ \\t](?:-u|--user)[ \\t]{0,3})${VALUE}`, 'g'), `$1${MASK}`],
  [rule(`(\\b(?:mysql|mysqldump|mariadb|sshpass|docker login)\\b[^\\r\\n]{0,200}?[ \\t]-p[ \\t]?)${VALUE}`, 'g'), `$1${MASK}`],
  // NAME=value alone on a line, as in .env: everything up to the space, whatever the characters
  [rule(`(^[ \\t]{0,20}(?:export[ \\t]{1,5})?${NAME}=)(?![="'])[^\\s]{1,2000}`, 'gim'), `$1${MASK}`],
  // name=value, "name": "value", 'name' => 'value', name := "value"
  [rule(`((?<![\\w.?&-])${NAME}${ASSIGN})${VALUE}`, 'gi'), `$1${MASK}`],
  [/("(?:identity)?auth"\s{0,3}:\s{0,3})"[^"\r\n]{4,2000}"/g, `$1${MASK}`],
  // Webhook and bot URLs, where the path is the credential
  [/(https:\/\/(?:hooks\.slack\.com\/(?:services|workflows|triggers)|(?:\w{1,20}\.)?discord(?:app)?\.com\/api\/webhooks|[\w-]{1,60}\.webhook\.office\.com)\/)[^\s"'`)<>]{1,500}/gi, `$1${MASK}`],
  [/(?<![\w-])A(?:KIA|SIA)[A-Z0-9]{16}(?![\w-])/g, MASK],
  [/(?<!\d)\d{8,10}:[\w-]{35}(?![\w-])/g, MASK],
  [/(?<![\w-])eyJ[\w-]{8,4000}\.[\w-]{8,4000}(?:\.[\w-]{0,4000})?/g, MASK],
]

const VENDOR_TOKEN = /(?<![\w-])(?:gh[pousr]_|github_pat_|gl(?:pat|rt|dt|cbt)-|sk-|sk_|rk_|pk_|xox[abeoprs]-|xapp-|npm_|pypi-|hf_|gsk_|dckr_pat_|shp(?:at|ca|pa|ss)_|GOCSPX-|tskey-|whsec_|AIza|ya29\.|SG\.|hvs\.|dop_v1_)[\w.-]{12,500}/g
const LONG_TOKEN = /(?<![\w+/=.-])[A-Za-z0-9+/_=-]{32,500}(?![\w+/=.-])/g

/** A generated token, unlike a name with the same prefix ("sk-loading-spinner-v2"), is full of digits or mixes cases. */
const looksGenerated = (token: string) =>
  (token.match(/\d/g)?.length ?? 0) >= 3 || (/\d/.test(token) && /[a-z]/.test(token) && /[A-Z]/.test(token))

function entropy(token: string): number {
  const counts = new Map<string, number>()
  for (const char of token) counts.set(char, (counts.get(char) ?? 0) + 1)
  let bits = 0
  for (const n of counts.values()) bits -= (n / token.length) * Math.log2(n / token.length)
  return bits
}

/** Random keys mix upper case, lower case and digits evenly. Paths, identifiers, UUIDs and git hashes do not. */
const looksRandom = (token: string) =>
  /[A-Z]/.test(token) && /[a-z]/.test(token) && /\d/.test(token) && entropy(token) >= 4.3

/**
 * Masks credentials found inside a text, keeping the rest (for example the host of a connection string).
 * It recognises credentials by shape, so a password written in plain prose ("the password is banana") passes.
 * When in doubt it masks: losing a word of a message costs less than storing a secret.
 */
export function redactSecrets(text: string): string {
  return RULES.reduce((current, [pattern, replacement]) => current.replace(pattern, replacement), text)
    .replace(VENDOR_TOKEN, (token) => (looksGenerated(token) ? MASK : token))
    .replace(LONG_TOKEN, (token) => (looksRandom(token) ? MASK : token))
}

/** The same for every string inside a JSON value. */
export function redactDeep<T>(value: T): T {
  if (typeof value === 'string') return redactSecrets(value) as T
  if (Array.isArray(value)) return value.map(redactDeep) as T
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, redactDeep(item)])) as T
  }
  return value
}
