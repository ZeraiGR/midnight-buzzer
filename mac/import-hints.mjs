import { readdir } from 'node:fs/promises'
import { join } from 'node:path'

// Use a blank same-origin document served entirely by the launcher.
// Only explicitly staged, numbered media files enter the show's local store.
export function importHints(page, site, directory, words) {
  return importMedia(page, site, directory, words, 'word-hints', 'imported-hints', /^(0[1-9]|1[0-4])\.(mp4|webm|jpg|png)$/)
}

export function importSongVideos(page, site, directory, songs) {
  return importMedia(page, site, directory, songs.map(song => song.solution), 'song-videos', 'imported-videos', /^0[1-8]\.mp4$/)
}

async function importMedia(page, site, directory, names, key, stamps, pattern) {
  const files = (await readdir(directory,{withFileTypes:true}))
    .filter(entry => entry.isFile() && pattern.test(entry.name))
    .map(entry => entry.name).sort()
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
        for (const file of node.files) {
          const word = names[Number(file.name.slice(0,2))-1]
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
  }),{names,key,stamps})
}
