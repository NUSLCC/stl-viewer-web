/**
 * Playwright regression: layout + wheel zoom for the STL viewer.
 */
import { chromium } from 'playwright'
import fs from 'fs'
import path from 'path'

const BASE = process.env.APP_URL || 'http://127.0.0.1:4173/'
const STL =
  process.env.STL_PATH ||
  '/home/ubuntu/.cursor/projects/agent/uploads/6114d48af8bb0aae9ccb61093d851e06f86f51bad01ec9e61c03ed2720b34632_05ac.stl'
const ARTIFACTS = '/opt/cursor/artifacts'

async function snap(page) {
  return page.evaluate(() => window.__stlViewer?.snapshot?.() ?? null)
}

async function ensureOpen(page) {
  if (await page.locator('.display-panel.is-collapsed').count()) {
    await page.locator('.display-panel__toggle').click()
    await page.waitForTimeout(200)
  }
}

async function checkLayout(page, label, size) {
  await ensureOpen(page)
  const reset = page.locator('.display-panel__actions .btn--ghost')
  const open = page.locator('.display-panel__actions .btn--primary')
  await reset.waitFor({ state: 'visible' })
  await open.waitFor({ state: 'visible' })

  const info = await page.evaluate(() => {
    const panel = document.querySelector('.display-panel')
    const resetBtn = document.querySelector('.display-panel__actions .btn--ghost')
    const openBtn = document.querySelector('.display-panel__actions .btn--primary')
    const canvas = document.querySelector('canvas')
    const pr = panel.getBoundingClientRect()
    const rr = resetBtn.getBoundingClientRect()
    const or = openBtn.getBoundingClientRect()
    const cr = canvas.getBoundingClientRect()
    const cx = cr.left + cr.width / 2
    const cy = cr.top + cr.height / 2
    const centerEl = document.elementFromPoint(cx, cy)
    const fullyIn = (r, c) =>
      r.top >= c.top - 1 &&
      r.bottom <= c.bottom + 1 &&
      r.left >= c.left - 1 &&
      r.right <= c.right + 1 &&
      r.height > 20

    return {
      viewport: { w: window.innerWidth, h: window.innerHeight },
      panel: { left: pr.left, right: pr.right, top: pr.top, bottom: pr.bottom },
      resetVisible: fullyIn(rr, pr) && fullyIn(rr, { top: 0, left: 0, right: window.innerWidth, bottom: window.innerHeight }),
      openVisible: fullyIn(or, pr) && fullyIn(or, { top: 0, left: 0, right: window.innerWidth, bottom: window.innerHeight }),
      centerTag: centerEl?.tagName ?? null,
      centerClass: String(centerEl?.className || '').slice(0, 80),
      centerIsCanvas: centerEl === canvas,
      panelCoversCenter:
        cx >= pr.left && cx <= pr.right && cy >= pr.top && cy <= pr.bottom,
    }
  })

  console.log(`\n[${label}]`, info)
  return info
}

async function checkWheel(page) {
  const canvas = page.locator('canvas')
  const box = await canvas.boundingBox()
  const x = box.x + box.width * 0.4
  const y = box.y + box.height * 0.45
  const before = await snap(page)
  await page.mouse.move(x, y)
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, 120)
  await page.waitForTimeout(200)
  const afterOut = await snap(page)
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -120)
  await page.waitForTimeout(200)
  const afterIn = await snap(page)
  return {
    before: before.distance,
    afterOut: afterOut.distance,
    afterIn: afterIn.distance,
    outDelta: afterOut.distance - before.distance,
    inDelta: afterIn.distance - afterOut.distance,
  }
}

async function main() {
  if (!fs.existsSync(STL)) throw new Error('Missing STL: ' + STL)
  fs.mkdirSync(ARTIFACTS, { recursive: true })

  const browser = await chromium.launch({
    headless: true,
    executablePath: '/opt/google/chrome/chrome',
    args: ['--use-gl=angle', '--ignore-gpu-blocklist'],
  })

  let failed = false

  // Desktop
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
    await page.goto(BASE + '?t=' + Date.now(), { waitUntil: 'networkidle' })
    await page.waitForFunction(() => !!window.__stlViewer?.snapshot)
    await page.waitForTimeout(400)

    const layout = await checkLayout(page, 'desktop', { width: 1280, height: 720 })
    if (layout.panelCoversCenter || !layout.centerIsCanvas) {
      console.error('FAIL desktop: panel blocks canvas center')
      failed = true
    }
    if (!layout.resetVisible || !layout.openVisible) {
      console.error('FAIL desktop: action buttons clipped')
      failed = true
    }

    await page.locator('input[type=file]').setInputFiles(STL)
    await page.waitForTimeout(1000)
    const stlSnap = await snap(page)
    console.log('[desktop] after STL', {
      distance: stlSnap?.distance,
      boundsHint: await page.locator('.info-hud__title').textContent(),
    })

    const wheel = await checkWheel(page)
    console.log('[desktop] wheel', wheel)
    if (!(wheel.outDelta > 0.2) || !(wheel.inDelta < -0.2)) {
      console.error('FAIL desktop: wheel zoom')
      failed = true
    }

    const shot = path.join(ARTIFACTS, 'desktop-docked-panel.png')
    await page.screenshot({ path: shot, fullPage: false })
    console.log('[desktop] screenshot', shot)
    await page.close()
  }

  // Mobile
  {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
    await page.goto(BASE + '?t=' + Date.now(), { waitUntil: 'networkidle' })
    await page.waitForFunction(() => !!window.__stlViewer?.snapshot)
    await page.waitForTimeout(400)

    const layout = await checkLayout(page, 'mobile', { width: 390, height: 844 })
    if (!layout.resetVisible || !layout.openVisible) {
      console.error('FAIL mobile: action buttons clipped')
      failed = true
    }

    await page.locator('input[type=file]').setInputFiles(STL)
    await page.waitForTimeout(1000)
    const wheel = await checkWheel(page)
    console.log('[mobile] wheel', wheel)
    if (!(wheel.outDelta > 0.2) || !(wheel.inDelta < -0.2)) {
      console.error('FAIL mobile: wheel zoom')
      failed = true
    }

    await page.screenshot({
      path: path.join(ARTIFACTS, 'mobile-bottom-sheet.png'),
      fullPage: false,
    })
    await page.close()
  }

  await browser.close()
  if (failed) process.exit(2)
  console.log('\nREGRESSION PASS')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
