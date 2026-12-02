import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import esbuild from 'esbuild'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.join(__dirname, '..')
const tempBundle = path.join(__dirname, '.test-auto-checkin-settlement.mjs')

await esbuild.build({
  stdin: {
    contents: `
      export { claimQoderDailyCheckin } from './vendor/channel-pack/src/qoder-credits.ts'
      export { QODER } from './vendor/channel-pack/src/qoder-product.ts'
      export { triggerWorkBuddyIntlDailyActive } from './vendor/channel-pack/src/buddy-credits.ts'
      export { WORKBUDDY } from './vendor/channel-pack/src/product.ts'
      export { computeClaimSummary, collectClaimResults } from './vendor/channel-pack/src/channel-pack-rpc.ts'
      export { createAutoCheckin, describeChannel, describeRun } from './vendor/channel-pack/src/auto-checkin.ts'
    `,
    resolveDir: rootDir,
    sourcefile: 'settlement-entry.ts',
    loader: 'ts',
  },
  bundle: true,
  packages: 'external',
  outfile: tempBundle,
  format: 'esm',
  platform: 'node',
})

let mod
try {
  mod = await import(pathToFileURL(tempBundle).href)
} finally {
  try { fs.unlinkSync(tempBundle) } catch {}
}

const {
  claimQoderDailyCheckin, QODER,
  triggerWorkBuddyIntlDailyActive, WORKBUDDY,
  computeClaimSummary, collectClaimResults,
  createAutoCheckin,
} = mod

const utc8 = (date, hour) => Date.parse(`${date}T00:00:00+08:00`) + hour * 3_600_000

// 1. Qoder no-campaign before 10:00 vs at/after 10:00
{
  const qoderCred = { access_token: 'fixture-qoder-token', user_id: 'q1' }
  const noCampaignFetch = async (url) => {
    const pathname = new URL(String(url)).pathname
    if (pathname.endsWith('/campaigns')) {
      return Response.json({ showCampaign: false, claimable: false, campaigns: [] })
    }
    return Response.json({
      displayMode: 'qoder',
      qoderUsage: { userType: 'personal_standard', userQuota: { total: 0, used: 0, remaining: 0 }, addOnQuota: { total: 100, used: 100, remaining: 0 } },
    })
  }
  const preRefresh = await claimQoderDailyCheckin(qoderCred, QODER, noCampaignFetch, utc8('2026-12-02', 9))
  assert.equal(preRefresh.kind, 'inactive')
  assert.equal(preRefresh.coversToday, false)
  const preSummary = computeClaimSummary([preRefresh])
  assert.equal(preSummary.inactive, 1)
  assert.equal(preSummary.coversToday, 0)

  const postRefresh = await claimQoderDailyCheckin(qoderCred, QODER, noCampaignFetch, utc8('2026-12-02', 10))
  assert.equal(postRefresh.kind, 'inactive')
  assert.equal(postRefresh.coversToday, undefined)
  const postSummary = computeClaimSummary([postRefresh])
  assert.equal(postSummary.inactive, 1)
  assert.equal(postSummary.coversToday, 1)

  const riskFetch = async (url) => {
    if (String(url).includes('/campaigns')) {
      return Response.json({
        showCampaign: true,
        claimable: false,
        campaigns: [{ campaignId: 'c1', actionType: 'CLAIM_BENEFIT', unavailableReason: 'RISK_BLOCKED' }],
      })
    }
    return Response.json({})
  }
  const blocked = await claimQoderDailyCheckin(qoderCred, QODER, riskFetch, utc8('2026-12-02', 11))
  assert.equal(blocked.kind, 'failed')
  assert.equal(blocked.nonRetryable, true)
  console.log('ok  Qoder pre/post-10:00 inactive coverage & RISK_BLOCKED nonRetryable')
}

