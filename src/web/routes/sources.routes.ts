import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { requireControlToken } from '../auth.js'
import {
  createSource,
  deleteSource,
  listConfiguredSources,
  updateSource,
} from '../../knowledge/repository.js'

const createSourceSchema = z.object({
  name: z.string().min(1).max(120),
  type: z.enum(['rss', 'scrape', 'system', 'github', 'env']).default('rss'),
  url: z.string().url().optional(),
  config: z.record(z.string(), z.unknown()).default({}),
  is_active: z.boolean().default(true),
})

const updateSourceSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  type: z.enum(['rss', 'scrape', 'system', 'github', 'env']).optional(),
  url: z.string().url().optional(),
  config: z.record(z.string(), z.unknown()).optional(),
  is_active: z.boolean().optional(),
})

function uniqueNameError(err: unknown): boolean {
  return err instanceof Error && 'code' in err && (err as { code?: string }).code === 'SQLITE_CONSTRAINT_UNIQUE'
}

export async function sourcesRoutes(app: FastifyInstance) {
  app.get('/sources', async (_req, reply) => {
    return reply.send({ sources: listConfiguredSources() })
  })

  app.post('/sources', { preHandler: requireControlToken }, async (req, reply) => {
    const parsed = createSourceSchema.safeParse(req.body)
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.message })
    }

    try {
      const id = createSource(parsed.data)
      return reply.status(201).send({ id })
    } catch (err) {
      if (uniqueNameError(err)) return reply.status(409).send({ error: 'Já existe uma fonte com esse nome' })
      throw err
    }
  })

  app.patch('/sources/:id', { preHandler: requireControlToken }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const numericId = Number(id)
    if (!Number.isInteger(numericId) || numericId <= 0) {
      return reply.status(400).send({ error: 'id must be a positive integer' })
    }

    const parsed = updateSourceSchema.safeParse(req.body)
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.message })
    }

    try {
      if (!updateSource(numericId, parsed.data)) {
        return reply.status(404).send({ error: `Fonte #${id} não encontrada` })
      }
    } catch (err) {
      if (uniqueNameError(err)) return reply.status(409).send({ error: 'Já existe uma fonte com esse nome' })
      throw err
    }
    return reply.send({ updated: true })
  })

  app.delete('/sources/:id', { preHandler: requireControlToken }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const numericId = Number(id)
    if (!Number.isInteger(numericId) || numericId <= 0) {
      return reply.status(400).send({ error: 'id must be a positive integer' })
    }

    if (!deleteSource(numericId)) {
      return reply.status(404).send({ error: `Fonte #${id} não encontrada` })
    }
    return reply.send({ deleted: true })
  })
}
