import { readdir } from 'node:fs/promises'
import { join } from 'node:path'

// Use a blank same-origin document served entirely by the launcher.
export function importHints(page, site, directory, words) {
  return importMedia(page, site, directory, 'word-hints', 'imported-hints', file => {
    const match = /^(.+)\.(mp4|webm|jpg|png)$/.exec(file.normalize())
    if (!match) return
    const name = match[1]
    if (/^(0[1-9]|1[0-4])$/.test(name)) return words[Number(name)-1]
    return words.find(word => word.normalize() === name)
  })
}

export function importSongVideos(page, site, directory, songs) {
  return importMedia(page, site, directory, 'song-videos', 'imported-videos', file => {
    const match = /^(\d{2})\.mp4$/.exec(file)
    if (match) return songs.find(song => song.slot === Number(match[1]))?.solution
  })
}

export function importChorus(page, site, directory) {
  return importMedia(page,site,directory,'chorus-videos','imported-chorus',file => {
    if (['01.mp4','02.mp4','quiz.json'].includes(file)) return file
  })
}

async function importMedia(page, site, directory, key, stamps, nameForFile) {
  const entries = await readdir(directory,{withFileTypes:true})
  const byName = new Map()
  for (const file of entries.filter(entry => entry.isFile()).map(entry => entry.name).sort()) {
    const name = nameForFile(file)
    if (name) byName.set(name,file)
  }
  const files = [...byName.values()]
  if (!files.length) return
  const url = new URL('/local-hint-import',site).href
  await page.route(url,route => route.fulfill({contentType:'text/html',body:'<input type="file" multiple>'}),{times:1})
  await page.goto(url)
  const input = page.locator('input')
  await input.setInputFiles(files.map(name => join(directory,name)))
  await input.evaluate((node,{names,key,stamps}) => new Promise((resolve,reject) => {
    const request = indexedDB.open('mandarin-player',1)
    request.onupgradeneeded = () => request.result.createObjectStore('music')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      const tx = db.transaction('music','readwrite')
      const store = tx.objectStore('music')
      const hints = store.get(key)
      const imports = store.get(stamps)
      imports.onsuccess = () => {
        const copies = new Map(hints.result)
        const seen = new Map(imports.result)
        let changed = false
        for (const [index,file] of Array.from(node.files).entries()) {
          const word = names[index]
          const stamp = [file.name,file.size,file.lastModified].join('/')
          if (!word || seen.get(word) === stamp) continue
          copies.set(word,file)
          seen.set(word,stamp)
          changed = true
        }
        if (changed) {
          store.put([...copies],key)
          store.put([...seen],stamps)
        }
      }
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error)
      db.close()
    }
  }),{names:[...byName.keys()],key,stamps})
}