// 2. WorkBuddy Intl 403/11140 vs 429 retryability + collectClaimResults logging
{
  const wbCred = { access_token: 'fixture-wb-token', user_id: 'w1', domain: 'www.workbuddy.ai' }
  const blockedOutcome = await triggerWorkBuddyIntlDailyActive(wbCred, WORKBUDDY, async (url) => {
    if (String(url).includes('/v3/config')) return Response.json({ code: 0, data: { models: [{ id: 'auto' }] } })
    return Response.json({ code: 11140, msg: 'request illegal', displayMsg: { zh: '账号存在异常行为，已被限制使用' } }, { status: 403 })
  })
  assert.equal(blockedOutcome.kind, 'failed')
  assert.equal(blockedOutcome.nonRetryable, true)

  const rateLimitedOutcome = await triggerWorkBuddyIntlDailyActive(wbCred, WORKBUDDY, async (url) => {
    if (String(url).includes('/v3/config')) return Response.json({ code: 0, data: { models: [{ id: 'auto' }] } })
    return Response.json({ code: 429, msg: 'rate limited' }, { status: 429 })
  })
  assert.equal(rateLimitedOutcome.kind, 'failed')
  assert.equal(rateLimitedOutcome.nonRetryable, undefined)

  const summary = computeClaimSummary([blockedOutcome, blockedOutcome])
  assert.equal(summary.failed, 2)
  assert.equal(summary.nonRetryableFailed, 2)

  const warns = []
  await collectClaimResults(
    [{ id: 'workbuddy-test', provider: 'workbuddy', nickname: 'tester', credentialRef: 'REF_WB', enabled: true, refreshable: false, createdAt: 1 }],
    WORKBUDDY,
    {
      resolve: async () => ({ value: JSON.stringify(wbCred) }),
      claim: async () => blockedOutcome,
      precheckStatus: false,
      warn: msg => warns.push(msg),
    },
  )
  assert.ok(warns.some(w => w.includes('workbuddy') && w.includes('11140')), `expected per-account failure warn, got: ${JSON.stringify(warns)}`)
  console.log('ok  WorkBuddy 11140 nonRetryable vs 429 retryable + per-account warning logged')
}

// 3. Integrated AutoCheckin settlement across Buddy + Qoder + WorkBuddy + Raccoon
{
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ofm-checkin-settle-'))
  try {
    let saved = {
      enabled: true, lastDate: '', lastResult: '', lastAt: 0, channels: [], dismissedRunAt: 0,
    }
    const checkin = createAutoCheckin({
      store: { load: () => saved, save: async next => { saved = next } },
      now: () => utc8('2026-12-02', 11),
      listProviderIds: async () => ['buddy', 'qoder', 'raccoon', 'workbuddy'],
      claim: async (provider) => {
        if (provider === 'raccoon') return { ok: false, error: { code: 'bad-request', message: 'Raccoon Work 不支持每日签到' } }
        if (provider === 'buddy') {
          return { ok: true, value: { results: [], summary: { claimed: 1, totalCredit: 100, totalByUnit: { credit: 100, token: 0 }, alreadyClaimed: 0, inactive: 0, failed: 0, coversToday: 1 } } }
        }
        if (provider === 'qoder') {
          return { ok: true, value: { results: [], summary: computeClaimSummary([{ kind: 'inactive', message: '当前没有可领取的活动' }, { kind: 'inactive', message: '当前没有可领取的活动' }]) } }
        }
        return {
          ok: true,
          value: {
            results: [],
            summary: computeClaimSummary(Array.from({ length: 6 }, () => ({ kind: 'failed', code: 403, message: '11140', nonRetryable: true }))),
          },
        }
      },
      delayMs: 0,
      tickMs: 0,
      schedule: fn => { fn(); return { cancel() {} } },
      warn() {},
    })
    checkin.start()
    await new Promise(resolve => setImmediate(resolve))
    const state = checkin.state()
    assert.equal(state.ranToday, true)
    assert.equal(state.lastDate, '2026-12-02')
    assert.match(state.lastResult, /3 个渠道：1 个账号领取成功（\+100积分），2 个未开启，6 个失败（含 6 个受限），1 个渠道不支持签到/)
    assert.equal(state.channels.find(c => c.provider === 'workbuddy').text, '6 个受限失败')
    assert.equal(state.channels.find(c => c.provider === 'qoder').text, '2 个未开启')
    checkin.stop()
    console.log('ok  Integrated AutoCheckin settles settled-inactive Qoder + 11140 WorkBuddy into ranToday')
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
}
