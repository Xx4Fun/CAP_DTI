import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BookOpen,
  Building2,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Info,
  Mail,
  MoreVertical,
  Paperclip,
  Pencil,
  Phone,
  Scale,
  Search,
  Send,
  Shield,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import type { Conversation, StoreMessage, VendorStore } from '../../app/types';
import { CHAT_ATTACHMENT_TYPES, CHAT_MAX_BODY, CHAT_MAX_BYTES, formatDate } from '../../app/rules';
import { apiError, isSessionInvalid, vendorApi } from '../../services/vendorApi';
import { accountFor, enqueue, snapshot, synchronize } from '../../offline/workspace';
import { useDraft } from '../../offline/useDraft';
import { useLocalWork } from '../../offline/LocalWork';
import { storageFailure } from '../../offline/repository';

const POLL_MS = 10_000;

interface MessagesViewProps {
  token: string;
  storeId: number;
  store?: VendorStore | null;
  onSessionInvalid: () => void;
  onViewNotice: (noticeId: number) => void;
  /** Called after the thread is read, so the unread badge can refresh. */
  onRead: () => void;
  /** Optional navigation directly to the Notices tab from the header action button */
  onNavigateNotices?: () => void;
  /** Optional trigger to open notification preferences modal */
  onOpenNotifications?: () => void;
  /** Optional tab navigation */
  onNavigateTab?: (tab: 'overview' | 'notices' | 'srp' | 'profile') => void;
}

interface ParsedRef {
  isResponse: boolean;
  controlNumber: string;
  label: string;
}

const parseRefTag = (body: string | null): { ref: ParsedRef | null; text: string } => {
  if (!body) return { ref: null, text: '' };
  const match = body.match(/^\[Ref:\s*(Response to\s+)?([A-Za-z0-9_-]+)\]\s*([\s\S]*)$/i);
  if (!match) return { ref: null, text: body };
  const isResponse = Boolean(match[1]);
  const controlNumber = match[2];
  const remainingText = match[3];
  return {
    ref: {
      isResponse,
      controlNumber,
      label: isResponse ? `Response to ${controlNumber}` : controlNumber,
    },
    text: remainingText,
  };
};

/** Calendar date group label for conversational separators (e.g., 'Today', 'Yesterday', 'Mon, Sep 28, 2026') */
const formatMessageDateGroup = (timestamp: string): string => {
  const date = new Date(timestamp);
  const now = new Date();
  const isToday = date.toDateString() === now.toDateString();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday = date.toDateString() === yesterday.toDateString();

  if (isToday) return 'Today';
  if (isYesterday) return 'Yesterday';
  return date.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
  });
};



/** Union by id (newer copy wins), oldest first: a poll that started before a send can never drop the sent message. */
const mergeMessages = (current: StoreMessage[], incoming: StoreMessage[]) => {
  const byId = new Map(current.map((message) => [message.id, message]));
  incoming.forEach((message) => byId.set(message.id, message));
  return [...byId.values()].sort((a, b) => a.id - b.id);
};

/** Changes when a notice is added or changes state, so the portal's notice list can be refreshed to match. */
const noticeSignature = (conversation: Conversation) => conversation.notices.map((notice) => `${notice.id}:${notice.status}:${notice.delivery_state}`).join('|');

/** An object URL for a private image, loaded once per key and revoked when it is no longer shown. */
function useBlobUrl(key: string | null, load: () => Promise<Blob>) {
  const [state, setState] = useState<{ url?: string; failed?: boolean }>({});
  const loader = useRef(load);
  loader.current = load;
  useEffect(() => {
    setState({});
    if (!key) return;
    let active = true;
    let url: string | undefined;
    (async () => URL.createObjectURL(await loader.current()))()
      .then((created) => { if (active) { url = created; setState({ url }); } else URL.revokeObjectURL(created); })
      .catch(() => { if (active) setState({ failed: true }); });
    return () => { active = false; if (url) URL.revokeObjectURL(url); };
  }, [key]);
  return state;
}

/** An image attachment shown in its bubble; `fallback` replaces it when the image cannot be loaded. */
const BubbleImage: React.FC<{ source: string; load: () => Promise<Blob>; name: string; onOpen: (url: string, name: string) => void; fallback: React.ReactNode }> = ({ source, load, name, onOpen, fallback }) => {
  const image = useBlobUrl(source, load);
  if (image.failed) return <>{fallback}</>;
  if (!image.url) return <span className="vendor-bubble-image loading" role="img" aria-label={`Loading image ${name}`} />;
  return (
    <button type="button" className="vendor-bubble-image" aria-label={`View image ${name}`} onClick={() => onOpen(image.url!, name)}>
      <img src={image.url} alt={name} />
      <span className="vendor-bubble-image-badge" aria-hidden="true">
        <ExternalLink size={12} />
        <span>Click to view</span>
      </span>
    </button>
  );
};

