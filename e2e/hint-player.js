// Test the cross-origin player protocol without making requests to YouTube.
export async function stubHints(page) {
  await page.route('https://www.youtube-nocookie.com/**',route => route.fulfill({
    contentType:'text/html',body:`<script>
      window.onmessage = e => {
        const msg = JSON.parse(e.data)
        const send = (event,info) => parent.postMessage(JSON.stringify({event,info}),e.origin)
        if (msg.event === 'listening') send('onReady')
        if (msg.func === 'playVideo') send('onStateChange',1)
        if (msg.func === 'setVolume') window.level = msg.args[0]
      }
    </script>`
  }))
  await page.route('**/word-hints/*',route => route.fulfill({path:'public/mandarin.svg',contentType:'image/svg+xml'}))
}
