// Only the embedded player's hosts use the optional local SOCKS endpoint.
export function videoRoute(port) {
  if (!port) return []
  if (!/^\d{1,5}$/.test(port) || Number(port) < 1024 || Number(port) > 65535) throw Error('Некорректный порт видеоплеера')
  const pac = `function FindProxyForURL(url,host){
    return /(^|\\.)(youtube-nocookie\\.com|youtube\\.com|ytimg\\.com|googlevideo\\.com)$/.test(host)
      ? "SOCKS5 127.0.0.1:${Number(port)}; DIRECT" : "DIRECT"
  }`
  return ['--proxy-pac-url=data:application/x-ns-proxy-autoconfig;base64,' + Buffer.from(pac).toString('base64')]
}
