import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { delimiter, join, resolve } from 'node:path'
import { existsSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { after, before, test } from 'node:test'

const baseUrl = 'http://127.0.0.1:4173/'
const supabaseUrl = 'https://e2e-project.supabase.co'
const testUserId = '00000000-0000-4000-8000-000000000001'
const testEmail = 'e2e@example.test'

function findNpxModulesRoot() {
  for (const entry of process.env.PATH.split(delimiter)) {
    const root = resolve(entry, '..')
    if (
      entry.endsWith(join('node_modules', '.bin')) &&
      existsSync(join(root, 'playwright', 'index.mjs')) &&
      existsSync(join(root, '@axe-core', 'playwright', 'dist', 'index.mjs'))
    ) {
      return root
    }
  }
  throw new Error('无法定位 npm exec 临时安装的 Playwright/axe-core 测试包。')
}

const modulesRoot = findNpxModulesRoot()
const { chromium } = await import(pathToFileURL(join(modulesRoot, 'playwright', 'index.mjs')).href)
const { AxeBuilder } = await import(pathToFileURL(join(
  modulesRoot, '@axe-core', 'playwright', 'dist', 'index.mjs',
)).href)

let server
let browser
let serverOutput = ''

async function waitForServer() {
  const deadline = Date.now() + 30_000
  while (Date.now() < deadline) {
    if (server.exitCode !== null) {
      throw new Error('Vite 测试服务器提前退出：' + serverOutput)
    }
    try {
      const response = await fetch(baseUrl)
      if (response.ok) return
    } catch {
      // Vite is still starting.
    }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 250))
  }
  throw new Error('等待本地 Vite 测试服务器超时：' + serverOutput)
}

before(async () => {
  server = spawn(process.execPath, [
    'node_modules/vite/bin/vite.js',
    '--host', '127.0.0.1',
    '--port', '4173',
    '--strictPort',
    '--base', '/',
  ], {
    env: {
      ...process.env,
      VITE_SUPABASE_URL: supabaseUrl,
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_e2e_test_only',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  server.stdout.setEncoding('utf8')
  server.stderr.setEncoding('utf8')
  server.stdout.on('data', (chunk) => { serverOutput += chunk })
  server.stderr.on('data', (chunk) => { serverOutput += chunk })
  await waitForServer()
  browser = await chromium.launch({ headless: true })
})

after(async () => {
  await browser?.close()
  if (server && server.exitCode === null) {
    server.kill('SIGTERM')
    await new Promise((resolvePromise) => {
      const timeout = setTimeout(() => {
        server.kill('SIGKILL')
        resolvePromise()
      }, 3_000)
      server.once('exit', () => {
        clearTimeout(timeout)
        resolvePromise()
      })
    })
  }
})

async function createPage(viewport = { width: 1280, height: 900 }) {
  const context = await browser.newContext({ viewport })
  return { context, page: await context.newPage() }
}

async function createAuthenticatedPage(viewport = { width: 1280, height: 900 }, fixtureData = {}) {
  const { context, page } = await createPage(viewport)
  const now = Math.floor(Date.now() / 1000)
  const user = {
    id: testUserId,
    aud: 'authenticated',
    role: 'authenticated',
    email: testEmail,
    app_metadata: { provider: 'email', providers: ['email'] },
    user_metadata: {},
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }
  const corsHeaders = {
    'access-control-allow-origin': 'http://127.0.0.1:4173',
    'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS',
    'access-control-allow-headers': 'apikey,authorization,content-type,x-client-info,accept-profile,content-profile,prefer',
    'access-control-max-age': '86400',
  }

  // Complete a real Supabase Auth password flow against the local route mock.
  // The successful response is persisted by supabase-js and emits SIGNED_IN.
  await page.route(supabaseUrl + '/auth/v1/token**', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: corsHeaders, body: '' })
      return
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: corsHeaders,
      body: JSON.stringify({
        access_token: 'e2e-access-token',
        token_type: 'bearer',
        expires_in: 3600,
        expires_at: now + 3600,
        refresh_token: 'e2e-refresh-token',
        user,
      }),
    })
  })

  await page.route(supabaseUrl + '/rest/v1/**', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: corsHeaders, body: '' })
      return
    }

    const tableName = new URL(route.request().url()).pathname.split('/').pop()
    const rows = tableName === 'knowledge_folders'
      ? (fixtureData.folders ?? [])
      : tableName === 'knowledge_documents'
        ? (fixtureData.documents ?? [])
        : []
    const lastIndex = Math.max(rows.length - 1, 0)
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { ...corsHeaders, 'content-range': `0-${lastIndex}/*` },
      body: JSON.stringify(rows),
    })
  })
  await page.route(supabaseUrl + '/auth/v1/user**', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: corsHeaders, body: '' })
      return
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: corsHeaders,
      body: JSON.stringify(user),
    })
  })

  await page.goto(baseUrl)
  await page.getByLabel('邮箱地址').fill(testEmail)
  await page.getByLabel('登录密码').fill('e2e-test-password')
  await page.getByRole('button', { name: /进入个人空间/ }).click()
  if (viewport.width <= 760) {
    // The desktop sidebar is intentionally hidden on mobile; the app bar is
    // the visible navigation entry point at this breakpoint.
    await page.locator('.mobile-appbar').waitFor({ state: 'visible', timeout: 10_000 })
  } else {
    await page.getByRole('navigation', { name: '知识库导航' }).waitFor({ state: 'visible', timeout: 10_000 })
  }
  return { context, page }
}

