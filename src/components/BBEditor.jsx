import React, { useCallback, useRef } from 'react'

/**
 * BBEditor: shared BBCode editor with simple toolbar.
 * Supports inserting [b], [i], [u], [url][/url], [img][/img].
 *
 * Props:
 * - value: string
 * - onChange: (next: string) => void
 * - placeholder?: string
 * - rows?: number
 * - className?: string
 */
export default function BBEditor({ value, onChange, placeholder = '', rows = 3, className = 'text-area' }) {
  const taRef = useRef(null)

  const insertTag = useCallback((openTag, closeTag) => {
    const ta = taRef.current
    if (!ta) return
    const start = ta.selectionStart ?? value.length
    const end = ta.selectionEnd ?? value.length
    const before = value.slice(0, start)
    const sel = value.slice(start, end)
    const after = value.slice(end)
    const next = `${before}${openTag}${sel}${closeTag}${after}`
    onChange(next)
    // restore selection inside the new tags
    const cursorStart = start + openTag.length
    const cursorEnd = cursorStart + sel.length
    requestAnimationFrame(() => {
      try {
        ta.focus()
        ta.setSelectionRange(cursorStart, cursorEnd)
      } catch { /* noop */ }
    })
  }, [value, onChange])

  const buttons = [
    { label: 'B', title: 'Bold', insert: () => insertTag('[b]', '[/b]') },
    { label: 'I', title: 'Italic', insert: () => insertTag('[i]', '[/i]') },
    { label: 'U', title: 'Underline', insert: () => insertTag('[u]', '[/u]') },
    { label: 'URL', title: 'Link', insert: () => insertTag('[url]', '[/url]') },
    { label: 'IMG', title: 'Image', insert: () => insertTag('[img]', '[/img]') },
  ]

  return (
    <div className="bb-editor">
      <div className="bb-toolbar" role="toolbar" aria-label="BBCode tools">
        {buttons.map((b, i) => (
          <button key={i} type="button" className="chip-btn" title={b.title} onClick={b.insert}>{b.label}</button>
        ))}
      </div>
      <textarea
        ref={taRef}
        className={className}
        rows={rows}
        placeholder={placeholder}
        value={value}
        onChange={(e)=>onChange(e.target.value)}
      />
    </div>
  )
}
