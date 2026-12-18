import type { FastifyReply, FastifyRequest } from 'fastify'
import { createHash, timingSafeEqual } from 'crypto'
import { cfg } from '../shared/config.js'

function tokensMatch(candidate: string): boolean {
  if (!candidate) return false
  // Hash both sides so timingSafeEqual never leaks the token length.
  const left = createHash('sha256').update(candidate).digest()
  const right = createHash('sha256').update(cfg.controlApiToken).digest()
  return timingSafeEqual(left, right)
}

export async function requireControlToken(req: FastifyRequest, reply: FastifyReply) {
  const header = req.headers.authorization
  const bearer = header?.startsWith('Bearer ') ? header.slice('Bearer '.length).trim() : ''
  const explicit = typeof req.headers['x-pac-memory-token'] === 'string'
    ? req.headers['x-pac-memory-token']
    : ''

  if (tokensMatch(bearer) || tokensMatch(explicit)) {
    return
  }

  return reply.status(401).send({ error: 'missing or invalid control token' })
}
