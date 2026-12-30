import { copyFile, mkdir } from 'node:fs/promises'
import { importHints } from '../mac/import-hints.mjs'

export async function stubHints(page) {
  await page.route('**/word-hints/*',route => route.fulfill({path:'public/mandarin.svg',contentType:'image/svg+xml'}))
}

export async function seedVideo(page, baseURL, info) {
  const folder = info.outputPath('hints')
  await mkdir(folder,{recursive:true})
  await copyFile('public/memes/15.mp4',folder+'/01.mp4')
  await importHints(page,baseURL,folder,['Краш'])
  return folder
}
