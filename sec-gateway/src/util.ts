import crypto from 'node:crypto'

export const rid = () => crypto.randomUUID()
export const sha256 = (value: string) => crypto.createHash('sha256').update(value).digest('hex')

export function newApiKey(): { plain: string; hash: string; prefix: string } {
  const plain = 'sk_' + crypto.randomBytes(24).toString('hex')
  return { plain, hash: sha256(plain), prefix: plain.slice(0, 10) }
}

// 支持精确名或前缀通配（结尾 *）
export function matchAllow(name: string, allow: string[]): boolean {
  return allow.some((p) => {
    if (p.endsWith('*')) return name.startsWith(p.slice(0, -1))
    return name === p
  })
}
