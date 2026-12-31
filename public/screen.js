import { remoteLink } from './remote-link.js'

function installFullscreen() {
  if (!document.fullscreenEnabled || window !== top) return
  const button = document.createElement('button')
  button.id = 'fullscreen'
  button.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5"/>
    <path d="M4 9h5V4m6 0v5h5M4 15h5v5m6 0v-5h5"/>
  </svg>`
  document.querySelector('header .controls,header nav').prepend(button)
  let reset
  const update = () => {
    clearTimeout(reset)
    const active = !!document.fullscreenElement
    button.title = active ? 'Выйти из полного экрана' : 'На весь экран'
    button.setAttribute('aria-label',button.title)
    button.setAttribute('aria-pressed',String(active))
    button.classList.remove('needs-tap')
  }
  update()
  let resize
  document.addEventListener('fullscreenchange', () => {
    update()
    clearTimeout(resize)
    resize = setTimeout(() => window.mandarinSyncWindow?.().catch(() => {}), 400)
  })
  button.onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen({navigationUI:'hide'})
    } catch {
      button.classList.add('needs-tap')
      clearTimeout(reset)
      reset = setTimeout(update, 5000)
    }
  }
}

function setEditor(show, enabled) {
  for (const button of document.querySelectorAll('#presenter,#voice,#read-rules')) button.hidden = !enabled
  show?.setVideoEditor(enabled)
}

// Build the phone's buttons and their local handlers together. Never execute selectors from a phone.
function controls(show, musicHelp) {
  const handlers = new Map()
  const $ = id => document.getElementById(id)
  const frame = document.querySelector('iframe[name=mandarin-contest]')
  const view = {title:'Семейное шоу', subtitle:'Выберите конкурс', actions:[]}
  const action = (id, label, handler, kind = '') => {
    handlers.set(id, handler)
    view.actions.push({id,label,kind})
  }
  const button = (node, id, label, kind) => {
    if (node && !node.disabled && node.getClientRects().length) {
      action(id, label || node.textContent.trim(), () => node.click(), kind)
    }
  }
  const resting = frame && !$('rest').hidden
  if (resting) {
    view.title = 'Спящий режим'
    view.subtitle = 'Перерыв'
    action('wake','Вернуться к шоу',() => show.setRest(false),'main')
  }
  if (frame) {
    const hasMusic = !document.querySelector('#player .player-controls').hidden
    const yandex = $('player').classList.contains('yandex')
    view.audio = {
      track:hasMusic ? $('track-name').textContent.slice(0,100) : '',
      paused:!$('toggle-music').classList.contains('playing'), background:$('bg-level').value, effects:$('clip-level').value
    }
    if (yandex) {
      const command = view.audio.paused ? 'play' : 'pause'
      const label = view.audio.paused ? '▶ Включить Яндекс Музыку' : 'Ⅱ Яндекс Музыка · Пауза'
      action('yandex-' + command, label, () => show.controlMusic(command), 'main')
    } else if (window.mandarinMusic) {
      action('yandex-connect','Подключить Яндекс Музыку',() => show.controlMusic('connect'),'main')
    } else if (!hasMusic && !resting) {
      action('yandex-help','Как подключить Яндекс Музыку?',() => { musicHelp.open = !musicHelp.open },'quiet')
    }
    if (hasMusic) {
      for (const id of ['prev-track','toggle-music','next-track']) handlers.set(id, () => $(id).click())
    }
    for (const [command, id] of [['background','bg-level'],['effects','clip-level']]) {
      handlers.set(command, value => {
        if (!Number.isInteger(value) || value < 0 || value > 100) return
        $(id).value = value
        $(id).dispatchEvent(new Event('input'))
      })
    }
    if ($('player').open) button($('close-player'), 'close-player', 'Закрыть настройки')
    if (!resting && document.body.dataset.scene !== 'menu') button($('back'), 'menu', 'К конкурсам', 'quiet')
  }
  if (resting) {
    portraitControls(action)
    return {view,handlers}
  }
  const voice = $(frame ? 'presenter' : 'voice')
  view.editor = !voice.hidden
  handlers.set('editor', () => setEditor(show, !view.editor))
  view.speaking = voice.getAttribute('aria-pressed') === 'true'
  if (!voice.disabled) handlers.set('voice', () => voice.click())

  if (frame?.hidden && !document.querySelector('main').hidden) {
    const labels = ['Битва поколений','Чей это секрет?','Угадай песню','А дальше хором!','Мандарин!']
    document.querySelectorAll('main [data-game]').forEach((el,i) => {
      button(el,el.dataset.game,labels[i],'contest')
    })
  } else if (frame?.hidden && !$('chorus').hidden) {
    view.title = $('chorus-title').textContent
    view.subtitle = $('chorus-tag').textContent
    if ($('chorus').dataset.phase === 'answering') view.answer = show.chorusAnswer()
    view.body = $('chorus-error').textContent || $('chorus-copy').textContent
    view.noVoice = voice.disabled
    for (const node of $('chorus').querySelectorAll('[data-cmd]:enabled')) {
      action(node.dataset.cmd,node.textContent,() => node.click(),node.classList.contains('primary') ? 'main' : '')
    }
  } else if (frame?.hidden) {
    view.title = $('title').textContent
    view.subtitle = $('tag').textContent
    view.body = ($('solution').hidden ? $('text') : $('solution')).textContent
    if (document.body.dataset.scene === 'secret') {
      view.noVoice = voice.disabled
      if (!$('secret-invite').hidden) {
        view.subtitle = $('secret-count').textContent
        const start = $('secret-start')
        if (!start.disabled) action(start.id,start.textContent,() => start.click(),'main')
        else if (start.title) view.body = start.title
      }
      if ($('feedback').textContent) view.body = $('feedback').textContent
    }
    const notice = show.notice()
    if (notice) view.answer = notice
    // The paired screen hides these controls with CSS. The slide still owns their state.
    const reveal = $('reveal'), next = $('next')
    if (!reveal.hidden) action('reveal',reveal.textContent,() => reveal.click(),'main')
    if (!next.hidden && !next.disabled) action('next',next.textContent,() => next.click(),reveal.hidden && $('secret-start').disabled ? 'main' : '')
    if (!$('meme').hidden && !$('meme-replay').hidden) action('repeat','Повторить мем',() => $('meme-replay').click())
    if (!$('song-video').hidden) action('repeat','Повторить клип',() => $('song-replay').click())
    if (show.available()) action('previous','Назад',show.run,'quiet')
  } else {
    const doc = frame ? frame.contentDocument : document
    view.title = 'Мандарин!'
    view.subtitle = 'Подключение…'
    if (doc?.querySelector('#rules')) {
      const dialog = doc.querySelector('#confirm[open], #rules[open]')
      const stage = dialog || doc.querySelector('main')
      const phase = stage.querySelector('[data-phase]')?.dataset.phase
      view.title = stage.querySelector('h1,h2')?.textContent || 'Мандарин!'
      view.subtitle = dialog ? '' : doc.querySelector('#brand').textContent
      view.body = dialog ? dialog.querySelector('p')?.textContent : stage.querySelector('h2')?.textContent
      if (phase === 'answering') view.answer = stage.querySelector('details')?.lastChild.textContent
      if (phase === 'board') view.subtitle = stage.querySelector('.progress strong')?.textContent
      if (phase === 'lobby') view.body += ' · ' + stage.querySelector('ul').innerText.replaceAll('\n',', ')
      if (!dialog) {
        button(doc.querySelector('[data-action=rules]'),'rules','Правила','quiet')
        if (!frame) button(doc.querySelector('#exit'),'leave','Выйти','quiet')
      }
      const allowed = ['create','start','pick','hit','miss','next','reveal','finish','restart','close','confirm-leave','confirm-finish','home']
      const seen = new Set()
      for (const node of stage.querySelectorAll('button[data-action]')) {
        const name = node.dataset.action
        if (!allowed.includes(name) || seen.has(name)) continue
        if (name !== 'pick') seen.add(name)
        button(node, node.dataset.id || name, node.getAttribute('aria-label') || null,
          name === 'pick' ? 'cell' : node.classList.contains('primary') ? 'main' : '')
      }
      if (!doc.querySelector('#error').hidden) view.body = doc.querySelector('#error').textContent
    }
  }
  if (frame) {
    const note = window.mandarinMusic ? $('player-feedback').textContent :
      musicHelp.open ? 'На Mac откройте «Мандарин + Яндекс Музыка» с рабочего стола и отсканируйте QR в этом окне.' : ''
    if (note) view.body = [note,view.body].filter(Boolean).join('\n\n')
  }
  const fullscreen = $('fullscreen')
  if (fullscreen) {
    const exit = !!document.fullscreenElement
    const label = fullscreen.classList.contains('needs-tap') ? 'Нажмите ⛶ в окне Chrome' : fullscreen.title
    action(exit ? 'windowed' : 'fullscreen', label, async () => {
      if (!exit && window.mandarinEnterFullscreen) {
        try { if (await window.mandarinEnterFullscreen()) return } catch {}
      }
      if (!!document.fullscreenElement === exit) fullscreen.click()
    },'quiet')
  }
  portraitControls(action)
  if (frame && $('chorus').dataset.phase !== 'question') action('sleep','Спящий режим',() => show.setRest(true),'quiet')
  return {view,handlers}
}

function portraitControls(action) {
  const portrait = document.querySelector('.portrait-frame')
  if (portrait) {
    const hide = !portrait.hidden
    action(hide ? 'hide-portrait' : 'show-portrait', hide ? 'Скрыть портрет' : 'Показать портрет', () => {
      portrait.hidden = hide
      sessionStorage.setItem('mandarin:hide-portrait', String(hide))
    },'quiet')
  }
}

export function setupRemote(trigger, show) {
  document.querySelector('.portrait-frame').hidden = sessionStorage.getItem('mandarin:hide-portrait') === 'true'
  installFullscreen()
  const dialog = document.createElement('dialog')
  dialog.id = 'pair'
  dialog.setAttribute('aria-label','Пульт ведущего')
  dialog.innerHTML = `
    <h2>Пульт ведущего</h2>
    <p role="status"></p>
    <a target="_blank" rel="noopener" hidden><img alt="QR для подключения телефона ведущего"></a>
    <strong></strong>
    <button class="end" hidden>Отключить пульт</button>
    <button class="dismiss">Закрыть</button>`
  document.body.append(dialog)
  const status = dialog.querySelector('p')
  const link = dialog.querySelector('a')
  const code = dialog.querySelector('strong')
  const revoke = dialog.querySelector('.end')
  let paired = false, online = false, timer, sent, lastSlide, revision = 0
  const musicHelp = {open:false}

  function sync(force = false) {
    const {view,handlers} = controls(show,musicHelp)
    const snapshot = JSON.stringify(view)
    if (force || sent !== snapshot) {
      // Changing volume or starting narration must not invalidate a tap on the same slide.
      const actions = view.actions.filter(a => !a.id.startsWith('yandex-') &&
        !['fullscreen','windowed','hide-portrait','show-portrait'].includes(a.id))
      const slide = JSON.stringify([view.title,view.subtitle,view.body,view.answer,actions])
      if (slide !== lastSlide) revision++
      lastSlide = slide
      sent = snapshot
      channel.send('state', {view:{...view,revision}})
    }
    return handlers
  }

  document.getElementById('secret-invite')?.addEventListener('secret-state', () => {
    if (online) sync()
  })
  document.getElementById('chorus')?.addEventListener('chorus-state', () => {
    if (online) sync()
  })

  const channel = remoteLink('screen', msg => {
    if (msg.type === 'press') {
      if (!online || dialog.open) return
      const handlers = sync()
      if (msg.revision === revision) handlers.get(msg.id)?.(msg.value)
      sync()
      return
    }
    clearInterval(timer)
    link.hidden = msg.type !== 'invite'
    code.textContent = msg.code || ''
    online = msg.type === 'ready' && msg.online
    document.body.classList.toggle('remote-online', online)
    if (!online) setEditor(show, false)
    if (msg.type === 'invite') {
      status.textContent = 'Отсканируйте QR или введите код в пульте. Первый телефон сразу получит управление. Код действует две минуты.'
      link.href = msg.url
      link.querySelector('img').src = msg.qr
    } else if (msg.type === 'ended') {
      paired = false
      status.textContent = 'Связь завершена. Закройте окно и откройте его снова для нового QR.'
    } else if (online || msg.type === 'offline' || msg.type === 'ready') {
      paired = true
      status.textContent = online ? 'Телефон подключён.' : 'Ждём возвращения телефона…'
      if (online) {
        dialog.close()
        sync(true)
        timer = setInterval(() => sync(), 250)
      }
    }
    revoke.hidden = !paired
    trigger.textContent = online ? 'Пульт подключён' : 'Пульт'
  })
  trigger.onclick = () => {
    dialog.showModal()
    if (paired) return
    status.textContent = 'Готовим QR…'
    channel.connect()
  }
  window.addEventListener('pagehide', () => setEditor(show, false))
  dialog.onclose = () => { if (!paired) channel.end() }
  dialog.querySelector('.dismiss').onclick = () => dialog.close()
  revoke.onclick = () => { channel.end(); dialog.close() }
  if (channel.saved) {
    paired = true
    status.textContent = 'Восстанавливаем связь…'
    channel.connect()
  }
}