/** An image thumbnail shown in the Messenger-style media gallery in the inspector panel. */
const GalleryImage: React.FC<{ source: string; load: () => Promise<Blob>; name: string; onOpen: (url: string, name: string) => void; fallback: React.ReactNode }> = ({ source, load, name, onOpen, fallback }) => {
  const image = useBlobUrl(source, load);
  if (image.failed) return <>{fallback}</>;
  if (!image.url) return <span className="vendor-media-thumb-loading" role="img" aria-label={`Loading ${name}`} />;
  return (
    <button type="button" className="vendor-gallery-thumb-btn" aria-label={`Gallery photo ${name}`} onClick={() => onOpen(image.url!, name)}>
      <img src={image.url} alt="" />
    </button>
  );
};

const PENDING_LABELS = { pending: 'Waiting to send', sending: 'Sending…', attention: 'Not sent', received: '' };

/** The options button beside one of the vendor's own bubbles. Only one menu is open at a time. */
const BubbleMenu: React.FC<{ open: boolean; onToggle: () => void; onClose: () => void; items: { label: string; icon: React.ReactNode; run: () => void }[] }> = ({ open, onToggle, onClose, items }) => (
  <div className="vendor-bubble-actions">
    <button type="button" className="vendor-bubble-kebab" aria-haspopup="menu" aria-expanded={open} aria-label="Message options" onClick={onToggle}>
      <MoreVertical size={18} aria-hidden="true" />
    </button>
    {open && (
      <div
        className="vendor-bubble-menu"
        role="menu"
        ref={(node) => node?.scrollIntoView?.({ block: 'nearest' })}
        onKeyDown={(event) => {
          const item = document.activeElement as HTMLElement | null;
          if (event.key === 'Escape') { (event.currentTarget.previousElementSibling as HTMLElement).focus(); onClose(); }
          if (event.key === 'ArrowDown') { event.preventDefault(); ((item?.nextElementSibling ?? event.currentTarget.firstElementChild) as HTMLElement).focus(); }
          if (event.key === 'ArrowUp') { event.preventDefault(); ((item?.previousElementSibling ?? event.currentTarget.lastElementChild) as HTMLElement).focus(); }
        }}
      >
        {items.map((item, index) => (
          <button key={item.label} type="button" role="menuitem" autoFocus={index === 0} onClick={() => { onClose(); item.run(); }}>{item.icon}{item.label}</button>
        ))}
      </div>
    )}
  </div>
);

