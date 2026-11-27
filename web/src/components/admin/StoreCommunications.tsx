import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { ArrowLeft, Clock, ExternalLink, FileText, Gavel, MessageSquare, MoreVertical, Paperclip, Pencil, Search, Send, ShieldAlert, Trash2, X } from 'lucide-react'
import { adminApi } from '../../services/adminApi'
import type { ConversationSummary, ConversationThread, StoreMessageRecord } from '../../types/admin'
import type { NavigateTo } from './AdminShell'

const MAX_BODY = 10_000
const MAX_FILE_BYTES = 5 * 1024 * 1024
const LIST_POLL_MS = 15_000
const THREAD_POLL_MS = 4_000
const FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']

const messageOf = (error: unknown, fallback: string) => (error as { response?: { data?: { message?: string } } }).response?.data?.message || fallback
const time = (value: string | null | undefined) => value ? new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : ''
const label = (value: string) => value.replaceAll('_', ' ')
const storeInitials = (name: string) => {
  const parts = name.trim().split(/\s+/)
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
  return (name.slice(0, 2) || 'ST').toUpperCase()
}

const STORE_LOCAL_IMAGES: Record<string, string> = {
  'antique city square': '/stores/antique-city-square.jpg',
  'citysquare': '/stores/antique-city-square.jpg',
  'cpt mart': '/stores/cpt-mart.jpg',
  'cptmart': '/stores/cpt-mart.jpg',
  'gaisano grand': '/stores/gaisano-grand.webp',
  'gaisano': '/stores/gaisano-grand.webp',
  'haro mart': '/stores/haro-mart.jpg',
  'haromart': '/stores/haro-mart.jpg',
  'licanda\'s retail chain branch 1': '/stores/licandas-branch-1.webp',
  'licanda\'s retail chain branch 2': '/stores/licandas-branch-2.webp',
  'licandas': '/stores/licandas-branch-1.webp',
  'merrymart': '/stores/merrymart.webp',
  'puregold': '/stores/puregold.jpg',
  'robinsons': '/stores/robinsons.webp',
  'unitop': '/stores/unitop.jpg',
}

const resolveStoreAvatar = (store?: { store_name?: string; image_path?: string | null }) => {
  const path = store?.image_path?.trim()
  if (path) {
    if (path.startsWith('http://') || path.startsWith('https://') || path.startsWith('/')) {
      return path
    }
    const cleanKey = path.replace(/^(\/)?(storage\/)?(store_images\/)?/, '').toLowerCase()
    for (const [key, localPath] of Object.entries(STORE_LOCAL_IMAGES)) {
      if (cleanKey.includes(key)) return localPath
    }
  }

  const name = store?.store_name?.toLowerCase().trim() ?? ''
  for (const [key, localPath] of Object.entries(STORE_LOCAL_IMAGES)) {
    if (name.includes(key)) return localPath
  }

  return '/stores/store.webp'
}

function StoreAvatar({ store, size = 42, className = '' }: { store: { store_name: string; image_path?: string | null }; size?: number; className?: string }) {
  const [imgFailed, setImgFailed] = useState(false)
  const src = resolveStoreAvatar(store)
  return (
    <div
      className={`comms-store-avatar circular ${className}`.trim()}
      style={{ width: size, height: size, minWidth: size }}
      aria-hidden="true"
    >
      {!imgFailed ? (
        <img
          src={src}
          alt=""
          className="comms-store-avatar-img"
          loading="lazy"
          onError={() => setImgFailed(true)}
        />
      ) : (
        <span className="comms-avatar-fallback">{storeInitials(store.store_name)}</span>
      )}
    </div>
  )
}
const isImageAttachment = (attachment?: { name: string; mime?: string } | null) => {
  if (!attachment) return false
  if (attachment.mime?.startsWith('image/')) return true
  return /\.(jpg|jpeg|png|webp)$/i.test(attachment.name)
}

