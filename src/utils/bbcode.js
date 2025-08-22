// Minimal, safe BBCode utilities shared across app
// Supported tags: [b], [i], [u], [url], [img]

export function escapeHtml(s) {
  return String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

export function safeUrl(u) {
  try {
    const url = new URL(u, window.location.origin)
    if (url.protocol === 'http:' || url.protocol === 'https:') return url.href
    return ''
  } catch { return '' }
}

export function bbcodeToHtml(input) {
  let s = escapeHtml(input || '')
  // formatting
  s = s.replace(/\[b\]([\s\S]*?)\[\/b\]/gi, '<strong>$1</strong>')
       .replace(/\[i\]([\s\S]*?)\[\/i\]/gi, '<em>$1</em>')
       .replace(/\[u\]([\s\S]*?)\[\/u\]/gi, '<u>$1<\/u>')
  // [url]href[/url]
  s = s.replace(/\[url\]([^\[]+?)\[\/url\]/gi, (m, href) => {
    const safe = safeUrl(href.trim()); if (!safe) return href
    return `<a href="${safe}" target="_blank" rel="noopener noreferrer">${safe}<\/a>`
  })
  // [url=href]text[/url]
  s = s.replace(/\[url=([^\]]+?)\]([\s\S]*?)\[\/url\]/gi, (m, href, text) => {
    const safe = safeUrl(href.trim()); if (!safe) return text
    return `<a href="${safe}" target="_blank" rel="noopener noreferrer">${text}<\/a>`
  })
  // [img]src[/img]
  s = s.replace(/\[img\]([^\[]+?)\[\/img\]/gi, (m, src) => {
    const url = safeUrl(src.trim()); if (!url) return ''
    return `<img src="${url}" alt="image" />`
  })
  // line breaks
  s = s.replace(/\r?\n/g, '<br/>')
  return s
}
