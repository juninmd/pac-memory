import { execFile } from 'child_process'
import { readdir, readFile } from 'fs/promises'
import { homedir } from 'os'
import { join } from 'path'
import { promisify } from 'util'
import si from 'systeminformation'
import type { KnowledgeInput } from '../shared/types.js'
import { cfg } from '../shared/config.js'

const run = promisify(execFile)
export const MACHINE_SOURCE = 'machine-agent'

const TOOLS: Record<string, string[]> = {
  node: ['--version'], pnpm: ['--version'], bun: ['--version'], python3: ['--version'], uv: ['--version'],
  rustc: ['--version'], cargo: ['--version'], go: ['version'], java: ['--version'], docker: ['--version'],
  kubectl: ['version', '--client'], helm: ['version', '--short'], terraform: ['version'], git: ['--version'],
  gh: ['--version'], ollama: ['--version'], ffmpeg: ['-version'],
}

const gb = (bytes: number) => `${(bytes / 1024 ** 3).toFixed(0)} GB`

function item(title: string, content: string, metadata: Record<string, unknown> = {}): KnowledgeInput {
  return { title: `Machine: ${title}`, content, category: 'machine', source: MACHINE_SOURCE, metadata, importance_score: 0.8 }
}

async function toolVersions(): Promise<string[]> {
  const lines = await Promise.all(Object.entries(TOOLS).map(async ([name, args]) => {
    try {
      const { stdout } = await run(name, args, {
        timeout: 10_000,
        // Not this checkout: its packageManager pin would answer for pnpm, downloading that version first.
        cwd: homedir(),
        // npm installs commands as .cmd files on Windows, which only a shell can start. The arguments are constants.
        shell: process.platform === 'win32',
      })
      return `${name}: ${stdout.trim().split('\n')[0]}`
    } catch { return '' }
  }))
  return lines.filter(Boolean)
}

async function ollamaModels(): Promise<string[] | null> {
  try {
    const res = await fetch(`${cfg.ollamaBaseUrl}/api/tags`, { signal: AbortSignal.timeout(3000) })
    const { models } = await res.json() as { models: { name: string; size: number }[] }
    return models.map((m) => `${m.name} (${gb(m.size)})`)
  } catch { return null }
}

/** Git clones directly under each directory of MACHINE_PROJECT_DIRS. */
export async function clonedProjects(dirs: string[]): Promise<string[]> {
  const found: string[] = []
  for (const raw of dirs) {
    const dir = raw.replace(/^~(?=$|[\\/])/, homedir())
    for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      if (!entry.isDirectory()) continue
      const path = join(dir, entry.name)
      const config = await readFile(join(path, '.git/config'), 'utf8').catch(() => null)
      if (config === null) continue // not a clone, or a worktree
      const head = await readFile(join(path, '.git/HEAD'), 'utf8').catch(() => '')
      const remote = /url\s*=\s*(\S+)/.exec(config)?.[1] ?? 'no remote'
      found.push(`${entry.name}: ${path}, branch ${/refs\/heads\/(\S+)/.exec(head)?.[1] ?? 'detached'}, ${remote}`)
    }
  }
  return found
}

/** Facts that stay true for days: what this machine is, what is installed and which projects are here. */
export async function collectMachineFacts(): Promise<KnowledgeInput[]> {
  const [cpu, mem, os, disks, gpus, ports, tools, models, projects] = await Promise.all([
    si.cpu(), si.mem(), si.osInfo(), si.fsSize(), si.gpu(), si.networkConnections(),
    toolVersions(), ollamaModels(), clonedProjects(cfg.machineProjectDirs),
  ])
  const listening = [...new Map(ports.filter((p) => p.state === 'LISTEN')
    .map((p) => [p.localPort, `${p.localPort}: ${p.process || 'unknown process'}`])).values()]

  return [
    item('hardware (CPU, RAM, GPU VRAM)', [
      `CPU: ${cpu.manufacturer} ${cpu.brand}, ${cpu.cores} cores`,
      `RAM total: ${gb(mem.total)}`,
      gpus.length ? gpus.map((g) => `GPU: ${g.vendor} ${g.model}, VRAM ${g.vram ?? '?'} MB`).join('\n') : 'GPU: none detected',
    ].join('\n')),
    item('operating system and disks', [
      `${os.distro} ${os.release}, ${os.arch}, kernel ${os.kernel}`,
      ...disks.map((d) => `Disk ${d.mount}: ${gb(d.size)}`),
    ].join('\n')),
    item('installed tool versions', tools.join('\n')),
    item('Ollama models', models ? models.join('\n') || 'Ollama is running with no models' : 'Ollama is not running on this machine'),
    item('cloned projects (path and branch)', projects.join('\n') || 'none found in MACHINE_PROJECT_DIRS'),
    ...(listening.length ? [item('ports in use', listening.join('\n'))] : []),
  ]
}
