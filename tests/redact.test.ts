import { randomBytes } from 'crypto'
import { describe, expect, it } from 'vitest'
import { redactSecrets } from '../src/security/redact.js'

// Invented values only. Vendor-shaped ones are built at runtime so that secret scanners do not flag this file.
const fake = (prefix: string) => prefix + 'x1'.repeat(12)

describe('redactSecrets', () => {
  it.each([
    ['postgres://app:hunter2@db.internal:5432/shop', 'postgres://***@db.internal:5432/shop'],
    ['postgres://app:p@ss@db.internal/shop', 'postgres://***@db.internal/shop'],
    ['postgres://app:p/a?s#s@db.internal/shop', 'postgres://***@db.internal/shop'],
    ['postgres://app:12345/abc@db.internal/shop', 'postgres://***@db.internal/shop'],
    ['redis://:hunt/er2@cache:6379/0', 'redis://***@cache:6379/0'],
    ['use redis://:hunter2@cache:6379/0 here', 'use redis://***@cache:6379/0 here'],
    ['app:hunter2@tcp(db:3306)/shop', '***@tcp(db:3306)/shop'],
    ['Server=db;User Id=app;Password=hunt,er2&x y;Encrypt=true', 'Server=db;User Id=app;Password=***;Encrypt=true'],
    ['Server=db;Password=hunt,er2&x', 'Server=db;Password=***'],
    ['DB_PASS=hunter2', 'DB_PASS=***'],
    ['<add key="Password" value="hunter2"/>', '<add key="Password" value=***'],
    ['machine x login ana password hunter2', 'machine x login ana password ***'],
    ['use password: `hunter2` here', 'use password: *** here'],
    ['**Password:** `hunter2`', '**Password:** ***'],
    ['- `DB_PASSWORD`: hunter2', '- `DB_PASSWORD`: ***'],
    ['export API_KEY_PROD="hunter2"', 'export API_KEY_PROD=***'],
    ['os.environ["DB_PASSWORD"] = "hunter2"', 'os.environ["DB_PASSWORD"] = ***'],
    ['| DB_PASSWORD | hunter2 |', '| DB_PASSWORD | *** |'],
    ['| `API_TOKEN` | `hunter2` | x |', '| `API_TOKEN` | *** | x |'],
    ['DB_SENHA=hunt,er2&x`}y', 'DB_SENHA=***'],
    ['DB_PASSWORD=*hunter2', 'DB_PASSWORD=***'],
    ['secret_key_base: hunter2', 'secret_key_base: ***'],
    ['_auth=hunter2', '_auth=***'],
    ['{"auths":{"ghcr.io":{"auth":"aHVudGVyMg=="}}}', '{"auths":{"ghcr.io":{"auth":***}}}'],
    ['- name: DB_PASSWORD\n  value: hunter2\n- name: X', '- name: DB_PASSWORD\n  value: ***\n- name: X'],
    ['{"name":"DB_PASSWORD","value":"hunter2"}', '{"name":"DB_PASSWORD","value":***}'],
    ['password: |\n  hunter2\nuser: x', 'password: |\n  ***\nuser: x'],
    ['password := "hunter2"', 'password := ***'],
    ["'password' => 'hunter2',", "'password' => ***,"],
    ['<password>hunter2</password>', '<password>***</password>'],
    ['ENV DB_PASSWORD hunter2', 'ENV DB_PASSWORD ***'],
    ['deploy --token \'hunter2\' --secret-key hunter2 -v', 'deploy --token *** --secret-key *** -v'],
    ['curl -s -u ana:hunter2 https://x.dev', 'curl -s -u *** https://x.dev'],
    ['mysql -u root -phunter2 shop', 'mysql -u root -p*** shop'],
    ['docker login -u a -p hunter2 ghcr.io', 'docker login -u a -p *** ghcr.io'],
    ['Cookie: sid=hunter2; x=1', 'Cookie: ***'],
    [`https://api.telegram.org/bot123456789:${'Ab1-'.repeat(8)}xyz/getMe`, 'https://api.telegram.org/bot***/getMe'],
    ['host=db user=app password=hunter2 dbname=shop', 'host=db user=app password=*** dbname=shop'],
    ['https://api.example.com/v1?access_token=hunter2&page=2', 'https://api.example.com/v1?access_token=***&page=2'],
    ['https://api.example.com/v1?key=hunter2', 'https://api.example.com/v1?key=***'],
    ['{"user":"app","password":"hunt\\"er 2"}', '{"user":"app","password":***}'],
    ['{\\"password\\":\\"hunter2\\"}', '{\\"password\\":***}'],
    ['redis-server --requirepass hunter2 --port 1', 'redis-server --requirepass *** --port 1'],
    ['psql --password hunter2', 'psql --password ***'],
    ['//registry.npmjs.org/:_authToken=hunter2', '//registry.npmjs.org/:_authToken=***'],
    ['https://hooks.slack.com/services/T0/B0/hunter2', 'https://hooks.slack.com/services/***'],
    ['Authorization: Token hunter2', 'Authorization: ***'],
    ['headers: authorization=Bearer%20hunter2abc,x=1', 'headers: authorization=***,x=1'],
    ['curl -H "X: Bearer hunter2abc"', 'curl -H "X: Bearer ***"'],
  ])('masks the credential and keeps the rest: %s', (input, expected) => {
    expect(redactSecrets(input)).toBe(expected)
  })

  it.each([
    fake('ghp_'), fake('sk-'), `AKIA${'ABCDEFGH'.repeat(2)}`, fake('hvs.'), fake('glrt-'), fake('pypi-'), fake('gsk_'), fake('xapp-'), `${fake('eyJhbGciOi')}.${fake('eyJzdWIi')}.sig`,
    `123456789:${'Ab1-'.repeat(8)}xyz`,
  ])('masks a known token inside a sentence: %s', (token) => {
    expect(redactSecrets(`o token ${token} expirou`)).toBe('o token *** expirou')
  })

  it('masks random base64 keys, with or without slashes', () => {
    const leaked = Array.from({ length: 2000 }, () => randomBytes(32).toString('base64'))
      .filter((key) => redactSecrets(`chave ${key} fim`).includes(key))
    expect(leaked.length).toBeLessThan(5)
  })

  it('masks a private key even when the end is missing', () => {
    expect(redactSecrets(`-----BEGIN ${'RSA'} PRIVATE KEY-----\nabc\ndef`)).toBe('***')
    expect(redactSecrets(`-----BEGIN ${'PGP'} PRIVATE KEY BLOCK-----\nabc\n-----END PGP PRIVATE KEY BLOCK-----\nok`)).toBe('***\nok')
  })

  it.each([
    'C:\\Users\\dev\\node_modules\\@scope\\bin;D:\\x',
    'nginx:1.25@sha256:0123abcd',
    'npm:react@18.2.0',
    'mailto:admin@example.com',
    'http://127.0.0.1:3000/@fs/src/main.ts',
    'http://localhost:11434/v1',
    'https://github.com/juninmd/pac-memory/blob/2f7c98980ed341b08ce95af01d51553b7d1249b6/docs/ARCHITECTURE.md?raw=true',
    'git@github.com:juninmd/pac-memory.git',
    'id 550e8400-e29b-41d4-a716-446655440000',
    'apps/desktop/src/renderer/src/components/Sonido2Bridge/index.tsx',
    'hasDegenerateRepetitionAcrossUnitsOfUpTo6Words',
    'Basic configuration and token budget',
    'a senha fica no cofre',
    '| `GITHUB_TOKEN` | Token da API do GitHub | opcional |',
    'ERR_INVALID_TOKEN: unexpected end of input',
    'type User = { password: string; token?: undefined }',
    'if (password === confirm) return',
    'sk-loading-spinner-container-v2',
    'tests: 91 passed, bypass the cache',
  ])('leaves ordinary text alone: %s', (value) => {
    expect(redactSecrets(value)).toBe(value)
  })

  it.each([
    'a'.repeat(60_000), 'a:'.repeat(30_000), 'http://'.repeat(8_000), `http://${'a:'.repeat(30_000)}`,
    'password'.repeat(7_000), '-----BEGIN PRIVATE KEY-----'.repeat(2_000), 'eyJ' + 'a'.repeat(60_000), '--a'.repeat(20_000),
    '"'.repeat(60_000), 'password="' + '\\'.repeat(60_000), 'x '.repeat(30_000), 'A1b/'.repeat(15_000),
    'password: |\n'.repeat(5_000), 'curl '.repeat(12_000), 'mysql '.repeat(10_000), 'name: '.repeat(10_000), 'cookie:'.repeat(8_000),
  ])('stays fast on hostile text (case %#)', (text) => {
    const start = performance.now()
    redactSecrets(text)
    expect(performance.now() - start).toBeLessThan(1500)
  })
})
