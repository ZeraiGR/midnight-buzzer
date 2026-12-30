import test from 'node:test'
import assert from 'node:assert/strict'
import { runInNewContext } from 'node:vm'
import { videoRoute } from '../mac/video-route.mjs'

test('The show and music stay direct when a video route is configured', () => {
  assert.deepEqual(videoRoute(),[])
  for (const invalid of ['65536','-1','3128; DIRECT','1']) assert.throws(() => videoRoute(invalid))
  const code = Buffer.from(videoRoute('43120')[0].split(',')[1],'base64').toString()
  const route = runInNewContext(code + '\nFindProxyForURL')
  for (const host of ['www.youtube-nocookie.com','youtube.com','i.ytimg.com','video.googlevideo.com'])
    assert.equal(route('',host),'SOCKS5 127.0.0.1:43120; DIRECT')
  for (const host of ['show.example.org','music.yandex.ru','notyoutube.com','youtube.com.example.org'])
    assert.equal(route('',host),'DIRECT')
})