function formatAxeViolations(violations) {
  return violations.map((violation) => {
    const nodes = violation.nodes.slice(0, 20).map((node) =>
      '  - ' + node.target.join(', ') + ': ' + node.failureSummary,
    )
    return [
      violation.id + ' (' + violation.impact + '): ' + violation.help,
      ...nodes,
    ].join('\n')
  }).join('\n')
}

test('landing page renders the login entry point and labelled credentials', async () => {
  const { context, page } = await createPage()
  try {
    await page.goto(baseUrl)
    assert.match(await page.title(), /知行/)
    await page.getByRole('heading', { name: '登录你的个人空间' }).waitFor()
    await page.getByLabel('邮箱地址').waitFor()
    await page.getByLabel('登录密码').waitFor()
    await page.getByRole('button', { name: /进入个人空间/ }).waitFor()
  } finally {
    await context.close()
  }
})

test('invalid login credentials are announced in an accessible alert', async () => {
  const { context, page } = await createPage()
  try {
    await page.route(supabaseUrl + '/auth/v1/token**', async (route) => {
      await route.fulfill({
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify({ code: 'invalid_credentials', msg: 'Invalid login credentials' }),
      })
    })
    await page.goto(baseUrl)
    await page.getByLabel('邮箱地址').fill(testEmail)
    await page.getByLabel('登录密码').fill('incorrect-password')
    await page.getByRole('button', { name: /进入个人空间/ }).click()
    await page.getByRole('alert').getByText('邮箱或密码不正确，请检查后重试。').waitFor()
  } finally {
    await context.close()
  }
})

test('keyboard navigation reaches both credential fields in order', async () => {
  const { context, page } = await createPage()
  try {
    await page.goto(baseUrl)
    await page.locator('.brand').focus()
    const focusOrder = []
    for (let index = 0; index < 8; index += 1) {
      await page.keyboard.press('Tab')
      focusOrder.push(await page.evaluate(() => document.activeElement?.id ?? ''))
      if (focusOrder.includes('password')) break
    }
    const emailIndex = focusOrder.indexOf('email')
    const passwordIndex = focusOrder.indexOf('password')
    assert.ok(emailIndex >= 0, 'Tab navigation never reached the email input: ' + focusOrder.join(', '))
    assert.ok(passwordIndex > emailIndex, 'Password input should follow email input: ' + focusOrder.join(', '))
  } finally {
    await context.close()
  }
})

test('mobile login layout has no horizontal overflow', async () => {
  const { context, page } = await createPage({ width: 390, height: 844 })
  try {
    await page.goto(baseUrl)
    await page.getByRole('heading', { name: '登录你的个人空间' }).waitFor()
    const dimensions = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      document: document.documentElement.scrollWidth,
      body: document.body.scrollWidth,
    }))
    assert.ok(
      dimensions.document <= dimensions.viewport && dimensions.body <= dimensions.viewport,
      'mobile page overflows horizontally: ' + JSON.stringify(dimensions),
    )
    await page.getByLabel('邮箱地址').isVisible()
    await page.getByLabel('登录密码').isVisible()
  } finally {
    await context.close()
  }
})

test('login page has no automated WCAG A/AA accessibility violations', async () => {
  const { context, page } = await createPage()
  try {
    await page.goto(baseUrl)
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze()
    assert.equal(results.violations.length, 0, formatAxeViolations(results.violations))
  } finally {
    await context.close()
  }
})

test('authenticated workspace loads with isolated mocked Supabase data', async () => {
  const { context, page } = await createAuthenticatedPage()
  try {
    await page.locator('.panel-heading .notes-heading-label b').waitFor()
    await page.getByRole('navigation', { name: '知识库导航' }).getByText('全部笔记').waitFor()
    await page.getByText('这里还没有笔记').waitFor()
    assert.equal(await page.getByText(testEmail).count(), 1)
  } finally {
    await context.close()
  }
})

