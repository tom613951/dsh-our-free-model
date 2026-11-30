import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { registerHooks } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'

const repoRoot = fileURLToPath(new URL('..', import.meta.url))
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ofm-codearts-sse502-'))
process.env.DSH_CODEARTS_CACHE_DIR = scratch
process.env.DSH_CHANNEL_PACK_STATE_DIR = scratch
process.env.DSH_HOME = scratch
process.env.DSH_OPENAI_GATEWAY_ENABLED = '0'

const kernel = pathToFileURL(path.join(repoRoot, 'scripts/lib/channel-pack-kernel.mjs')).href
const llmKernel = `data:text/javascript,${encodeURIComponent(`
export * from ${JSON.stringify(kernel)}
export class LlmError extends Error {
  constructor(message, code, options) { super(message, options); this.code = code; this.status = options?.status }
}
export function isContextWindowExceededError(detail) {
  return typeof detail === 'string' && /(?:maximum|max)\\s+context\\s+(?:length|window)|context_length_exceeded/i.test(detail)
}
export function isQuotaExceededError(detail) {
  return typeof detail === 'string' && /insufficient[\\s_-]+(?:quota|balance|credits?)/i.test(detail)
}
let nextMessage = 0
export function createUserMessage(value) { return { id: 'fixture-message-' + ++nextMessage, ...value } }
`)}`

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@deepseek-ai/dsh-llm') return { url: llmKernel, shortCircuit: true }
    if (specifier.startsWith('@deepseek-ai/')) return { url: kernel, shortCircuit: true }
    if (context.parentURL?.includes('/vendor/channel-pack/src/') && specifier.endsWith('.js')) {
      const tsCandidate = new URL(specifier.replace(/\.js$/, '.ts'), context.parentURL)
      if (fs.existsSync(new URL(tsCandidate))) return { url: tsCandidate.href, shortCircuit: true }
    }
    return nextResolve(specifier, context)
  },
  load(url, context, nextLoad) {
    if (url.endsWith('.ts') && url.includes('/vendor/channel-pack/src/')) {
      const source = fs.readFileSync(new URL(url), 'utf8')
      const out = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 },
        fileName: url,
      })
      return { format: 'module', source: out.outputText, shortCircuit: true }
    }
    return nextLoad(url, context)
  },
})

const validCredential = {
  access_key_id: 'AK_TEST',
  secret_access_key: 'SK_TEST',
  security_token: 'ST_TEST',
  expires_at: new Date(Date.now() + 3_600_000).toISOString(),
}

async function collectAll(iter) {
  const out = []
  for await (const chunk of iter) out.push(chunk)
  return out
}

const dispose = []

