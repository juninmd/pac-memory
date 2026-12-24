import { config } from 'dotenv'
import { existsSync } from 'fs'
import { randomBytes } from 'crypto'
import { resolve } from 'path'

// An MCP client starts the server from the folder of whatever project it has open. Settings and data belong to this
// checkout, never to that folder (whose .env is someone else's). Same depth from src/shared and dist/shared.
const PROJECT_ROOT = resolve(import.meta.dirname, '../..')
const envFile = resolve(PROJECT_ROOT, '.env')

if (existsSync(envFile)) config({ path: envFile, quiet: true })

function optional(key: string, fallback: string): string {
  return process.env[key] ?? fallback
}

export type LlmProvider = 'ollama' | 'openai' | 'anthropic' | 'google' | 'litellm' | 'openrouter'

const llmProvider = optional('LLM_PROVIDER', 'ollama') as LlmProvider

// Individual provider settings kept for backward compat
const ollamaBaseUrl  = optional('OLLAMA_BASE_URL', 'http://127.0.0.1:11434')
const ollamaModel    = optional('OLLAMA_MODEL', 'llama3.2:3b')
const ollamaApiKey   = optional('OLLAMA_API_KEY', '')
const litellmBaseUrl    = optional('LITELLM_BASE_URL', 'http://127.0.0.1:4000')
const litellmModel      = optional('LITELLM_MODEL', `ollama/${ollamaModel}`)
const litellmApiKey     = optional('LITELLM_API_KEY', '')
const openrouterApiKey  = optional('OPENROUTER_API_KEY', '')
const openrouterModel   = optional('OPENROUTER_MODEL', 'google/gemini-2.0-flash-lite-001')

function resolveBaseUrl(): string {
  if (process.env.LLM_BASE_URL) return process.env.LLM_BASE_URL
  if (llmProvider === 'ollama')      return ollamaBaseUrl
  if (llmProvider === 'litellm')     return litellmBaseUrl
  if (llmProvider === 'openrouter')  return 'https://openrouter.ai/api'
  return ''
}

function resolveModel(): string {
  if (process.env.LLM_MODEL) return process.env.LLM_MODEL
  switch (llmProvider) {
    case 'ollama':      return ollamaModel
    case 'litellm':     return litellmModel
    case 'openai':      return optional('OPENAI_MODEL', 'gpt-4o-mini')
    case 'anthropic':   return optional('ANTHROPIC_MODEL', 'claude-haiku-4-5-20251001')
    case 'google':      return optional('GOOGLE_MODEL', 'gemini-2.0-flash')
    case 'openrouter':  return openrouterModel
    default:            return ollamaModel
  }
}

function resolveApiKey(): string {
  if (process.env.LLM_API_KEY) return process.env.LLM_API_KEY
  switch (llmProvider) {
    case 'ollama':      return ollamaApiKey
    case 'litellm':     return litellmApiKey
    case 'openai':      return optional('OPENAI_API_KEY', '')
    case 'anthropic':   return optional('ANTHROPIC_API_KEY', '')
    case 'google':      return optional('GOOGLE_GENERATIVE_AI_API_KEY', '')
    case 'openrouter':  return openrouterApiKey
    default:            return ''
  }
}

const timeoutMs = Number(optional('LLM_TIMEOUT_MS', optional('LITELLM_TIMEOUT_MS', optional('OLLAMA_TIMEOUT_MS', '60000'))))

function resolveControlToken(): string {
  const fromEnv = optional('CONTROL_API_TOKEN', '')
  if (fromEnv) return fromEnv
  const ephemeral = randomBytes(16).toString('hex')
  // Never log the token: logs are often shipped off the host.
  console.warn('[pac-memory] CONTROL_API_TOKEN not set — control routes use a random per-process token; set CONTROL_API_TOKEN to use them')
  return ephemeral
}

const list = (key: string) => optional(key, '').split(',').map((s) => s.trim()).filter(Boolean)

