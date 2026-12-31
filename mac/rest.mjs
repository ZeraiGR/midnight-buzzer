import { readdir } from 'node:fs/promises'
import { join } from 'node:path'

// Bind files directly to Chrome for this break. No upload or second copy of long videos.
export function connectRest(page, site, directory, additional) {
  const url = new URL('/example.html',site)
  return page.exposeBinding('mandarinRest', async ({frame}) => {
    const current = new URL(frame.url())
    if (frame !== page.mainFrame() || current.origin !== url.origin || current.pathname !== url.pathname) return false
    const list = async folder => {
      if (!folder) return []
      const entries = await readdir(folder,{withFileTypes:true}).catch(() => [])
      return entries.filter(item => item.isFile() && /\.mp4$/i.test(item.name))
        .map(item => item.name).sort().map(name => join(folder,name))
    }
    const base = await list(directory)
    const portrait = join(directory,'wink.mp4')
    const clips = [...await list(additional), ...base.filter(path => path !== portrait)]
    const input = page.locator('#rest-files[type=file]')
    if (new URL(frame.url()).href !== current.href) return false
    await input.setInputFiles(base.includes(portrait) ? [portrait,...clips] : clips, {timeout:5000})
    return true
  })
}