try {
  const { LlmError, QUOTA_EXCEEDED_CODE, CONTEXT_WINDOW_EXCEEDED_CODE } = await import('@deepseek-ai/dsh-llm')
  const { ChannelNetworkError } = await import(
    pathToFileURL(path.join(repoRoot, 'vendor/channel-pack/src/channel-fetch.ts')).href
  )
  const { CodeArtsAdapter, classifyCodeArtsSseError } = await import(
    pathToFileURL(path.join(repoRoot, 'vendor/channel-pack/src/llm-adapter.ts')).href
  )

  // 1. Unit assertions on classifyCodeArtsSseError
  const cw502Html = '<html>\r\n<head><title>502 Bad Gateway</title></head>\r\n<body>\r\n<center><h1>502 Bad Gateway</h1></center>\r\n<hr><center>CW</center>\r\n</body>\r\n</html>\r\n'
  {
    const c = classifyCodeArtsSseError('InferHub.ModelArts.502', cw502Html)
    assert.equal(c.kind, 'server')
    assert.equal(c.code, 'SERVER')
    assert.equal(c.status, 502)
    assert.ok(c.message.includes('InferHub.ModelArts.502'))
    assert.ok(c.message.includes('502 Bad Gateway'))
    assert.ok(c.message.includes('CW'))
  }
  {
    const c = classifyCodeArtsSseError('504', '<html><title>504 Gateway Time-out</title><center>nginx</center></html>')
    assert.equal(c.kind, 'server')
    assert.equal(c.code, 'SERVER')
    assert.equal(c.status, 504)
  }
  {
    const c = classifyCodeArtsSseError('APIG.0203', 'Backend timeout')
    assert.equal(c.kind, 'server')
    assert.equal(c.code, 'SERVER')
    assert.equal(c.status, 504)
  }
  {
    const c = classifyCodeArtsSseError('InferHub.4291.200', 'insufficient quota')
    assert.equal(c.kind, 'quota')
    assert.equal(c.code, QUOTA_EXCEEDED_CODE)
  }
  {
    const c = classifyCodeArtsSseError('InferHub.ModelArts.81111.429', 'TPM rate limit')
    assert.equal(c.kind, 'queue')
  }
  {
    const c = classifyCodeArtsSseError('InferHub.4004.200', 'benefit not found')
    assert.equal(c.kind, 'benefit-not-found')
  }
  {
    const c = classifyCodeArtsSseError('InferHub.4000', 'maximum context length exceeded')
    assert.equal(c.kind, 'context-exceeded')
    assert.equal(c.code, CONTEXT_WINDOW_EXCEEDED_CODE)
  }
  {
    const c = classifyCodeArtsSseError('APIG.0602', 'Invalid token')
    assert.equal(c.kind, 'auth')
    assert.equal(c.code, 'AUTH')
  }
  {
    const c = classifyCodeArtsSseError('InferHub.0001.400', 'invalid parameter model_id')
    assert.equal(c.kind, 'invalid-request')
    assert.equal(c.code, 'INVALID_REQUEST')
  }
  {
    const c = classifyCodeArtsSseError('InferHub.ModelArts.502.200', 'gateway hiccup')
    assert.equal(c.kind, 'server')
    assert.equal(c.code, 'SERVER')
    assert.equal(c.status, 502)
  }
  {
    const c = classifyCodeArtsSseError('APIG.0502', 'edge error')
    assert.equal(c.kind, 'server')
    assert.equal(c.code, 'SERVER')
    assert.equal(c.status, 502)
  }
  {
    const c = classifyCodeArtsSseError('ModelArts.5001', 'internal error')
    assert.equal(c.kind, 'server')
    assert.equal(c.code, 'SERVER')
    assert.equal(c.status, 500)
  }
  {
    const c = classifyCodeArtsSseError('InferHub.ModelArts.5100', 'unexpected backend failure')
    assert.equal(c.kind, 'server')
    assert.equal(c.code, 'SERVER')
    assert.equal(c.status, 500)
  }
  {
    const c = classifyCodeArtsSseError('ModelArts.4001', 'invalid request parameter server error / 重置参数错误')
    assert.equal(c.kind, 'invalid-request')
    assert.equal(c.code, 'INVALID_REQUEST')
  }

  // 2. End-to-end CodeArtsAdapter.stream() with HTTP 200 SSE CW 502 HTML -> SERVER (status 502)
  {
    const adapter = new CodeArtsAdapter({
      credentialRef: 'CODEARTS_TEST',
      resolveCredential: async () => validCredential,
      refresh: async () => {},
      fetchImpl: async () => new Response(
        `data: ${JSON.stringify({ error_code: 'InferHub.ModelArts.502', error_msg: cw502Html })}\n\n`,
        { status: 200, headers: { 'content-type': 'text/event-stream' } },
      ),
    })

    await assert.rejects(
      () => collectAll(adapter.stream({ provider: 'codearts', model: 'deepseek-v4.1-flash-1017', messages: [{ role: 'user', content: 'hi' }] })),
      (err) => {
        assert.equal(err.code, 'SERVER', 'CW 502 inside HTTP 200 SSE must classify as retryable SERVER')
        assert.equal(err.status, 502)
        assert.ok(err.message.includes('502 Bad Gateway'))
        assert.ok(err.message.includes('CW'))
        return true
      },
    )
  }

  // 3. HTTP 200 SSE OpenAI-style data.error (with choices: [] or string error) + no trailing newline still handled cleanly as SERVER
  {
    const adapter = new CodeArtsAdapter({
      credentialRef: 'CODEARTS_TEST',
      resolveCredential: async () => validCredential,
      refresh: async () => {},
      fetchImpl: async () => new Response(
        `data: ${JSON.stringify({ choices: [], error: { status: 502, message: cw502Html } })}`,
        { status: 200, headers: { 'content-type': 'text/event-stream' } },
      ),
    })

    await assert.rejects(
      () => collectAll(adapter.stream({ provider: 'codearts', model: 'deepseek-v4.1-flash-1017', messages: [{ role: 'user', content: 'hi' }] })),
      (err) => err instanceof LlmError && err.code === 'SERVER' && err.status === 502,
    )
  }
  {
    const adapter = new CodeArtsAdapter({
      credentialRef: 'CODEARTS_TEST',
      resolveCredential: async () => validCredential,
      refresh: async () => {},
      fetchImpl: async () => new Response(
        `data: ${JSON.stringify({ error: cw502Html })}`,
        { status: 200, headers: { 'content-type': 'text/event-stream' } },
      ),
    })

    await assert.rejects(
      () => collectAll(adapter.stream({ provider: 'codearts', model: 'deepseek-v4.1-flash-1017', messages: [{ role: 'user', content: 'hi' }] })),
      (err) => err instanceof LlmError && err.code === 'SERVER' && err.status === 502,
    )
  }

  // 4. fetchImpl rejecting with TypeError / ChannelNetworkError / TimeoutError / cause errno -> wrapped as LlmError TRANSPORT or TIMEOUT
  for (const [label, factory, expectedCode] of [
    ['TypeError(fetch failed)', () => new TypeError('fetch failed'), 'TRANSPORT'],
    ['ChannelNetworkError(TRANSPORT)', () => { const e = new ChannelNetworkError('渠道网络请求失败'); e.code = 'TRANSPORT'; return e }, 'TRANSPORT'],
    ['ChannelNetworkError(TIMEOUT)', () => { const e = new ChannelNetworkError('渠道网络请求失败；ETIMEDOUT'); e.code = 'TIMEOUT'; return e }, 'TIMEOUT'],
    ['DOMException(TimeoutError)', () => new DOMException('The operation timed out', 'TimeoutError'), 'TIMEOUT'],
    ['DOMException(non-caller AbortError)', () => new DOMException('Request aborted upstream', 'AbortError'), 'TRANSPORT'],
    ['cause errno ECONNREFUSED', () => new Error('connect layer failed', { cause: Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }) }), 'TRANSPORT'],
    ['cause errno ETIMEDOUT', () => new Error('connect layer timed out', { cause: Object.assign(new Error('connect ETIMEDOUT'), { code: 'ETIMEDOUT' }) }), 'TIMEOUT'],
  ]) {
    const adapter = new CodeArtsAdapter({
      credentialRef: 'CODEARTS_TEST',
      resolveCredential: async () => validCredential,
      refresh: async () => {},
      fetchImpl: async () => { throw factory() },
    })

    await assert.rejects(
      () => collectAll(adapter.stream({ provider: 'codearts', model: 'deepseek-v4.1-flash-1017', messages: [{ role: 'user', content: 'hi' }] })),
      (err) => {
        assert.ok(err instanceof LlmError, `${label} must be wrapped as LlmError`)
        assert.equal(err.code, expectedCode, `${label} must classify as ${expectedCode}`)
        return true
      },
    )
  }

  // 5. True client 400 SSE error remains non-retryable INVALID_REQUEST
  {
    const adapter = new CodeArtsAdapter({
      credentialRef: 'CODEARTS_TEST',
      resolveCredential: async () => validCredential,
      refresh: async () => {},
      fetchImpl: async () => new Response(
        `data: ${JSON.stringify({ error_code: 'InferHub.0001.400', error_msg: 'Missing reasoning_content field' })}\n\n`,
        { status: 200, headers: { 'content-type': 'text/event-stream' } },
      ),
    })

    await assert.rejects(
      () => collectAll(adapter.stream({ provider: 'codearts', model: 'deepseek-v4.1-flash-1017', messages: [{ role: 'user', content: 'hi' }] })),
      (err) => err.code === 'INVALID_REQUEST' && err.message.includes('InferHub.0001.400'),
    )
  }

  // 6. Bundled pack.js end-to-end verification (must mirror source behavior)
  {
    const adapters = new Map()
    const services = {
      profileContext: { home: scratch },
      credentials: {
        resolve: async (ref) => ref.endsWith('CODEARTS_ACCOUNT_TEST') ? { value: JSON.stringify(validCredential) } : undefined,
        describe: async () => undefined,
        set: async () => {},
        unset: async () => {},
      },
      llm: {
        registerAdapter(providers, adapter) {
          for (const provider of providers) adapters.set(provider, adapter)
        },
        listProviders: () => [...adapters.keys()].map((id) => ({ id })),
      },
      connection: { fetch: { register() {} } },
    }
    const ctx = {
      ...services,
      logger: { info() {}, warn() {}, error() {} },
      get: (name) => services[name],
      provide(name, service) { services[name] = service; this[name] = service },
      effect(cb) { const cleanup = cb(); if (typeof cleanup === 'function') dispose.push(cleanup) },
      inject(names, cb) { if (names.every((n) => services[n] !== undefined)) cb(this) },
      emit() {},
    }

    const packPath = path.join(repoRoot, 'vendor/channel-pack/pack.js')
    const packText = fs.readFileSync(packPath, 'utf8')
    assert.equal(packText.includes('classifyCodeArtsSseError'), true, 'pack.js must include classifyCodeArtsSseError')

    const pack = await import(pathToFileURL(packPath).href)
    pack.apply(ctx, { disableOpencode: true })
    await new Promise((resolve) => setImmediate(resolve))
    const pool = ctx.accountPool
    await pool.addAccount({
      id: 'codearts-test-1',
      provider: 'codearts',
      nickname: 'test',
      credentialRef: 'CODEARTS_ACCOUNT_TEST',
      enabled: true,
      refreshable: false,
      createdAt: 1,
    })
    const codeartsAdapter = adapters.get('codearts')
    assert.ok(codeartsAdapter)
    codeartsAdapter.fetchImpl = async () => new Response(
      `data: ${JSON.stringify({ error_code: 'InferHub.ModelArts.502', error_msg: cw502Html })}\n\n`,
      { status: 200, headers: { 'content-type': 'text/event-stream' } },
    )

    await assert.rejects(
      () => collectAll(codeartsAdapter.stream({ provider: 'codearts', model: 'deepseek-v4.1-flash-1017', messages: [{ role: 'user', content: 'hi' }] })),
      (err) => err instanceof LlmError && err.code === 'SERVER' && err.status === 502 && err.message.includes('502 Bad Gateway'),
    )

    codeartsAdapter.fetchImpl = async () => {
      const e = new ChannelNetworkError('渠道网络请求失败；ETIMEDOUT')
      e.code = 'TIMEOUT'
      throw e
    }
    await assert.rejects(
      () => collectAll(codeartsAdapter.stream({ provider: 'codearts', model: 'deepseek-v4.1-flash-1017', messages: [{ role: 'user', content: 'hi' }] })),
      (err) => err instanceof LlmError && err.code === 'TIMEOUT',
    )
  }

  console.log('ALL CODEARTS SSE 502 CLASSIFICATION CHECKS PASSED!')
} finally {
  for (const cleanup of dispose.reverse()) await cleanup()
  hooks.deregister()
  fs.rmSync(scratch, { recursive: true, force: true })
}