export const MessagesView: React.FC<MessagesViewProps> = ({
  token,
  storeId,
  store,
  onSessionInvalid,
  onViewNotice,
  onRead,
  onNavigateNotices,
  onOpenNotifications,
  onNavigateTab,
}) => {
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [error, setError] = useState('');
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [accordions, setAccordions] = useState<Record<string, boolean>>({
    info: false,
    notices: false,
    assets: false,
    privacy: false,
  });
  const [assetTab, setAssetTab] = useState<'media' | 'files' | 'links'>('media');

  const toggleAccordion = (key: string) => {
    setAccordions((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const local = useLocalWork(token);
  // Sent from this device but not yet accepted by DTI. Delivered ones arrive in the thread itself.
  const queued = local.entries.filter((entry) => entry.operation === 'message' && entry.storeId === storeId && entry.state !== 'received')
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const [menuFor, setMenuFor] = useState<number | string | null>(null);
  const [editing, setEditing] = useState<{ id: number; text: string; original: string } | null>(null);
  const [changing, setChanging] = useState(false);
  const [preview, setPreview] = useState<{ url: string; name: string } | null>(null);
  const composer = useDraft(accountFor(token), `message/${storeId}`, { storeId, draft: '', file: null as File | null }, (value) => !!value.draft || !!value.file);
  const { draft, file } = composer.value;
  const setDraft = (next: string) => composer.update((value) => ({ ...value, draft: next }));
  const setFile = (next: File | null) => composer.update((value) => ({ ...value, file: next }));
  const filePreview = useBlobUrl(file?.type.startsWith('image/') ? `${file.name}/${file.size}/${file.lastModified}` : null, async () => file!);
  const [sending, setSending] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const latest = useRef<Conversation | null>(null);
  latest.current = conversation;
  const attachmentCache = useRef(new Map<number, Promise<Blob>>());

  const loadAttachmentBlob = useCallback((messageId: number) => {
    let pending = attachmentCache.current.get(messageId);
    if (!pending) {
      pending = vendorApi.messageAttachment(token, storeId, messageId);
      attachmentCache.current.set(messageId, pending);
    }
    return pending;
  }, [token, storeId]);

  const fail = useCallback((reason: unknown, fallback: string) => {
    if (isSessionInvalid(reason)) return onSessionInvalid();
    setError(apiError(reason, fallback));
  }, [onSessionInvalid]);

  useEffect(() => {
    let active = true;
    setConversation(null); setError('');
    void snapshot<Conversation>(token, `conversation/${storeId}`).then((saved) => { if (active && saved) setConversation((current) => current ?? saved.data); }).catch(storageFailure);
    vendorApi.conversation(token, storeId)
      .then((value) => { if (active) { setConversation(value); onRead(); } })
      .catch((reason) => { if (active) fail(reason, 'Messages could not load. Check your connection and try again.'); });
    return () => { active = false; };
  }, [token, storeId, fail, onRead]);

  useEffect(() => {
    const delivered = (event: Event) => {
      const detail = (event as CustomEvent<{ token: string; operation: string; target: number; result: StoreMessage }>).detail;
      if (detail.token === token && detail.operation === 'message' && detail.target === storeId) setConversation((current) => current && { ...current, messages: mergeMessages(current.messages, [detail.result]) });
    };
    window.addEventListener('vendor-delivered', delivered);
    return () => window.removeEventListener('vendor-delivered', delivered);
  }, [token, storeId]);

  // Poll for new messages while the app is in the foreground.
  useEffect(() => {
    const tick = () => {
      const current = latest.current;
      if (!current || document.visibilityState !== 'visible' || !navigator.onLine) return;
      vendorApi.conversation(token, storeId).then((value) => {
        if (latest.current?.store.id !== storeId) return;
        if (value.messages.at(-1)?.id !== current.messages.at(-1)?.id || noticeSignature(value) !== noticeSignature(current)) onRead();
        // Keep earlier history and anything sent meanwhile; the poll returns only the latest page.
        setConversation((known) => known && { ...value, messages: mergeMessages(known.messages, value.messages), has_more: known.has_more && value.has_more });
      }).catch((reason) => { if (isSessionInvalid(reason)) onSessionInvalid(); });
    };
    const timer = window.setInterval(tick, POLL_MS);
    document.addEventListener('visibilitychange', tick);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', tick); };
  }, [token, storeId, onRead, onSessionInvalid]);

  const messages = useMemo(() => conversation?.messages ?? [], [conversation]);

  const activeNoticeCount = useMemo(() => {
    return conversation?.notices.filter((n) => n.status === 'issued').length ?? 0;
  }, [conversation?.notices]);

  const activeNotice = useMemo(() => {
    return conversation?.notices.find((n) => n.status === 'issued') ?? null;
  }, [conversation?.notices]);

  const mediaList = useMemo(() => {
    return messages
      .filter((m) => m.attachment && !m.deleted_at && m.attachment.mime.startsWith('image/'))
      .map((m) => ({ message: m, attachment: m.attachment! }));
  }, [messages]);

  const fileList = useMemo(() => {
    return messages
      .filter((m) => m.attachment && !m.deleted_at && !m.attachment.mime.startsWith('image/'))
      .map((m) => ({ message: m, attachment: m.attachment! }));
  }, [messages]);

  const displayedMessages = useMemo(() => {
    if (!searchQuery.trim()) return messages;
    const q = searchQuery.toLowerCase();
    return messages.filter(
      (m) =>
        (m.body && m.body.toLowerCase().includes(q)) ||
        (m.attachment && m.attachment.name.toLowerCase().includes(q))
    );
  }, [messages, searchQuery]);

  const handleRefClick = (controlNumber: string) => {
    const notice = conversation?.notices.find(
      (n) => n.control_number === controlNumber || n.control_number?.includes(controlNumber)
    );
    if (notice) {
      onViewNotice(notice.id);
    } else if (onNavigateNotices) {
      onNavigateNotices();
    }
  };

  useEffect(() => { endRef.current?.scrollIntoView?.({ block: 'end' }); }, [messages.length, queued.length]);

  useEffect(() => {
    if (menuFor === null) return;
    const close = (event: Event) => { if (!(event.target as Element).closest?.('.vendor-bubble-actions')) setMenuFor(null); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [menuFor]);

  useEffect(() => {
    if (!preview) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setPreview(null); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [preview]);

  /** Edits and deletes need a connection; the server's copy replaces ours, so the thread shows what DTI sees. */
  const change = async (request: Promise<StoreMessage>) => {
    if (changing) return;
    setChanging(true); setError('');
    try {
      const result = await request;
      setConversation((current) => current && { ...current, messages: mergeMessages(current.messages, [result]) });
      setEditing(null);
    } catch (reason) { fail(reason, 'Your message could not be changed. Check your connection and try again.'); }
    finally { setChanging(false); }
  };

  const saveEdit = (event?: React.SyntheticEvent) => {
    event?.preventDefault();
    const text = editing?.text.trim();
    if (!editing || !text) return;
    if (text === editing.original) return setEditing(null);
    void change(vendorApi.editMessage(token, storeId, editing.id, text));
  };

  const deleteMessage = (message: StoreMessage) => {
    if (window.confirm('Delete this message? DTI Antique will see that a message was deleted.')) void change(vendorApi.deleteMessage(token, storeId, message.id));
  };

  const chooseFile = (candidate?: File) => {
    if (!candidate) return;
    if (!CHAT_ATTACHMENT_TYPES.includes(candidate.type)) return setError('Attach a PDF, JPEG, PNG, or WebP file.');
    if (candidate.size > CHAT_MAX_BYTES) return setError('Attachments must be 5 MB or smaller.');
    setError(''); setFile(candidate);
  };

  const send = async (event?: React.SyntheticEvent) => {
    event?.preventDefault();
    if (sending || (!draft.trim() && !file)) return;
    setSending(true); setError('');
    try {
      await enqueue(token, 'message', storeId, storeId, { body: draft.trim() || undefined, attachment: file ?? undefined }, composer.value.__revision);
      composer.update({ storeId, draft: '', file: null });
      void synchronize(token).catch(storageFailure);
    } catch (reason) { fail(reason, 'Your message could not be sent. Try again when you are online.'); }
    finally { setSending(false); }
  };

  const loadEarlier = () => {
    const first = conversation?.messages[0]?.id;
    if (!first) return;
    vendorApi.conversation(token, storeId, first)
      .then((value) => {
        setConversation((current) => current && { ...current, messages: mergeMessages(current.messages, value.messages), has_more: value.has_more });
        // The server marked this earlier page read; refresh the unread counts shown outside the thread.
        onRead();
      })
      .catch((reason) => fail(reason, 'Earlier messages could not load.'));
  };

  const openAttachment = async (message: StoreMessage) => {
    const opened = window.open('', '_blank');
    try {
      const url = URL.createObjectURL(await vendorApi.messageAttachment(token, storeId, message.id));
      if (opened) opened.location.href = url; else window.location.assign(url);
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (reason) { opened?.close(); fail(reason, 'The attachment could not be opened.'); }
  };

  const messageBubble = (message: StoreMessage) => {
    const mine = message.sender_side === 'vendor';
    const parsed = parseRefTag(message.body ?? null);
    const bubble = (
      <div className={`vendor-bubble ${mine ? 'mine' : 'theirs'}${message.deleted_at ? ' deleted' : ''}`}>
        {!mine && !message.deleted_at && (
          <div className="vendor-bubble-sender-eyebrow" aria-hidden="true">
            <span className="vendor-bubble-sender-name">DTI Antique</span>
            <span className="vendor-bubble-sender-role">Official</span>
          </div>
        )}
        {message.deleted_at ? <p>{mine ? 'You deleted this message' : 'Message deleted'}</p> : editing?.id === message.id ? (
          <form className="vendor-bubble-edit" onSubmit={saveEdit}>
            <textarea
              aria-label="Edit message"
              autoFocus
              rows={2}
              maxLength={CHAT_MAX_BODY}
              disabled={changing}
              value={editing.text}
              onChange={(event) => setEditing({ ...editing, text: event.target.value })}
              onKeyDown={(event) => {
                if (event.key === 'Escape') setEditing(null);
                if (event.key === 'Enter' && !event.shiftKey) saveEdit(event);
              }}
            />
            <div>
              <button type="button" className="btn btn-secondary btn-sm" disabled={changing} onClick={() => setEditing(null)}>Cancel</button>
              <button type="submit" className="btn btn-secondary btn-sm" disabled={changing || !editing.text.trim() || editing.text.trim() === editing.original}>{changing ? 'Saving…' : 'Save'}</button>
            </div>
          </form>
        ) : (
          <>
            {parsed.ref && (
              <button
                type="button"
                className="vendor-bubble-ref-chip"
                onClick={() => handleRefClick(parsed.ref!.controlNumber)}
                title={`Open ${parsed.ref.label}`}
              >
                <FileText size={12} aria-hidden="true" />
                <span>{parsed.ref.label}</span>
                <ExternalLink size={11} aria-hidden="true" />
              </button>
            )}
            {parsed.text && <p>{parsed.text}</p>}
          </>
        )}
        {message.attachment && (() => {
          const file = (
            <button type="button" className="vendor-bubble-file" onClick={() => void openAttachment(message)}>
              <Paperclip size={14} aria-hidden="true" />{message.attachment.name}
            </button>
          );
          return message.attachment.mime.startsWith('image/')
            ? <BubbleImage source={`m${message.id}`} load={() => loadAttachmentBlob(message.id)} name={message.attachment.name} onOpen={(url, name) => setPreview({ url, name })} fallback={file} />
            : file;
        })()}
        <span className="vendor-bubble-meta">
          {mine ? 'You' : 'DTI Antique'} · {formatDate(message.created_at, true)}
          {message.edited_at && !message.deleted_at && ' · Edited'}
          {mine && !message.deleted_at && (message.read_at ? ' · Seen' : ' · Sent')}
        </span>
      </div>
    );
    if (!mine) return <React.Fragment key={`m${message.id}`}>{bubble}</React.Fragment>;
    return (
      <div key={`m${message.id}`} className="vendor-bubble-row">
        {!message.deleted_at && editing?.id !== message.id && (
          <BubbleMenu
            open={menuFor === message.id}
            onToggle={() => setMenuFor(menuFor === message.id ? null : message.id)}
            onClose={() => setMenuFor(null)}
            items={[
              ...(message.body ? [{ label: 'Edit', icon: <Pencil size={15} aria-hidden="true" />, run: () => setEditing({ id: message.id, text: message.body!, original: message.body! }) }] : []),
              { label: 'Delete', icon: <Trash2 size={15} aria-hidden="true" />, run: () => deleteMessage(message) },
            ]}
          />
        )}
        {bubble}
      </div>
    );
  };

  return (
    <section className="v-card vendor-messages" aria-label="Messages with DTI Antique">
      <header className="vendor-messenger-header" aria-label="Conversation with DTI Antique">
        <div className="vendor-messenger-avatar-wrap">
          <img
            src="/branding/dti-logo.png"
            alt="DTI Antique Official Seal"
            className="vendor-messenger-avatar-img"
          />
          <span className="vendor-messenger-status-dot" aria-hidden="true" title="Online" />
        </div>
        <div className="vendor-messenger-header-info">
          <div className="vendor-messenger-name-row">
            <h2 className="vendor-messenger-title">DTI Antique Provincial Office</h2>
            <span className="vendor-messenger-verified-badge" title="Verified DTI Official">
              <ShieldCheck size={15} aria-hidden="true" />
            </span>
          </div>
          <p className="vendor-messenger-subtitle">
            DTI Price Evaluator · <span className="vendor-messenger-online-text">Active now</span>
          </p>
        </div>
        <div className="vendor-messenger-header-actions">
          <button
            type="button"
            className={`vendor-messenger-header-action vendor-inspector-toggle ${inspectorOpen ? 'active' : ''}`}
            onClick={() => setInspectorOpen((prev) => !prev)}
            aria-expanded={inspectorOpen}
            aria-label={inspectorOpen ? 'Hide case details' : 'Show case details'}
            title={inspectorOpen ? 'Hide case details' : 'Show case details'}
          >
            <Info size={15} aria-hidden="true" />
            <span>{inspectorOpen ? 'Hide Details' : 'Case Details'}</span>
          </button>
        </div>
      </header>

      <div className="vendor-messages-body">
        <div className="vendor-messages-chat-pane">
          {searchOpen && (
            <div className="vendor-chat-search-bar" role="search">
              <Search size={15} className="search-icon" aria-hidden="true" />
              <input
                type="search"
                className="vendor-chat-search-input"
                placeholder="Search messages in this thread..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                autoFocus
              />
              {searchQuery && (
                <button
                  type="button"
                  className="vendor-chat-search-clear"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                >
                  <X size={14} aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                className="vendor-chat-search-close"
                onClick={() => {
                  setSearchOpen(false);
                  setSearchQuery('');
                }}
                aria-label="Close search"
              >
                Done
              </button>
            </div>
          )}

          <div className="vendor-messages-thread" aria-live="polite">
            {!conversation && !error && <p className="vendor-messages-empty">Loading messages…</p>}
            {conversation?.has_more && !searchQuery && <button type="button" className="btn btn-secondary btn-sm vendor-messages-more" onClick={loadEarlier}>Load earlier messages</button>}
            {conversation && messages.length === 0 && queued.length === 0 && <p className="vendor-messages-empty">No messages yet. DTI Antique will reply here.</p>}
            {conversation && searchQuery && displayedMessages.length === 0 && (
              <p className="vendor-messages-empty">No messages matching "{searchQuery}"</p>
            )}
            {(() => {
              let lastDateKey = '';
              const items: React.ReactNode[] = [];

              displayedMessages.forEach((message) => {
                const dateKey = new Date(message.created_at).toDateString();
                if (dateKey !== lastDateKey) {
                  lastDateKey = dateKey;
                  items.push(
                    <div key={`date-${dateKey}`} className="vendor-date-divider" role="separator" aria-label={`Messages on ${formatMessageDateGroup(message.created_at)}`}>
                      <span>{formatMessageDateGroup(message.created_at)}</span>
                    </div>
                  );
                }
                items.push(messageBubble(message));
              });

              queued.forEach((entry) => {
                const dateKey = new Date(entry.createdAt).toDateString();
                if (dateKey !== lastDateKey) {
                  lastDateKey = dateKey;
                  items.push(
                    <div key={`date-q-${dateKey}`} className="vendor-date-divider" role="separator" aria-label={`Messages on ${formatMessageDateGroup(entry.createdAt)}`}>
                      <span>{formatMessageDateGroup(entry.createdAt)}</span>
                    </div>
                  );
                }
                const payload = entry.payload as { body?: string; attachment?: File };
                items.push(
                  <div key={entry.uuid} className="vendor-bubble-row">
                    {entry.state !== 'sending' && (
                      <BubbleMenu
                        open={menuFor === entry.uuid}
                        onToggle={() => setMenuFor(menuFor === entry.uuid ? null : entry.uuid)}
                        onClose={() => setMenuFor(null)}
                        items={[{ label: 'Delete', icon: <Trash2 size={15} aria-hidden="true" />, run: () => void local.discard('outbox', entry.uuid) }]}
                      />
                    )}
                    <div className="vendor-bubble mine pending">
                      {payload.body && <p>{payload.body}</p>}
                      {payload.attachment && (() => {
                        const attachment = payload.attachment;
                        const file = <span className="vendor-bubble-file"><Paperclip size={14} aria-hidden="true" />{attachment.name}</span>;
                        return attachment.type.startsWith('image/')
                          ? <BubbleImage source={`q${entry.uuid}`} load={async () => attachment} name={attachment.name} onOpen={(url, name) => setPreview({ url, name })} fallback={file} />
                          : file;
                      })()}
                      <span className="vendor-bubble-meta" role={entry.state === 'attention' ? 'alert' : undefined}>
                        You · {PENDING_LABELS[entry.state]}{entry.state === 'attention' && entry.reason ? ` · ${entry.reason}` : ''}
                      </span>
                    </div>
                  </div>
                );
              });

              return items;
            })()}
            <div ref={endRef} />
          </div>

          {error && <div role="alert" className="portal-error"><AlertTriangle size={16} /><span>{error}</span></div>}
          <p role="status" className={composer.status.startsWith('Save failed') ? undefined : 'sr-only'}>{composer.status}</p>
          {composer.status.startsWith('Save failed') && <button className="btn btn-secondary btn-sm" onClick={composer.retry}>Retry saving draft</button>}

          <form className="vendor-messages-composer" onSubmit={(event) => void send(event)}>
            {file && (
              <span className="vendor-file-chip">
                {filePreview.url ? <img src={filePreview.url} alt="" /> : <Paperclip size={14} aria-hidden="true" />}{file.name}
                <button type="button" onClick={() => setFile(null)} aria-label={`Remove ${file.name}`}><X size={14} /></button>
              </span>
            )}
            <div className="vendor-messages-row">
              <label className="vendor-attach" title="Attach a photo or PDF">
                <Paperclip size={18} aria-hidden="true" />
                <span className="sr-only">Attach a photo or PDF</span>
                <input type="file" disabled={sending || !composer.ready} accept=".pdf,.jpg,.jpeg,.png,.webp,image/*" onChange={(event) => { chooseFile(event.target.files?.[0]); event.target.value = ''; }} />
              </label>
              <label className="vendor-messages-input">
                <span className="sr-only">Message</span>
                <textarea
                  disabled={sending || !composer.ready}
                  rows={1}
                  maxLength={CHAT_MAX_BODY}
                  placeholder="Write a message to DTI Antique"
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.shiftKey) {
                      event.preventDefault();
                      void send(event);
                    }
                  }}
                />
              </label>
              <button
                type="submit"
                className={`btn btn-primary vendor-messages-send ${draft.trim() || file ? 'active' : ''}`}
                aria-label={sending ? 'Saving submission' : 'Send'}
                disabled={sending || !composer.ready || (!draft.trim() && !file)}
              >
                <Send size={16} aria-hidden="true" />
                <span>{sending ? 'Sending…' : 'Send'}</span>
              </button>
            </div>
          </form>
        </div>

        {inspectorOpen && (
          <aside className="vendor-messages-inspector" aria-label="Conversation and Case Details">
            <div className="vendor-inspector-messenger-top">
              <button
                type="button"
                className="vendor-inspector-close-icon"
                onClick={() => setInspectorOpen(false)}
                aria-label="Close conversation details"
                title="Close details"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <div className="vendor-inspector-scroll">
              {/* Centered Messenger Profile Header */}
              <div className="vendor-messenger-profile-card">
                <div className="vendor-messenger-avatar-lg">
                  <img
                    src="/branding/dti-logo.png"
                    alt="DTI Antique Official Seal"
                    className="vendor-messenger-avatar-img-lg"
                  />
                  <span className="vendor-messenger-status-dot-lg" aria-hidden="true" title="Online" />
                </div>

                <h3 className="vendor-messenger-profile-name">
                  DTI Antique Provincial Office
                  <span className="verified-icon-wrap" title="Verified Government Agency">
                    <ShieldCheck size={16} className="verified-icon" aria-hidden="true" />
                  </span>
                </h3>

                <p className="vendor-messenger-profile-status">
                  DTI Price Monitoring Desk · <span className="online-tag">Active now</span>
                </p>

                {/* Quick Messenger Action Icons */}
                <div className="vendor-messenger-action-pills">
                  <button
                    type="button"
                    className="vendor-messenger-pill-btn"
                    onClick={() => (onOpenNotifications ? onOpenNotifications() : null)}
                    title="Notification Alerts & Sound"
                    aria-label="Notification Alerts & Sound"
                  >
                    <div className="pill-circle">
                      <Bell size={18} aria-hidden="true" />
                    </div>
                    <span className="pill-label">Alerts</span>
                  </button>

                  <button
                    type="button"
                    className={`vendor-messenger-pill-btn ${searchOpen ? 'active' : ''}`}
                    onClick={() => {
                      setSearchOpen((prev) => !prev);
                      if (searchOpen) setSearchQuery('');
                    }}
                    title="Search in conversation"
                    aria-label="Search in conversation"
                  >
                    <div className="pill-circle">
                      <Search size={18} aria-hidden="true" />
                    </div>
                    <span className="pill-label">Search</span>
                  </button>
                </div>
              </div>

              {/* Accordion 1: Chat & Store Info */}
              <div className="vendor-accordion-item">
                <button
                  type="button"
                  className="vendor-accordion-header"
                  onClick={() => toggleAccordion('info')}
                  aria-expanded={accordions.info}
                >
                  <span className="accordion-title-wrap">
                    <Building2 size={16} className="accordion-icon" aria-hidden="true" />
                    <span className="accordion-title">Chat & Store Info</span>
                  </span>
                  {accordions.info ? <ChevronDown size={17} aria-hidden="true" /> : <ChevronRight size={17} aria-hidden="true" />}
                </button>
                {accordions.info && (
                  <div className="vendor-accordion-body">
                    <div className="vendor-info-field">
                      <span className="info-label">Monitored Store</span>
                      <span className="info-val strong">{store?.store_name ?? conversation?.store.store_name ?? 'Establishment'}</span>
                    </div>
                    <div className="vendor-info-field">
                      <span className="info-label">DTI / SEC Number</span>
                      <span className="info-val">{store?.dti_sec_number ?? 'DTI Antique Registered'}</span>
                    </div>
                    <div className="vendor-info-field">
                      <span className="info-label">Provincial Jurisdiction</span>
                      <span className="info-val">{store?.address ?? conversation?.store.address ?? 'San Jose de Buenavista, Antique'}</span>
                    </div>
                    <div className="vendor-info-field">
                      <span className="info-label">Regulatory Standing</span>
                      <span className={`compliance-tag ${store?.compliance_status?.toLowerCase() ?? 'in_good_standing'}`}>
                        {store?.compliance_status === 'SHOW_CAUSE_ISSUED' ? 'Show Cause Issued' : store?.compliance_status === 'UNDER_INQUIRY' ? 'Under Inquiry' : 'In Good Standing'}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* Accordion 2: Regulatory Notices & Orders */}
              <div className="vendor-accordion-item">
                <button
                  type="button"
                  className="vendor-accordion-header"
                  onClick={() => toggleAccordion('notices')}
                  aria-expanded={accordions.notices}
                >
                  <span className="accordion-title-wrap">
                    <Scale size={16} className="accordion-icon" aria-hidden="true" />
                    <span className="accordion-title">Regulatory Notices & Orders</span>
                  </span>
                  <span className="accordion-right">
                    {activeNoticeCount > 0 && <span className="vendor-inspector-badge warn">{activeNoticeCount} active</span>}
                    {accordions.notices ? <ChevronDown size={17} aria-hidden="true" /> : <ChevronRight size={17} aria-hidden="true" />}
                  </span>
                </button>
                {accordions.notices && (
                  <div className="vendor-accordion-body">
                    {activeNotice ? (
                      <div className="vendor-inspector-notice-box">
                        <div className="notice-box-top">
                          <span className="badge badge-navy">{activeNotice.notice_type === 'SCO' ? 'Show Cause Order' : 'Letter of Inquiry'}</span>
                          <strong className="notice-control-number">{activeNotice.control_number}</strong>
                        </div>
                        <div className="notice-box-deadline">
                          <Clock size={13} aria-hidden="true" />
                          <span>Due: {formatDate(activeNotice.due_date_timestamp, true)}</span>
                        </div>
                        <p className="notice-box-basis">Issued under Philippine Price Act (R.A. 7581) / Consumer Act (R.A. 7394).</p>
                        <div className="notice-box-actions">
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => onViewNotice(activeNotice.id)}
                          >
                            <FileText size={14} aria-hidden="true" />
                            <span>View Notice PDF</span>
                          </button>
                          {onNavigateNotices && (
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={onNavigateNotices}
                            >
                              <span>Manage in Notices</span>
                              <ExternalLink size={13} aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="vendor-inspector-empty">
                        <ShieldCheck size={24} className="empty-check" aria-hidden="true" />
                        <p>No active regulatory inquiries or show cause orders currently open for this store.</p>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Accordion 3: Media, files and links */}
              <div className="vendor-accordion-item">
                <button
                  type="button"
                  className="vendor-accordion-header"
                  onClick={() => toggleAccordion('assets')}
                  aria-expanded={accordions.assets}
                >
                  <span className="accordion-title-wrap">
                    <Paperclip size={16} className="accordion-icon" aria-hidden="true" />
                    <span className="accordion-title">Media, files and links</span>
                  </span>
                  {accordions.assets ? <ChevronDown size={17} aria-hidden="true" /> : <ChevronRight size={17} aria-hidden="true" />}
                </button>
                {accordions.assets && (
                  <div className="vendor-accordion-body">
                    <div className="vendor-asset-tabs" role="tablist">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={assetTab === 'media'}
                        className={`vendor-asset-tab ${assetTab === 'media' ? 'active' : ''}`}
                        onClick={() => setAssetTab('media')}
                      >
                        <ImageIcon size={13} aria-hidden="true" />
                        <span>Media ({mediaList.length})</span>
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={assetTab === 'files'}
                        className={`vendor-asset-tab ${assetTab === 'files' ? 'active' : ''}`}
                        onClick={() => setAssetTab('files')}
                      >
                        <FileText size={13} aria-hidden="true" />
                        <span>Files ({fileList.length})</span>
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={assetTab === 'links'}
                        className={`vendor-asset-tab ${assetTab === 'links' ? 'active' : ''}`}
                        onClick={() => setAssetTab('links')}
                      >
                        <ExternalLink size={13} aria-hidden="true" />
                        <span>Links</span>
                      </button>
                    </div>

                    {assetTab === 'media' && (
                      <div className="vendor-asset-content">
                        {mediaList.length > 0 ? (
                          <div className="vendor-media-grid">
                            {mediaList.map(({ message, attachment }) => (
                              <div
                                key={`media-${message.id}`}
                                className="vendor-media-thumb"
                              >
                                <GalleryImage
                                  source={`media-thumb-${message.id}`}
                                  load={() => loadAttachmentBlob(message.id)}
                                  name={attachment.name}
                                  onOpen={(url, name) => setPreview({ url, name })}
                                  fallback={<ImageIcon size={20} />}
                                />
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="vendor-inspector-empty-text">No photos or images shared in this chat yet.</p>
                        )}
                      </div>
                    )}

                    {assetTab === 'files' && (
                      <div className="vendor-asset-content">
                        {fileList.length > 0 ? (
                          <ul className="vendor-inspector-files-list">
                            {fileList.map(({ message, attachment }) => (
                              <li key={`file-${message.id}`} className="vendor-inspector-file-item">
                                <button
                                  type="button"
                                  className="vendor-inspector-file-btn"
                                  onClick={() => void openAttachment(message)}
                                  title={`Download ${attachment.name}`}
                                >
                                  <FileText size={15} className="file-icon doc" aria-hidden="true" />
                                  <div className="file-info">
                                    <span className="file-name">{attachment.name}</span>
                                    <span className="file-sub">
                                      {message.sender_side === 'vendor' ? 'You' : 'DTI Antique'} · {formatDate(message.created_at)}
                                    </span>
                                  </div>
                                  <Download size={13} className="file-download-icon" aria-hidden="true" />
                                </button>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="vendor-inspector-empty-text">No documents or PDFs shared in this chat yet.</p>
                        )}
                      </div>
                    )}

                    {assetTab === 'links' && (
                      <div className="vendor-asset-content">
                        <ul className="vendor-links-list">
                          <li>
                            <button
                              type="button"
                              className="vendor-link-item"
                              onClick={() => (onNavigateTab ? onNavigateTab('srp') : null)}
                            >
                              <div className="link-icon-wrap"><BookOpen size={15} aria-hidden="true" /></div>
                              <div className="link-text">
                                <span className="link-title">Official SRP Catalog</span>
                                <span className="link-desc">Prevailing price ceilings in Antique</span>
                              </div>
                              <ExternalLink size={13} className="link-ext" aria-hidden="true" />
                            </button>
                          </li>
                          <li>
                            <button
                              type="button"
                              className="vendor-link-item"
                              onClick={() =>
                                onNavigateNotices
                                  ? onNavigateNotices()
                                  : onNavigateTab
                                  ? onNavigateTab('notices')
                                  : null
                              }
                            >
                              <div className="link-icon-wrap"><Scale size={15} aria-hidden="true" /></div>
                              <div className="link-text">
                                <span className="link-title">Formal Notices & Orders</span>
                                <span className="link-desc">Statutory inquiry repository</span>
                              </div>
                              <ExternalLink size={13} className="link-ext" aria-hidden="true" />
                            </button>
                          </li>
                          <li>
                            <button
                              type="button"
                              className="vendor-link-item"
                              onClick={() => (onNavigateTab ? onNavigateTab('profile') : null)}
                            >
                              <div className="link-icon-wrap"><Building2 size={15} aria-hidden="true" /></div>
                              <div className="link-text">
                                <span className="link-title">Establishment Profile</span>
                                <span className="link-desc">Registered details and representative</span>
                              </div>
                              <ExternalLink size={13} className="link-ext" aria-hidden="true" />
                            </button>
                          </li>
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Accordion 4: Privacy & regulatory support */}
              <div className="vendor-accordion-item">
                <button
                  type="button"
                  className="vendor-accordion-header"
                  onClick={() => toggleAccordion('privacy')}
                  aria-expanded={accordions.privacy}
                >
                  <span className="accordion-title-wrap">
                    <Shield size={16} className="accordion-icon" aria-hidden="true" />
                    <span className="accordion-title">Privacy & regulatory support</span>
                  </span>
                  {accordions.privacy ? <ChevronDown size={17} aria-hidden="true" /> : <ChevronRight size={17} aria-hidden="true" />}
                </button>
                {accordions.privacy && (
                  <div className="vendor-accordion-body">
                    <div className="vendor-support-card">
                      <div className="support-row">
                        <Phone size={14} className="support-icon" aria-hidden="true" />
                        <div>
                          <span className="support-label">DTI Direct Consumer Hotline</span>
                          <span className="support-val">1-DTI (1-384)</span>
                        </div>
                      </div>
                      <div className="support-row">
                        <Mail size={14} className="support-icon" aria-hidden="true" />
                        <div>
                          <span className="support-label">Provincial Desk Email</span>
                          <span className="support-val">cpo.antique@dti.gov.ph</span>
                        </div>
                      </div>
                      <div className="support-note">
                        <ShieldCheck size={14} aria-hidden="true" />
                        <p>Official communication under R.A. 7581 (Price Act). Exchanged media and messages are archived in the tamper-proof vault with cryptographic verification.</p>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </aside>
        )}
      </div>

      {preview && (
        <div className="vendor-lightbox" role="dialog" aria-modal="true" aria-label="Image preview" onClick={() => setPreview(null)}>
          <div className="vendor-lightbox-bar" onClick={(event) => event.stopPropagation()}>
            <span>{preview.name}</span>
            <button type="button" aria-label="Open original in new tab" onClick={() => window.open(preview.url, '_blank')}><ExternalLink size={18} aria-hidden="true" /></button>
            <button type="button" autoFocus aria-label="Close image preview" onClick={() => setPreview(null)}><X size={20} aria-hidden="true" /></button>
          </div>
          <img src={preview.url} alt={preview.name} onClick={(event) => event.stopPropagation()} />
        </div>
      )}
    </section>
  );
};