test('dense desktop sidebar keeps taxonomy lists scrollable and account status visible', async () => {
  const now = '2026-12-21T00:00:00.000Z'
  const folders = Array.from({ length: 28 }, (_, index) => ({
    id: `10000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
    user_id: testUserId,
    name: `回归文件夹 ${String(index + 1).padStart(2, '0')}`,
    created_at: now,
    updated_at: now,
  }))
  const tags = Array.from({ length: 20 }, (_, index) => `回归标签${String(index + 1).padStart(2, '0')}`)
  const documents = [{
    id: '20000000-0000-4000-8000-000000000001',
    user_id: testUserId,
    folder_id: null,
    title: '密集侧边栏布局测试',
    summary: '用于覆盖大量标签和文件夹的浏览器回归场景。',
    tags,
    is_favorite: false,
    is_archived: false,
    is_pinned: false,
    version: 1,
    created_at: now,
    updated_at: now,
    content_json: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '测试正文' }] }] },
  }]
  const { context, page } = await createAuthenticatedPage(
    { width: 1280, height: 600 },
    { folders, documents },
  )
  try {
    await page.locator('.folder-list .folder-item').filter({ hasText: '回归文件夹 28' }).waitFor({ state: 'visible' })
    await page.getByRole('button', { name: /回归标签20/ }).waitFor({ state: 'visible' })
    await page.locator('.tiptap-content-host').waitFor({ state: 'visible', timeout: 10_000 })
    await page.locator('.tiptap-toolbar').waitFor({ state: 'visible', timeout: 10_000 })
    assert.equal(await page.locator('.folder-list .folder-row').count(), folders.length + 1)
    assert.equal(await page.locator('.tag-list .sidebar-tag').count(), tags.length)

    const measurements = await page.evaluate(() => {
      const sidebar = document.querySelector('.knowledge-sidebar')
      const tagList = document.querySelector('.tag-list')
      const folderSection = document.querySelector('.folder-section')
      const folderList = document.querySelector('.folder-list')
      const footer = document.querySelector('.sidebar-bottom')
      if (!sidebar || !tagList || !folderSection || !folderList || !footer) {
        throw new Error('密集侧边栏测试缺少预期的导航或账号区域')
      }
      const bounds = (element) => {
        const rect = element.getBoundingClientRect()
        return { top: rect.top, bottom: rect.bottom, height: rect.height }
      }
      return {
        viewportHeight: window.innerHeight,
        sidebar: bounds(sidebar),
        tagList: bounds(tagList),
        folderSection: bounds(folderSection),
        folderList: bounds(folderList),
        footer: bounds(footer),
        tagScrollHeight: tagList.scrollHeight,
        tagClientHeight: tagList.clientHeight,
        folderScrollHeight: folderList.scrollHeight,
        folderClientHeight: folderList.clientHeight,
      }
    })

    assert.ok(
      measurements.tagScrollHeight > measurements.tagClientHeight,
      'tag list should scroll independently when many tags are present: ' + JSON.stringify(measurements),
    )
    assert.ok(
      measurements.folderScrollHeight > measurements.folderClientHeight,
      'folder list should scroll independently when many folders are present: ' + JSON.stringify(measurements),
    )
    assert.ok(
      measurements.tagList.bottom <= measurements.folderSection.top + 1,
      'tag list should not overlap the folder section: ' + JSON.stringify(measurements),
    )
    assert.ok(
      measurements.folderList.bottom <= measurements.footer.top + 1,
      'folder list should not overlap the fixed account footer: ' + JSON.stringify(measurements),
    )
    assert.ok(
      measurements.footer.bottom <= measurements.sidebar.bottom + 1 &&
      measurements.sidebar.bottom <= measurements.viewportHeight + 1,
      'account and sync status should remain inside the visible sidebar: ' + JSON.stringify(measurements),
    )
  } finally {
    await context.close()
  }
})

test('mobile workspace has no horizontal overflow', async () => {
  const { context, page } = await createAuthenticatedPage({ width: 390, height: 844 })
  try {
    await page.locator('.mobile-appbar').waitFor({ state: 'visible', timeout: 10_000 })
    const dimensions = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      document: document.documentElement.scrollWidth,
      body: document.body.scrollWidth,
    }))
    assert.ok(
      dimensions.document <= dimensions.viewport && dimensions.body <= dimensions.viewport,
      'mobile workspace overflows horizontally: ' + JSON.stringify(dimensions),
    )
  } finally {
    await context.close()
  }
})

test('authenticated workspace has no automated WCAG A/AA accessibility violations', async () => {
  const { context, page } = await createAuthenticatedPage()
  try {
    await page.locator('.panel-heading .notes-heading-label b').waitFor({ state: 'visible', timeout: 10_000 })
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze()
    assert.equal(results.violations.length, 0, formatAxeViolations(results.violations))
  } finally {
    await context.close()
  }
})

test('workspace sidebar switches between knowledge and daily modules', async () => {
  const { context, page } = await createAuthenticatedPage()
  try {
    const moduleNavigation = page.getByRole('navigation', { name: '工作空间模块' })
    const knowledgeButton = moduleNavigation.getByRole('button', { name: '知识库' })
    const dailyButton = moduleNavigation.getByRole('button', { name: '日常记录' })

    // Shared navigation styles must be present before the lazy daily module is imported.
    const initialStyles = await page.evaluate(() => {
      const nav = document.querySelector('.workspace-module-nav')
      const buttons = Array.from(document.querySelectorAll('.workspace-module-button'))
      if (!nav || buttons.length !== 2) return null
      const read = (element) => {
        const style = getComputedStyle(element)
        const rect = element.getBoundingClientRect()
        return {
          display: style.display,
          fontSize: style.fontSize,
          lineHeight: style.lineHeight,
          minHeight: style.minHeight,
          width: rect.width,
          height: rect.height,
        }
      }
      return { nav: read(nav), buttons: buttons.map(read) }
    })
    assert.ok(initialStyles, 'module switcher should render before opening daily records')
    assert.equal(initialStyles.nav.display, 'grid')
    for (const style of initialStyles.buttons) {
      assert.equal(style.display, 'flex')
      assert.equal(style.fontSize, '12px')
      assert.ok(style.height >= 40, 'module button should have a readable 40px minimum hit area')
      assert.ok(style.width > 60, 'module button should have enough width for its label and icon')
    }

    // The four-character daily label must remain fully rendered across narrow
    // mobile, compact desktop and wide desktop viewport widths.
    for (const width of [320, 360, 420, 761, 800, 1024, 1100, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      const label = await page.locator('.workspace-module-button').nth(1).locator('span').evaluate((element) => {
        const style = getComputedStyle(element)
        const rect = element.getBoundingClientRect()
        const button = element.parentElement.getBoundingClientRect()
        return {
          text: element.textContent,
          overflow: style.overflow,
          textOverflow: style.textOverflow,
          flexShrink: style.flexShrink,
          left: rect.left,
          right: rect.right,
          buttonLeft: button.left,
          buttonRight: button.right,
        }
      })
      assert.equal(label.text, '日常记录', 'daily label text should remain intact at ' + width + 'px')
      assert.equal(label.overflow, 'visible', 'daily label must not be clipped at ' + width + 'px')
      assert.equal(label.textOverflow, 'clip', 'daily label must not use ellipsis at ' + width + 'px')
      assert.equal(label.flexShrink, '0', 'daily label must not shrink at ' + width + 'px')
      assert.ok(label.left >= label.buttonLeft - 1 && label.right <= label.buttonRight + 1,
        'daily label must fit inside its navigation button at ' + width + 'px')
    }
    await page.setViewportSize({ width: 1280, height: 900 })

    await dailyButton.click()
    await page.waitForFunction(() =>
      document.querySelector('.workspace-module-nav [aria-current="page"]')?.textContent?.includes('日常记录'),
    )
    assert.equal(await dailyButton.getAttribute('aria-current'), 'page')
    await page.locator('.daily-records-workspace').waitFor({ state: 'visible', timeout: 10_000 })

    await page.getByRole('button', { name: '应用与数据' }).click()
    await page.getByRole('heading', { name: '应用与数据' }).waitFor({ state: 'visible', timeout: 10_000 })
    await page.getByRole('button', { name: '关闭窗口', exact: true }).click()

    await knowledgeButton.click()
    await page.waitForFunction(() =>
      document.querySelector('.workspace-module-nav [aria-current="page"]')?.textContent?.includes('知识库'),
    )
    assert.equal(await knowledgeButton.getAttribute('aria-current'), 'page')
    await page.locator('.panel-heading .notes-heading-label b').waitFor({ state: 'visible' })
  } finally {
    await context.close()
  }
})

test('mobile sidebar drawer opens and closes from its backdrop', async () => {
  const { context, page } = await createAuthenticatedPage({ width: 390, height: 844 })
  try {
    await page.getByRole('button', { name: '打开文件侧栏' }).click()
    const backdrop = page.locator('.mobile-file-drawer-backdrop')
    await backdrop.waitFor({ state: 'visible' })
    assert.ok(await page.locator('.knowledge-shell.mobile-file-drawer-open').count())

    await backdrop.click()
    await backdrop.waitFor({ state: 'detached' })
    assert.equal(await page.locator('.knowledge-shell.mobile-file-drawer-open').count(), 0)
  } finally {
    await context.close()
  }
})
