export async function connectFullscreen(context, site) {
  const origin = new URL(site).origin
  function isScreen(page, frame) {
    if (frame !== page.mainFrame()) return false
    const url = new URL(frame.url())
    return url.origin === origin && ['/','/index.html','/example.html'].includes(url.pathname)
  }
  // On macOS Chrome can enter DOM fullscreen without resizing its native window.
  const expanded = new WeakSet()
  await context.exposeBinding('mandarinSyncWindow', async ({page,frame}) => {
    if (!isScreen(page,frame)) return
    const active = await page.evaluate(() => document.fullscreenElement === document.documentElement)
    if (!active && !expanded.has(page)) return
    const session = await context.newCDPSession(page)
    try {
      const {windowId,bounds} = await session.send('Browser.getWindowForTarget')
      if (!isScreen(page,frame) || active !== await page.evaluate(() => !!document.fullscreenElement)) return
      if (active && bounds.windowState !== 'fullscreen') {
        await session.send('Browser.setWindowBounds',{windowId,bounds:{windowState:'fullscreen'}})
        expanded.add(page)
      } else if (!active) {
        if (bounds.windowState === 'fullscreen') {
          await session.send('Browser.setWindowBounds',{windowId,bounds:{windowState:'normal'}})
        }
        expanded.delete(page)
      }
    } finally { await session.detach() }
  })
  await context.exposeBinding('mandarinEnterFullscreen', async ({page,frame}) => {
    if (!isScreen(page,frame)) return false
    const button = page.locator('body.remote-online button#fullscreen[aria-pressed=false]')
    if (!await button.isVisible()) return false
    if (await page.evaluate(() => document.hidden)) await page.bringToFront()
    await button.click({timeout:1800})
    return page.waitForFunction(() => !!document.fullscreenElement, null, {timeout:1500})
      .then(() => true, () => false)
  })
}
