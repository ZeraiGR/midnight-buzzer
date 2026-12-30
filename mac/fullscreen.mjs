// The phone can only request a press of the show's own fullscreen button.
export async function connectFullscreen(context, site) {
  const origin = new URL(site).origin
  await context.exposeBinding('mandarinEnterFullscreen', async ({page,frame}) => {
    if (frame !== page.mainFrame()) return false
    const url = new URL(frame.url())
    if (url.origin !== origin || !['/','/index.html','/example.html'].includes(url.pathname)) return false
    const button = page.locator('body.remote-online button#fullscreen[aria-pressed=false]')
    if (!await button.isVisible() || await page.evaluate(() => document.hidden)) return false
    await button.click({timeout:1800})
    return true
  })
}