const formatPreviewTime = (isoString?: string | null) => {
  if (!isoString) return ''
  const date = new Date(isoString)
  if (isNaN(date.getTime())) return ''
  const now = new Date()
  const isToday = date.toDateString() === now.toDateString()
  if (isToday) {
    return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' })
}

const sortStores = (list: ConversationSummary[]) => {
  return [...list].sort((a, b) => {
    const aTime = a.last_message?.created_at ? new Date(a.last_message.created_at).getTime() : 0
    const bTime = b.last_message?.created_at ? new Date(b.last_message.created_at).getTime() : 0
    if (bTime !== aTime) return bTime - aTime
    return a.store_name.localeCompare(b.store_name)
  })
}

/** Polls while the tab is visible; also runs once when it becomes visible again. */
function useVisiblePoll(callback: () => void, delay: number, enabled = true) {
  const saved = useRef(callback)
  saved.current = callback
  useEffect(() => {
    if (!enabled) return
    const tick = () => { if (document.visibilityState === 'visible') saved.current() }
    const timer = window.setInterval(tick, delay)
    document.addEventListener('visibilitychange', tick)
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', tick) }
  }, [delay, enabled])
}

const mergeMessages = (current: StoreMessageRecord[], incoming: StoreMessageRecord[]) => {
  const map = new Map<number, StoreMessageRecord>()
  for (const message of current) map.set(message.id, message)
  for (const message of incoming) map.set(message.id, message)
  return Array.from(map.values()).sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
}

interface ParsedRef {
  isResponse: boolean
  controlNumber: string
  label: string
}

const parseRefTag = (body: string | null): { ref: ParsedRef | null; text: string } => {
  if (!body) return { ref: null, text: '' }
  const match = body.match(/^\[Ref:\s*(Response to\s+)?([A-Za-z0-9_-]+)\]\s*([\s\S]*)$/i)
  if (!match) return { ref: null, text: body }
  const isResponse = Boolean(match[1])
  const controlNumber = match[2]
  const remainingText = match[3]
  return {
    ref: {
      isResponse,
      controlNumber,
      label: isResponse ? `Response to ${controlNumber}` : controlNumber,
    },
    text: remainingText,
  }
}

interface ReferencingTarget {
  type: 'notice' | 'response'
  noticeId: number
  controlNumber: string
  label: string
}

type ActiveView = 'messages' | 'filings'

export function StoreCommunications({ onNavigate }: { onNavigate?: NavigateTo }) {
  const [stores, setStores] = useState<ConversationSummary[]>([])
  const [pages, setPages] = useState(1)
  const [lastPage, setLastPage] = useState(1)
  const [search, setSearch] = useState('')
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [thread, setThread] = useState<ConversationThread | null>(null)
  const [filterTab, setFilterTab] = useState<'all' | 'unread' | 'letters'>('all')
  const [activeView, setActiveView] = useState<ActiveView>('messages')
  const [referencingTarget, setReferencingTarget] = useState<ReferencingTarget | null>(null)
  const [showPinpointPicker, setShowPinpointPicker] = useState(false)
  const [highlightedNotice, setHighlightedNotice] = useState<string | null>(null)
  const [listError, setListError] = useState('')
  const [threadError, setThreadError] = useState('')
  const [loadingList, setLoadingList] = useState(true)
  const [draft, setDraft] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [sending, setSending] = useState(false)
  const [previewImage, setPreviewImage] = useState<{ url: string; name: string } | null>(null)
  const [menuFor, setMenuFor] = useState<number | null>(null)
  const [editing, setEditing] = useState<{ id: number; text: string; original: string } | null>(null)
  const [changing, setChanging] = useState(false)
  const selectedRef = useRef<number | null>(null)
  const endRef = useRef<HTMLDivElement>(null)

  const filePreviewUrl = useMemo(() => {
    if (!file || !file.type.startsWith('image/')) return null
    return URL.createObjectURL(file)
  }, [file])

  useEffect(() => {
    return () => {
      if (filePreviewUrl) URL.revokeObjectURL(filePreviewUrl)
    }
  }, [filePreviewUrl])

  useEffect(() => {
    if (!previewImage) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPreviewImage(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [previewImage])

  const loadList = useCallback(() => {
    const query = search.trim() ? { search: search.trim() } : {}
    Promise.all(Array.from({ length: pages }, (_, index) => adminApi.getConversations({ ...query, page: index + 1 })))
      .then((results) => {
        const raw = results.flatMap((page) => page.data).filter((store, index, all) => all.findIndex((item) => item.id === store.id) === index)
        setStores(sortStores(raw))
        setLastPage(results.at(-1)?.last_page ?? 1); setListError('')
      })
      .catch((reason) => setListError(messageOf(reason, 'Store conversations could not be loaded.')))
      .finally(() => setLoadingList(false))
  }, [search, pages])

  useEffect(() => { setPages(1) }, [search])
  useEffect(() => {
    const timer = window.setTimeout(loadList, search ? 250 : 0)
    return () => window.clearTimeout(timer)
  }, [loadList, search])
  useVisiblePoll(loadList, LIST_POLL_MS)

  const unreadStoresCount = useMemo(() => stores.filter((s) => s.unread_count > 0).length, [stores])
  const lettersStoresCount = useMemo(() => stores.filter((s) => s.open_notice_count > 0).length, [stores])
  const filteredStores = useMemo(() => {
    return stores.filter((store) => {
      if (filterTab === 'unread') return store.unread_count > 0
      if (filterTab === 'letters') return store.open_notice_count > 0
      return true
    })
  }, [stores, filterTab])

  const openStore = (id: number) => {
    selectedRef.current = id
    setSelectedId(id)
    setThread(null)
    setPreviewImage(null)
    setThreadError('')
    setDraft('')
    setFile(null)
    setActiveView('messages')
    setReferencingTarget(null)
    setShowPinpointPicker(false)
    setHighlightedNotice(null)
    setMenuFor(null)
    setEditing(null)

    adminApi.getConversation(id)
      .then((value) => { if (selectedRef.current === id) setThread(value) })
      .catch((reason) => { if (selectedRef.current === id) setThreadError(messageOf(reason, 'This conversation could not be loaded.')) })
    setStores((current) => current.map((store) => store.id === id ? { ...store, unread_count: 0 } : store))
  }

  const refreshThread = useCallback(() => {
    const id = selectedRef.current
    if (!id || !thread) return
    adminApi.getConversation(id).then((value) => {
      if (selectedRef.current !== id) return
      setThread((current) => current && { ...value, messages: mergeMessages(current.messages, value.messages), has_more: current.has_more && value.has_more })
    }).catch(() => { /* the next poll retries; the visible thread stays usable */ })
  }, [thread])
  useVisiblePoll(refreshThread, THREAD_POLL_MS, !!thread)

  const messageCount = thread?.messages.length ?? 0
  const noticeCount = thread?.notices.length ?? 0

  useEffect(() => {
    if (activeView === 'messages') endRef.current?.scrollIntoView?.({ block: 'end' })
  }, [thread?.messages.length, activeView])

  const chooseFile = (candidate?: File) => {
    if (!candidate) return
    if (!FILE_TYPES.includes(candidate.type)) { setThreadError('Attach a PDF, JPEG, PNG, or WebP file.'); return }
    if (candidate.size > MAX_FILE_BYTES) { setThreadError('Attachments must be 5 MB or smaller.'); return }
    setThreadError(''); setFile(candidate)
  }

  const send = async (event: FormEvent) => {
    event.preventDefault()
    if (!thread || sending || (!draft.trim() && !file)) return
    setSending(true); setThreadError('')
    try {
      const prefix = referencingTarget
        ? `[Ref: ${referencingTarget.type === 'response' ? `Response to ${referencingTarget.controlNumber}` : referencingTarget.controlNumber}] `
        : ''
      const bodyToSend = `${prefix}${draft.trim()}` || undefined
      const message = await adminApi.sendStoreMessage(thread.store.id, { body: bodyToSend, attachment: file ?? undefined })
      setThread((current) => current && { ...current, messages: mergeMessages(current.messages, [message]) })
      setDraft(''); setFile(null); setReferencingTarget(null); setShowPinpointPicker(false)
      setStores((current) => sortStores(current.map((store) => {
        if (store.id !== thread.store.id) return store
        return {
          ...store,
          last_message: {
            sender_side: 'dti',
            created_at: message.created_at,
            preview: message.body ? message.body.slice(0, 120) : (message.attachment?.name ?? 'Attachment'),
          },
        }
      })))
      loadList()
    } catch (reason) { setThreadError(messageOf(reason, 'The message could not be sent.')) }
    finally { setSending(false) }
  }

  useEffect(() => {
    if (menuFor === null && !showPinpointPicker) return
    const close = (event: Event) => {
      const target = event.target as Element
      if (menuFor !== null && !target.closest?.('.comms-bubble-actions')) setMenuFor(null)
      if (showPinpointPicker && !target.closest?.('.comms-pinpoint-picker-wrap')) setShowPinpointPicker(false)
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [menuFor, showPinpointPicker])

  const change = async (request: Promise<StoreMessageRecord>) => {
    if (changing) return
    setChanging(true); setThreadError('')
    try {
      const message = await request
      setThread((current) => current && { ...current, messages: mergeMessages(current.messages, [message]) })
      setEditing(null)
      loadList()
    } catch (reason) { setThreadError(messageOf(reason, 'The message could not be changed.')) }
    finally { setChanging(false) }
  }

  const saveEdit = (event?: { preventDefault: () => void }) => {
    event?.preventDefault()
    const text = editing?.text.trim()
    if (!thread || !editing || !text) return
    if (text === editing.original) { setEditing(null); return }
    void change(adminApi.editStoreMessage(thread.store.id, editing.id, text))
  }

  const deleteMessage = (message: StoreMessageRecord) => {
    if (thread && window.confirm('Delete this message? The vendor will see that a message was deleted.')) void change(adminApi.deleteStoreMessage(thread.store.id, message.id))
  }

  const loadEarlier = () => {
    const id = selectedRef.current
    const first = thread?.messages[0]?.id
    if (!id || !first) return
    adminApi.getConversation(id, first).then((value) => {
      if (selectedRef.current !== id) return
      setThread((current) => current && { ...current, messages: mergeMessages(current.messages, value.messages), has_more: value.has_more })
    }).catch((reason) => setThreadError(messageOf(reason, 'Earlier messages could not be loaded.')))
  }

  const openAttachment = async (message: StoreMessageRecord) => {
    if (!thread) return
    const opened = window.open('', '_blank')
    if (!opened) { setThreadError('Allow pop-ups for this site to open attachments.'); return }
    opened.opener = null
    try {
      const url = URL.createObjectURL(await adminApi.getMessageAttachment(thread.store.id, message.id))
      opened.location.href = url
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch (reason) { opened.close(); setThreadError(messageOf(reason, 'The attachment could not be opened.')) }
  }

  const goToLegal = (params: Record<string, number>) => onNavigate?.('legal_actions', params)

  const openFilingsNotice = (controlNumber: string) => {
    setActiveView('filings')
    setHighlightedNotice(controlNumber)
    window.setTimeout(() => {
      const el = document.getElementById(`filing-${controlNumber}`)
      el?.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
    }, 120)
  }

  const pinpointAndChat = (target: ReferencingTarget) => {
    setReferencingTarget(target)
    setActiveView('messages')
  }

  return (
    <div className={`comms-workspace${selectedId ? ' has-selection' : ''}`}>
      <aside className="comms-list" aria-label="Store conversations">
        <div className="comms-list-header">
          <div className="comms-list-title">
            <MessageSquare size={18} className="comms-list-title-icon" aria-hidden="true" />
            <h2>Chats</h2>
          </div>
          <span className="comms-list-total-badge">{stores.length} establishments</span>
        </div>

        <label className="comms-search">
          <Search size={16} aria-hidden="true" />
          <span className="sr-only">Search stores</span>
          <input type="search" placeholder="Search stores or owners" value={search} onChange={(event) => setSearch(event.target.value)} />
        </label>

        <div className="comms-filter-bar" role="tablist" aria-label="Filter conversations">
          <button
            type="button"
            role="tab"
            aria-selected={filterTab === 'all'}
            className={`comms-filter-pill${filterTab === 'all' ? ' active' : ''}`}
            onClick={() => setFilterTab('all')}
          >
            <span>All</span>
            <span className="pill-count">{stores.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filterTab === 'unread'}
            className={`comms-filter-pill${filterTab === 'unread' ? ' active' : ''}`}
            onClick={() => setFilterTab('unread')}
          >
            <span>Unread</span>
            {unreadStoresCount > 0 && <span className="pill-count">{unreadStoresCount}</span>}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filterTab === 'letters'}
            className={`comms-filter-pill${filterTab === 'letters' ? ' active' : ''}`}
            onClick={() => setFilterTab('letters')}
          >
            <span>Letters</span>
            {lettersStoresCount > 0 && <span className="pill-count">{lettersStoresCount}</span>}
          </button>
        </div>

        {listError && <p className="comms-error" role="alert">{listError}</p>}
        {loadingList ? <div className="legal-loading" aria-label="Loading conversations" /> : filteredStores.length ? (
          <ul>
            {filteredStores.map((store) => (
              <li key={store.id}>
                <button type="button" className="comms-store" aria-current={store.id === selectedId ? 'true' : undefined} onClick={() => openStore(store.id)}>
                  <StoreAvatar store={store} size={42} />
                  <div className="comms-store-info">
                    <div className="comms-store-top">
                      <strong>{store.store_name}</strong>
                      <div className="comms-store-top-right">
                        {store.last_message?.created_at && (
                          <span className="comms-store-time">{formatPreviewTime(store.last_message.created_at)}</span>
                        )}
                        {store.unread_count > 0 && <span className="comms-badge" aria-label={`${store.unread_count} unread`}>{store.unread_count}</span>}
                      </div>
                    </div>
                    <div className="comms-store-preview">
                      {store.last_message
                        ? `${store.last_message.sender_side === 'dti' ? 'You: ' : ''}${store.last_message.preview ?? 'Attachment'}`
                        : store.vendor ? `Vendor: ${store.vendor.name}` : 'No messages yet'}
                    </div>
                    {!store.linked && (
                      <div className="comms-store-meta">
                        <span className="comms-tag muted">Unlinked</span>
                      </div>
                    )}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="comms-empty">
            <div className="comms-empty-icon" aria-hidden="true"><MessageSquare size={22} /></div>
            <span>
              {search
                ? 'No stores match this search.'
                : filterTab === 'unread'
                  ? 'No unread messages from vendors.'
                  : filterTab === 'letters'
                    ? 'No establishments with active legal notices.'
                    : 'Stores appear here once a vendor account is linked.'}
            </span>
          </div>
        )}
        {!loadingList && pages < lastPage && <button type="button" className="admin-button secondary comms-more" onClick={() => setPages(pages + 1)}>Load more stores</button>}
      </aside>

      <section className="comms-thread" aria-label="Conversation">
        {!selectedId ? (
          <div className="comms-empty large">
            <div className="comms-empty-icon large" aria-hidden="true"><MessageSquare size={36} /></div>
            <strong>Select a store</strong>
            <span>Direct messages and official LOI/SCO regulatory filings are organized cleanly for each store.</span>
          </div>
        ) : !thread ? (
          threadError ? <p className="comms-error" role="alert">{threadError}</p> : <div className="legal-loading" aria-label="Loading conversation" />
        ) : <>
          <header className="comms-thread-header">
            <button type="button" className="comms-back" onClick={() => { selectedRef.current = null; setSelectedId(null); setThread(null); setPreviewImage(null) }} aria-label="Back to stores"><ArrowLeft size={18} /></button>
            <div className="comms-thread-store-identity">
              <StoreAvatar store={thread.store} size={44} className="comms-thread-avatar-frame" />
              <div className="comms-thread-store-details">
                <div className="comms-thread-title-row">
                  <h2>{thread.store.store_name}</h2>
                  {thread.store.linked ? (
                    <span className="comms-status-chip linked" title="Vendor account linked and active">
                      <span className="comms-status-dot" aria-hidden="true" />Linked
                    </span>
                  ) : (
                    <span className="comms-status-chip unlinked" title="No vendor account linked">
                      Unlinked
                    </span>
                  )}
                </div>
                <p>{thread.store.vendor ? `${thread.store.vendor.name} · ${thread.store.vendor.email}${thread.store.vendor.is_active ? '' : ' · inactive'}` : 'No vendor account linked'}</p>
              </div>
            </div>

            <div className="comms-thread-actions">
              {activeView === 'messages' ? (
                <button
                  type="button"
                  className="admin-button secondary comms-view-toggle-btn"
                  onClick={() => setActiveView('filings')}
                  title="Switch to formal regulatory notices and establishment responses"
                >
                  <Gavel size={16} aria-hidden="true" />
                  <span>Formal Notices &amp; Responses</span>
                  {noticeCount > 0 && <span className="comms-badge-pill">{noticeCount}</span>}
                </button>
              ) : (
                <button
                  type="button"
                  className="admin-button secondary comms-view-toggle-btn active-filings"
                  onClick={() => setActiveView('messages')}
                  title="Switch back to direct messages"
                >
                  <MessageSquare size={16} aria-hidden="true" />
                  <span>Direct Messages</span>
                  {messageCount > 0 && <span className="comms-badge-pill">{messageCount}</span>}
                </button>
              )}
            </div>
          </header>

          {activeView === 'messages' ? (
            <>
              <div className="comms-timeline" aria-live="polite">
                {thread.has_more && <button type="button" className="admin-button secondary comms-more" onClick={loadEarlier}>Load earlier messages</button>}
                {thread.messages.length ? thread.messages.map((message) => {
                  const parsed = parseRefTag(message.body)
                  return (
                    <div key={`m${message.id}`} className={`comms-message-row ${message.sender_side}`}>
                      <div className="comms-bubble-line">
                        {message.can_modify && !message.deleted_at && editing?.id !== message.id && (
                          <MessageMenu
                            open={menuFor === message.id}
                            onToggle={() => setMenuFor(menuFor === message.id ? null : message.id)}
                            onClose={() => setMenuFor(null)}
                            items={[
                              ...(message.body ? [{ label: 'Edit', icon: <Pencil size={15} aria-hidden="true" />, run: () => setEditing({ id: message.id, text: message.body!, original: message.body! }) }] : []),
                              { label: 'Delete', icon: <Trash2 size={15} aria-hidden="true" />, run: () => deleteMessage(message) },
                            ]}
                          />
                        )}
                        <div className={`comms-bubble ${message.sender_side}${message.deleted_at ? ' deleted' : ''}`}>
                          {message.deleted_at ? (
                            <p>Message deleted</p>
                          ) : editing?.id === message.id ? (
                            <form className="comms-bubble-edit" onSubmit={saveEdit}>
                              <textarea
                                aria-label="Edit message"
                                autoFocus
                                rows={2}
                                maxLength={MAX_BODY}
                                disabled={changing}
                                value={editing.text}
                                onChange={(event) => setEditing({ ...editing, text: event.target.value })}
                                onKeyDown={(event) => {
                                  if (event.key === 'Escape') setEditing(null)
                                  if (event.key === 'Enter' && !event.shiftKey) saveEdit(event)
                                }}
                              />
                              <div>
                                <button type="button" className="admin-button secondary" disabled={changing} onClick={() => setEditing(null)}>Cancel</button>
                                <button type="submit" className="admin-button secondary" disabled={changing || !editing.text.trim() || editing.text.trim() === editing.original}>{changing ? 'Saving…' : 'Save'}</button>
                              </div>
                            </form>
                          ) : (
                            <>
                              {parsed.ref && (
                                <button
                                  type="button"
                                  className="comms-ref-chip"
                                  onClick={() => openFilingsNotice(parsed.ref!.controlNumber)}
                                  title={`Open ${parsed.ref.label} in Formal Notices & Responses`}
                                >
                                  <FileText size={13} aria-hidden="true" />
                                  <span>{parsed.ref.label}</span>
                                  <ExternalLink size={12} aria-hidden="true" />
                                </button>
                              )}
                              {parsed.text && <p>{parsed.text}</p>}
                            </>
                          )}
                          {message.attachment && (
                            isImageAttachment(message.attachment) ? (
                              <MessageImageAttachment
                                storeId={thread.store.id}
                                message={message}
                                onOpenPreview={(url, name) => setPreviewImage({ url, name })}
                                onOpenFallback={() => void openAttachment(message)}
                              />
                            ) : (
                              <button type="button" className="comms-attachment" onClick={() => void openAttachment(message)}>
                                <Paperclip size={14} aria-hidden="true" />{message.attachment.name}
                              </button>
                            )
                          )}
                        </div>
                      </div>
                      <div className="comms-message-meta">
                        <span className="sr-only">
                          {message.sender_side === 'dti'
                            ? `${message.sender_name || 'DTI'} → ${message.vendor_name || 'vendor'}`
                            : (message.sender_name || 'Vendor')}
                        </span>
                        <span>{time(message.created_at)}</span>
                        {message.edited_at && !message.deleted_at && <span> · Edited</span>}
                        {message.sender_side === 'dti' && <span>{message.read_at ? ' · Seen' : ' · Sent'}</span>}
                      </div>
                    </div>
                  )
                }) : (
                  <div className="comms-empty">
                    <div className="comms-empty-icon" aria-hidden="true"><MessageSquare size={22} /></div>
                    <span>No direct messages yet. Write a message below to communicate with the establishment.</span>
                  </div>
                )}
                <div ref={endRef} />
              </div>

              {threadError && <p className="comms-error" role="alert"><ShieldAlert size={16} aria-hidden="true" />{threadError}</p>}
              {thread.store.linked ? (
                <form className="comms-composer" onSubmit={(event) => void send(event)}>
                  {referencingTarget && (
                    <div className="comms-ref-banner">
                      <div className="comms-ref-banner-content">
                        <FileText size={15} aria-hidden="true" />
                        <div className="comms-ref-banner-text">
                          <strong>Pinpointing {referencingTarget.type === 'response' ? 'Vendor Response to' : 'Formal Notice'}:</strong>
                          <span>{referencingTarget.controlNumber}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="comms-ref-banner-close"
                        onClick={() => setReferencingTarget(null)}
                        aria-label="Cancel pinpoint"
                        title="Cancel pinpoint"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  )}

                  {file && (
                    <div className="comms-composer-preview">
                      {filePreviewUrl ? (
                        <div className="comms-composer-img-card">
                          <img src={filePreviewUrl} alt={file.name} className="comms-composer-img-thumb" />
                          <button
                            type="button"
                            className="comms-composer-img-close"
                            onClick={() => setFile(null)}
                            aria-label={`Remove ${file.name}`}
                            title={`Remove ${file.name}`}
                          >
                            <X size={14} />
                          </button>
                        </div>
                      ) : (
                        <div className="comms-composer-doc-card">
                          <Paperclip size={15} aria-hidden="true" />
                          <span>{file.name}</span>
                          <button
                            type="button"
                            onClick={() => setFile(null)}
                            aria-label={`Remove ${file.name}`}
                            title={`Remove ${file.name}`}
                          >
                            <X size={14} />
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="comms-composer-row">
                    <label className="comms-attach" title="Attach a file">
                      <Paperclip size={18} aria-hidden="true" /><span className="sr-only">Attach a file</span>
                      <input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" onChange={(event) => { chooseFile(event.target.files?.[0]); event.target.value = '' }} />
                    </label>

                    {noticeCount > 0 && (
                      <div className="comms-pinpoint-picker-wrap">
                        <button
                          type="button"
                          className={`comms-attach ${showPinpointPicker ? 'active' : ''}`}
                          title="Pinpoint a notice or response"
                          aria-label="Pinpoint a notice or response"
                          aria-haspopup="true"
                          aria-expanded={showPinpointPicker}
                          onClick={() => setShowPinpointPicker(!showPinpointPicker)}
                        >
                          <Gavel size={17} aria-hidden="true" />
                        </button>
                        {showPinpointPicker && (
                          <div className="comms-pinpoint-menu" role="menu">
                            <div className="comms-pinpoint-menu-header">Pinpoint Notice / Response</div>
                            {thread.notices.map((n) => (
                              <div key={n.id} className="comms-pinpoint-menu-group">
                                <button
                                  type="button"
                                  role="menuitem"
                                  className="comms-pinpoint-menu-item"
                                  onClick={() => {
                                    setReferencingTarget({
                                      type: 'notice',
                                      noticeId: n.id,
                                      controlNumber: n.control_number || `Notice #${n.id}`,
                                      label: n.control_number || `Notice #${n.id}`,
                                    })
                                    setShowPinpointPicker(false)
                                  }}
                                >
                                  <FileText size={14} aria-hidden="true" />
                                  <span>{n.control_number || `Notice #${n.id}`} ({n.notice_type})</span>
                                </button>
                                {n.response_received_at && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    className="comms-pinpoint-menu-item sub"
                                    onClick={() => {
                                      setReferencingTarget({
                                        type: 'response',
                                        noticeId: n.id,
                                        controlNumber: n.control_number || `Notice #${n.id}`,
                                        label: `Response to ${n.control_number || `Notice #${n.id}`}`,
                                      })
                                      setShowPinpointPicker(false)
                                    }}
                                  >
                                    <MessageSquare size={13} aria-hidden="true" />
                                    <span>Response to {n.control_number || `Notice #${n.id}`}</span>
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    <label className="comms-input">
                      <span className="sr-only">Message</span>
                      <textarea rows={1} maxLength={MAX_BODY} placeholder="Write a message to this store's vendor" value={draft} onChange={(event) => setDraft(event.target.value)}
                        onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit() } }} />
                    </label>
                    <button type="submit" className="admin-button primary" disabled={sending || (!draft.trim() && !file)}><Send size={16} aria-hidden="true" />{sending ? 'Sending…' : 'Send'}</button>
                  </div>
                </form>
              ) : <p className="comms-hint locked">This store has no linked vendor account, so the conversation is read-only. Link a vendor from User Management to message them.</p>}
            </>
          ) : (
            <div className="comms-filings-main" role="region" aria-label="Formal Notices & Responses">
              {thread.notices.length === 0 ? (
                <div className="comms-empty large">
                  <div className="comms-empty-icon large" aria-hidden="true"><FileText size={36} /></div>
                  <strong>No formal notices on record</strong>
                  <span>Official Letters of Inquiry (LOI), Show Cause Orders (SCO), and establishment responses will appear here.</span>
                </div>
              ) : (
                <div className="comms-filings-deck">
                  {thread.notices.map((notice) => {
                    const kind = notice.notice_type === 'LOI' ? 'Letter of Inquiry' : 'Show Cause Order'
                    const isHighlighted = highlightedNotice === (notice.control_number || `Notice #${notice.id}`)
                    return (
                      <article
                        key={notice.id}
                        id={`filing-${notice.control_number || notice.id}`}
                        className={`comms-filing-card ${notice.status}${isHighlighted ? ' highlighted' : ''}`}
                        aria-label={`${kind} ${notice.control_number ?? 'draft'}`}
                      >
                        <div className="comms-filing-card-top">
                          <div className="comms-filing-card-type">
                            <FileText size={17} aria-hidden="true" />
                            <strong>{kind}</strong>
                          </div>
                          <span className={`comms-filing-status ${notice.status}`}>{label(notice.status)}</span>
                        </div>
                        <div className="comms-filing-ctrl-num">{notice.control_number || `Draft #${notice.id}`}</div>

                        <dl className="comms-filing-dl">
                          {notice.issued_at && <div><dt>Issued</dt><dd>{time(notice.issued_at)}</dd></div>}
                          {notice.delivery_state && <div><dt>Delivery</dt><dd>{label(notice.delivery_state)}</dd></div>}
                          {notice.due_date_timestamp && <div><dt>Response due</dt><dd>{time(notice.due_date_timestamp)}</dd></div>}
                          {notice.closed_at && <div><dt>Closed</dt><dd>{time(notice.closed_at)}</dd></div>}
                        </dl>

                        {notice.response_received_at ? (
                          <div className="comms-filing-response-box">
                            <div className="comms-filing-response-header">
                              <div className="comms-filing-response-title">
                                <MessageSquare size={15} aria-hidden="true" />
                                <strong>Establishment Response</strong>
                              </div>
                              <span className="comms-tag compliant">Received</span>
                            </div>
                            <div className="comms-filing-response-meta">
                              <span>Submitted {time(notice.response_received_at)}</span>
                              {notice.response_channel && <span> · via {notice.response_channel === 'portal' ? 'Vendor Portal (sworn)' : notice.response_channel}</span>}
                            </div>
                            {notice.response_reason_category && (
                              <div className="comms-filing-response-reason">
                                <strong>Defense category:</strong> {label(notice.response_reason_category)}
                              </div>
                            )}
                            {notice.response_text && (
                              <p className="comms-filing-response-text">{notice.response_text}</p>
                            )}
                            <div className="comms-filing-response-actions">
                              <button
                                type="button"
                                className="admin-button secondary comms-filing-act-btn"
                                onClick={() => pinpointAndChat({
                                  type: 'response',
                                  noticeId: notice.id,
                                  controlNumber: notice.control_number || `Notice #${notice.id}`,
                                  label: `Response to ${notice.control_number || `Notice #${notice.id}`}`,
                                })}
                              >
                                <MessageSquare size={13} aria-hidden="true" />
                                <span>Pinpoint Response in Chat</span>
                              </button>
                            </div>
                          </div>
                        ) : notice.status === 'issued' ? (
                          <div className="comms-filing-pending-box">
                            <Clock size={15} aria-hidden="true" />
                            <span>Awaiting establishment response before statutory deadline.</span>
                          </div>
                        ) : null}

                        <div className="comms-filing-card-actions">
                          <button
                            type="button"
                            className="admin-button secondary comms-filing-act-btn"
                            onClick={() => pinpointAndChat({
                              type: 'notice',
                              noticeId: notice.id,
                              controlNumber: notice.control_number || `Notice #${notice.id}`,
                              label: notice.control_number || `Notice #${notice.id}`,
                            })}
                          >
                            <MessageSquare size={13} aria-hidden="true" />
                            <span>Pinpoint Notice in Chat</span>
                          </button>
                          <button
                            type="button"
                            className="admin-button secondary comms-filing-act-btn"
                            onClick={() => goToLegal({ source_notice: notice.id })}
                          >
                            <ExternalLink size={13} aria-hidden="true" />
                            <span>Open in Legal Actions</span>
                          </button>
                        </div>
                      </article>
                    )
                  })}
                </div>
              )}
              <div className="comms-notices-hint">
                <FileText size={16} aria-hidden="true" />
                <span>Letters of Inquiry (LOI) and Show Cause Orders (SCO) are official regulatory summonses issued under R.A. 7581 via the Legal Actions module.</span>
              </div>
            </div>
          )}
        </>}
      </section>

      {previewImage && (
        <div className="comms-lightbox-overlay" onClick={() => setPreviewImage(null)} role="dialog" aria-modal="true" aria-label="Image Preview">
          <div className="comms-lightbox-header" onClick={(e) => e.stopPropagation()}>
            <span className="comms-lightbox-title">{previewImage.name}</span>
            <div className="comms-lightbox-actions">
              <button
                type="button"
                className="comms-lightbox-btn"
                onClick={() => window.open(previewImage.url, '_blank')}
                title="Open original in new tab"
                aria-label="Open original in new tab"
              >
                <ExternalLink size={18} />
              </button>
              <button
                type="button"
                className="comms-lightbox-btn"
                onClick={() => setPreviewImage(null)}
                title="Close viewer"
                aria-label="Close viewer"
              >
                <X size={20} />
              </button>
            </div>
          </div>
          <div className="comms-lightbox-img-wrap" onClick={(e) => e.stopPropagation()}>
            <img src={previewImage.url} alt={previewImage.name} className="comms-lightbox-img" />
          </div>
        </div>
      )}
    </div>
  )
}

function MessageMenu({ open, onToggle, onClose, items }: { open: boolean; onToggle: () => void; onClose: () => void; items: { label: string; icon: ReactNode; run: () => void }[] }) {
  return (
    <div className="comms-bubble-actions">
      <button type="button" className="comms-bubble-kebab" aria-haspopup="menu" aria-expanded={open} aria-label="Message options" onClick={onToggle}>
        <MoreVertical size={18} aria-hidden="true" />
      </button>
      {open && (
        <div
          className="comms-bubble-menu"
          role="menu"
          ref={(node) => { node?.scrollIntoView?.({ block: 'nearest' }) }}
          onKeyDown={(event) => {
            const item = document.activeElement as HTMLElement | null
            if (event.key === 'Escape') { (event.currentTarget.previousElementSibling as HTMLElement).focus(); onClose() }
            if (event.key === 'ArrowDown') { event.preventDefault(); ((item?.nextElementSibling ?? event.currentTarget.firstElementChild) as HTMLElement).focus() }
            if (event.key === 'ArrowUp') { event.preventDefault(); ((item?.previousElementSibling ?? event.currentTarget.lastElementChild) as HTMLElement).focus() }
          }}
        >
          {items.map((item, index) => (
            <button key={item.label} type="button" role="menuitem" autoFocus={index === 0} onClick={() => { onClose(); item.run() }}>{item.icon}{item.label}</button>
          ))}
        </div>
      )}
    </div>
  )
}

function MessageImageAttachment({
  storeId,
  message,
  onOpenPreview,
  onOpenFallback,
}: {
  storeId: number
  message: StoreMessageRecord
  onOpenPreview: (url: string, name: string) => void
  onOpenFallback: () => void
}) {
  const [imageUrl, setImageUrl] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let active = true
    let url: string | null = null
    setLoading(true)
    setFailed(false)
    adminApi.getMessageAttachment(storeId, message.id)
      .then((blob) => {
        if (!active) return
        url = URL.createObjectURL(blob)
        setImageUrl(url)
      })
      .catch(() => {
        if (active) setFailed(true)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [storeId, message.id])

  if (failed) {
    return (
      <button type="button" className="comms-attachment" onClick={onOpenFallback}>
        <Paperclip size={14} aria-hidden="true" />{message.attachment!.name}
      </button>
    )
  }

  if (loading) {
    return <div className="comms-img-skeleton" aria-label="Loading attachment image" />
  }

  if (!imageUrl) return null

  return (
    <button
      type="button"
      className="comms-msg-image-wrap"
      onClick={() => onOpenPreview(imageUrl, message.attachment!.name)}
      title={`Click to view full image: ${message.attachment!.name}`}
      style={{ padding: 0, border: 'none', background: 'transparent' }}
    >
      <img src={imageUrl} alt={message.attachment!.name} className="comms-msg-image" />
    </button>
  )
}
