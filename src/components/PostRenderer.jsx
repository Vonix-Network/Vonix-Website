import React from 'react'
import { bbcodeToHtml } from '../utils/bbcode'

/**
 * PostRenderer: safely renders BBCode to sanitized HTML
 *
 * Props:
 * - content: string (BBCode)
 * - className?: string
 */
export default function PostRenderer({ content, className = 'post-body' }) {
  const __html = bbcodeToHtml(content || '')
  return <div className={className} dangerouslySetInnerHTML={{ __html }} />
}