function resolveDbPath(): string {
  const path = optional('DB_PATH', 'data/pac-memory.db')
  return path === ':memory:' ? path : resolve(PROJECT_ROOT, path)
}

export const cfg = {
  indexRepos: list('INDEX_REPOS'),
  machineProjectDirs: list('MACHINE_PROJECT_DIRS'),
  githubToken: optional('GITHUB_TOKEN', ''),
  githubUsername: optional('GITHUB_USERNAME', ''),
  controlApiToken: resolveControlToken(),

  llmProvider,
  llmBaseUrl:   resolveBaseUrl(),
  llmModel:     resolveModel(),
  llmApiKey:    resolveApiKey(),
  llmTimeoutMs: timeoutMs,

  // Backward compat aliases
  litellmBaseUrl,
  litellmApiKey,
  litellmModel,
  litellmTimeoutMs: timeoutMs,
  ollamaBaseUrl,
  ollamaModel,
  ollamaTimeoutMs: timeoutMs,

  port: Number(optional('PORT', '3000')),
  host: optional('HOST', '127.0.0.1'),
  logLevel: optional('LOG_LEVEL', 'info'),
  evolutionIntervalHours: Number(optional('EVOLUTION_INTERVAL_HOURS', '24')),
  learningIntervalHours: Number(optional('LEARNING_INTERVAL_HOURS', '6')),
  learningAllowedDomains: optional('LEARNING_ALLOWED_DOMAINS', ''),
  learningRssSources: optional('LEARNING_RSS_SOURCES', ''),
  learningAllowHttp: optional('LEARNING_ALLOW_HTTP', 'false') === 'true',
  learningFetchTimeoutMs: Number(optional('LEARNING_FETCH_TIMEOUT_MS', '15000')),
  learningMaxBytes: Number(optional('LEARNING_MAX_BYTES', '1048576')),
  learningMaxItemsPerSource: Number(optional('LEARNING_MAX_ITEMS_PER_SOURCE', '20')),
  dbPath: resolveDbPath(),
  generatedDir: optional('GENERATED_DIR', 'generated'),
  promptsDir: optional('PROMPTS_DIR', 'prompts'),
  fastNewsApiUrl: optional('FAST_NEWS_API_URL', ''),
  dailyDigestHour: Number(optional('DAILY_DIGEST_HOUR', '7')),
  paperAggregatorEnabled: optional('PAPER_AGGREGATOR_ENABLED', 'true') === 'true',
  paperAggregatorMaxItems: Number(optional('PAPER_AGGREGATOR_MAX_ITEMS', '50')),
  paperAggregatorQuery: optional(
    'PAPER_AGGREGATOR_QUERY',
    'cat:cs.AI OR cat:cs.CL OR cat:cs.LG OR cat:stat.ML'
  ),
  iaKnowRepoUrl: optional('IA_KNOW_REPO_URL', 'https://github.com/juninmd/ia-know.git'),
  iaKnowRepoPath: optional('IA_KNOW_REPO_PATH', 'temp/ia-know'),
  iaKnowAutoPublish: optional('IA_KNOW_AUTO_PUBLISH', 'false') === 'true',
  iaKnowAutoPush: optional('IA_KNOW_AUTO_PUSH', 'true') === 'true',

  llmFallbackChain: parseFallbackChain(),
}

export interface FallbackProvider {
  provider: LlmProvider
  model: string
  apiKey: string
}

function parseFallbackChain(): FallbackProvider[] {
  const raw = optional('LLM_FALLBACK_CHAIN', '')
  if (!raw.trim()) return []
  return raw.split(',').map((entry, idx) => {
    const [provider, ...modelParts] = entry.trim().split(':')
    const model = modelParts.join(':')
    const apiKey = optional(`FALLBACK_${idx}_API_KEY`, '')
    return { provider: provider as LlmProvider, model, apiKey }
  }).filter(e => e.provider && e.model)
}
