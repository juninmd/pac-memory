import type { KnowledgeInput } from '../shared/types.js'
import { childLogger } from '../shared/logger.js'

const log = childLogger('agent:env')

// Block any key whose name contains these patterns (case-insensitive)
const SENSITIVE_PATTERN = /KEY|SECRET|TOKEN|PASSWORD|AUTH|PRIVATE|CREDENTIAL|CERT|PWD|PASS/i

// Any other value can carry a credential (DATABASE_URL, REDIS_ARGS, OTEL_EXPORTER_OTLP_HEADERS...), in shapes no
// pattern covers completely. Only the values of these variables are stored; the rest is recorded by name.
const VALUE_ALLOWLIST = new Set([
  'PATH', 'PATHEXT', 'SYSTEMROOT', 'SYSTEMDRIVE', 'HOMEDRIVE', 'HOMEPATH', 'PROGRAMFILES', 'WINDIR', 'TEMP', 'TMP', 'TMPDIR',
  'APPDATA', 'LOCALAPPDATA', 'HOME', 'SHELL', 'LANG', 'LANGUAGE', 'LC_ALL', 'TZ', 'TERM', 'EDITOR', 'VISUAL', 'PAGER',
  'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME', 'NODE_ENV', 'NODE_VERSION', 'PNPM_HOME', 'NVM_DIR', 'JAVA_HOME',
  'GOPATH', 'GOROOT', 'CARGO_HOME', 'RUSTUP_HOME', 'VIRTUAL_ENV', 'ANDROID_HOME', 'OLLAMA_MODELS',
  'USERNAME', 'USERPROFILE', 'USERDOMAIN', 'COMPUTERNAME', 'OS',
])

export function collectEnvVars(): KnowledgeInput[] {
  log.info('Collecting environment variables')
  const items: KnowledgeInput[] = []

  const safeVars: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) {
    if (!v) continue
    if (SENSITIVE_PATTERN.test(k)) continue
    safeVars[k] = v
  }

  const grouped: Record<string, Record<string, string>> = {
    'Path & System': {},
    'Node.js': {},
    'User': {},
    'Application': {},
    'Other': {},
  }

  for (const [k, v] of Object.entries(safeVars)) {
    if (['PATH', 'PATHEXT', 'SystemRoot', 'SystemDrive', 'HOMEDRIVE', 'HOMEPATH', 'PROGRAMFILES', 'WINDIR', 'TEMP', 'TMP', 'APPDATA', 'LOCALAPPDATA'].some(p => k.toUpperCase() === p)) {
      grouped['Path & System'][k] = v
    } else if (k.startsWith('NODE') || k.startsWith('NPM') || k.startsWith('PNPM')) {
      grouped['Node.js'][k] = v
    } else if (['USERNAME', 'USERPROFILE', 'USERDOMAIN', 'COMPUTERNAME', 'OS'].some(p => k.toUpperCase() === p)) {
      grouped['User'][k] = v
    } else if ([
      'PORT',
      'HOST',
      'LOG_LEVEL',
      'DB_PATH',
      'LITELLM_BASE_URL',
      'LITELLM_MODEL',
      'LITELLM_API_KEY',
      'LITELLM_TIMEOUT_MS',
      'OLLAMA_BASE_URL',
      'OLLAMA_MODEL',
      'OLLAMA_TIMEOUT_MS',
      'GITHUB_TOKEN',
      'GITHUB_USERNAME',
    ].includes(k)) {
      grouped['Application'][k] = v
    } else {
      grouped['Other'][k] = v
    }
  }

  for (const [group, vars] of Object.entries(grouped)) {
    const count = Object.keys(vars).length
    if (count === 0) continue
    const content = Object.entries(vars)
      .map(([k, v]) => {
        if (!VALUE_ALLOWLIST.has(k.toUpperCase())) return `${k} (value not stored)`
        return `${k}=${v.length > 200 ? v.slice(0, 200) + '...' : v}`
      })
      .join('\n')
    items.push({
      // Without the count, which made every change in the environment a new entry and left the old one behind.
      title: `Environment: ${group}`,
      content,
      category: 'environment',
      source: 'env-agent',
      metadata: { group, count },
      importance_score: group === 'Application' ? 0.6 : 0.4,
    })
  }

  items.push({
    title: 'Environment Summary',
    content: `Total env vars listed: ${Object.keys(safeVars).length}. Variables with a sensitive name are left out (pattern: KEY|SECRET|TOKEN|PASSWORD|AUTH|PRIVATE), and values are stored only for well-known harmless ones.`,
    category: 'environment',
    source: 'env-agent',
    metadata: { total: Object.keys(process.env).length, safe: Object.keys(safeVars).length },
    importance_score: 0.5,
  })

  log.info({ count: items.length }, 'Env vars collected')
  return items
}
