import { configure, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { adminApi } from '../../services/adminApi'
import type { ConversationThread } from '../../types/admin'
import { StoreCommunications } from './StoreCommunications'

vi.mock('../../services/adminApi', () => ({
  adminApi: {
    getConversations: vi.fn(),
    getConversation: vi.fn(),
    sendStoreMessage: vi.fn(),
    getMessageAttachment: vi.fn(),
    editStoreMessage: vi.fn(),
    deleteStoreMessage: vi.fn(),
  },
}))

configure({ asyncUtilTimeout: 5000 })

const api = vi.mocked(adminApi)

const thread = (overrides: Partial<ConversationThread> = {}): ConversationThread => ({
  store: { id: 7, store_name: 'Antique Grocery', address: 'San Jose', linked: true, vendor: { id: 3, name: 'Maria', email: 'maria@shop.test', is_active: true } },
  messages: [
    { id: 1, sender_side: 'vendor', sender_name: 'Maria', vendor_user_id: 3, body: 'Supplier raised prices.', read_at: null, created_at: '2026-09-28T01:00:00Z', attachment: null },
  ],
  notices: [
    { id: 11, notice_type: 'LOI', control_number: 'LOI-2026-000011', status: 'issued', delivery_state: 'received', preceding_notice_id: null, created_at: '2026-09-27T00:00:00Z', issued_at: '2026-09-27T02:00:00Z', delivered_at: '2026-09-27T03:00:00Z', due_date_timestamp: '2026-10-01T01:00:00Z', response_received_at: null, closed_at: null, cancelled_at: null },
  ],
  has_more: false,
  eligible_records: [{ id: 42, client_uuid: 'uuid', finalized_at: '2026-09-26T00:00:00Z', eligible_item_count: 2 }],
  ...overrides,
})

describe('StoreCommunications', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    window.history.replaceState({}, '', '/?module=communications')
    api.getConversations.mockResolvedValue({ data: [
      { id: 7, store_name: 'Antique Grocery', address: 'San Jose', linked: true, vendor: { id: 3, name: 'Maria', email: 'maria@shop.test', is_active: true }, unread_count: 2, open_notice_count: 1, last_message: { sender_side: 'vendor', created_at: '2026-09-28T01:00:00Z', preview: 'Supplier raised prices.' } },
      { id: 8, store_name: 'Old Store', address: 'Sibalom', linked: false, vendor: null, unread_count: 0, open_notice_count: 0, last_message: null },
    ], current_page: 1, last_page: 1, total: 2 })
  })

  it('lists stores with unread counts and shows direct messages in thread', async () => {
    api.getConversation.mockResolvedValue(thread())
    const user = userEvent.setup()
    render(<StoreCommunications />)

    const list = await screen.findByRole('complementary', { name: 'Store conversations' })
    expect(await within(list).findByLabelText('2 unread')).toBeInTheDocument()
    expect(within(list).getByText('Unlinked')).toBeInTheDocument()

    await user.click(within(list).getByRole('button', { name: /Antique Grocery/ }))
    expect(await screen.findByText('Supplier raised prices.', { selector: 'p' })).toBeInTheDocument()
    // Notice cards are not in the chat stream
    expect(screen.queryByRole('article', { name: /Letter of Inquiry LOI-2026-000011/ })).not.toBeInTheDocument()
    expect(within(list).queryByLabelText('2 unread')).not.toBeInTheDocument()
  })

  it('edits and deletes only the messages this staff member sent', async () => {
    const own = { id: 2, sender_side: 'dti' as const, sender_name: 'Evaluator', vendor_user_id: 3, body: 'Reply by Friday.', read_at: null, created_at: '2026-09-28T02:00:00Z', attachment: null, can_modify: true }
    const colleague = { ...own, id: 3, sender_name: 'Second Evaluator', body: 'Noted by the office.', created_at: '2026-09-28T03:00:00Z', can_modify: false }
    api.getConversation.mockResolvedValue(thread({ messages: [...thread().messages, own, colleague] }))
    api.editStoreMessage.mockResolvedValue({ ...own, body: 'Reply by Monday.', edited_at: '2026-09-28T04:00:00Z' })
    api.deleteStoreMessage.mockResolvedValue({ ...own, body: null, deleted_at: '2026-09-28T05:00:00Z', can_modify: false })
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const user = userEvent.setup()
    render(<StoreCommunications />)
    await user.click(await screen.findByRole('button', { name: /Antique Grocery/ }))

    await screen.findByText('Reply by Friday.')
    expect(screen.getAllByRole('button', { name: 'Message options' })).toHaveLength(1)

    await user.click(screen.getByRole('button', { name: 'Message options' }))
    await user.click(screen.getByRole('menuitem', { name: 'Edit' }))
    const editor = screen.getByLabelText('Edit message')
    await user.clear(editor)
    await user.type(editor, 'Reply by Monday.')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(api.editStoreMessage).toHaveBeenCalledWith(7, 2, 'Reply by Monday.')
    expect(await screen.findByText('Reply by Monday.')).toBeInTheDocument()
    expect(screen.getByText(/Edited/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Message options' }))
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }))
    expect(api.deleteStoreMessage).toHaveBeenCalledWith(7, 2)
    expect(await screen.findByText('Message deleted')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Message options' })).not.toBeInTheDocument()
  })

  it('sends a message and appends it to the thread', async () => {
    api.getConversation.mockResolvedValue(thread())
    api.sendStoreMessage.mockResolvedValue({ id: 2, sender_side: 'dti', sender_name: 'Evaluator', vendor_user_id: 3, body: 'Please send the invoice.', read_at: null, created_at: '2026-09-28T02:00:00Z', attachment: null })
    const user = userEvent.setup()
    render(<StoreCommunications />)
    await user.click(await screen.findByRole('button', { name: /Antique Grocery/ }))

    await user.type(await screen.findByLabelText('Message'), 'Please send the invoice.')
    await user.click(screen.getByRole('button', { name: 'Send' }))

    expect(api.sendStoreMessage).toHaveBeenCalledWith(7, { body: 'Please send the invoice.', attachment: undefined })
    expect(await screen.findByText('Please send the invoice.', { selector: 'p' })).toBeInTheDocument()
    expect(screen.getByLabelText('Message')).toHaveValue('')
  })

  it('swaps body to Formal Notices & Responses and hands off to Legal Actions', async () => {
    api.getConversation.mockResolvedValue(thread())
    const onNavigate = vi.fn()
    const user = userEvent.setup()
    render(<StoreCommunications onNavigate={onNavigate} />)
    await user.click(await screen.findByRole('button', { name: /Antique Grocery/ }))

    // Switch to Formal Notices & Responses view via header action button
    await user.click(screen.getByRole('button', { name: /Formal Notices & Responses/ }))
    const filings = screen.getByRole('region', { name: 'Formal Notices & Responses' })
    expect(within(filings).getByText('LOI-2026-000011')).toBeInTheDocument()

    // Header button altered to Direct Messages
    const backToMessagesBtn = screen.getByRole('button', { name: /Direct Messages/ })
    expect(backToMessagesBtn).toBeInTheDocument()

    // Clicking it swaps back to direct messages view
    await user.click(backToMessagesBtn)
    expect(screen.getByLabelText('Message')).toBeInTheDocument()

    // Switch back to filings view to test legal actions handoff
    await user.click(screen.getByRole('button', { name: /Formal Notices & Responses/ }))
    const filingsAgain = screen.getByRole('region', { name: 'Formal Notices & Responses' })
    await user.click(within(filingsAgain).getByRole('button', { name: 'Open in Legal Actions' }))
    expect(onNavigate).toHaveBeenLastCalledWith('legal_actions', { source_notice: 11 })
  })

  it('keeps an unlinked store read-only', async () => {
    api.getConversation.mockResolvedValue(thread({ store: { id: 8, store_name: 'Old Store', address: 'Sibalom', linked: false, vendor: null }, messages: [], notices: [], eligible_records: [] }))
    const user = userEvent.setup()
    render(<StoreCommunications />)
    await user.click(await screen.findByRole('button', { name: /Old Store/ }))

    expect(await screen.findByText(/conversation is read-only/i)).toBeInTheDocument()
    expect(screen.queryByLabelText('Message')).not.toBeInTheDocument()
  })

  it('rejects unsupported attachment types before upload', async () => {
    api.getConversation.mockResolvedValue(thread())
    const user = userEvent.setup({ applyAccept: false })
    render(<StoreCommunications />)
    await user.click(await screen.findByRole('button', { name: /Antique Grocery/ }))

    await user.upload(await screen.findByLabelText('Attach a file'), new File(['x'], 'run.exe', { type: 'application/x-msdownload' }))
    expect(await screen.findByText('Attach a PDF, JPEG, PNG, or WebP file.')).toBeInTheDocument()
    await waitFor(() => expect(api.sendStoreMessage).not.toHaveBeenCalled())
  })

  it('names the vendor on DTI messages and loads earlier history on request', async () => {
    api.getConversation.mockResolvedValueOnce(thread({
      has_more: true,
      messages: [{ id: 50, sender_side: 'dti', sender_name: 'Evaluator', vendor_name: 'Maria', vendor_user_id: 3, body: 'Latest', read_at: null, created_at: '2026-09-28T03:00:00Z', attachment: null }],
    })).mockResolvedValueOnce(thread({
      has_more: false, notices: [],
      messages: [{ id: 10, sender_side: 'vendor', sender_name: 'Maria', vendor_user_id: 3, body: 'Oldest', read_at: null, created_at: '2026-09-01T03:00:00Z', attachment: null }],
    }))
    const user = userEvent.setup()
    render(<StoreCommunications />)
    await user.click(await screen.findByRole('button', { name: /Antique Grocery/ }))

    expect(await screen.findByText(/Evaluator → Maria/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Load earlier messages' }))
    expect(api.getConversation).toHaveBeenLastCalledWith(7, 50)
    expect(await screen.findByText('Oldest', { selector: 'p' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Load earlier messages' })).not.toBeInTheDocument()
  })

  it('keeps a just-sent message when an older poll response arrives afterwards', async () => {
    api.getConversation.mockResolvedValue(thread())
    api.sendStoreMessage.mockResolvedValue({ id: 99, sender_side: 'dti', sender_name: 'Evaluator', vendor_user_id: 3, body: 'Sent just now', read_at: null, created_at: '2026-09-28T04:00:00Z', attachment: null })
    const user = userEvent.setup()
    render(<StoreCommunications />)
    await user.click(await screen.findByRole('button', { name: /Antique Grocery/ }))
    await user.type(await screen.findByLabelText('Message'), 'Sent just now')
    await user.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByText('Sent just now', { selector: 'p' })).toBeInTheDocument()

    document.dispatchEvent(new Event('visibilitychange'))
    await waitFor(() => expect(api.getConversation).toHaveBeenCalledTimes(2))
    expect(await screen.findByText('Supplier raised prices.', { selector: 'p' })).toBeInTheDocument()
    expect(screen.getByText('Sent just now', { selector: 'p' })).toBeInTheDocument()
  })

  it('pinpoints a notice and swaps body between messages and filings', async () => {
    api.getConversation.mockResolvedValue(thread())
    api.sendStoreMessage.mockResolvedValue({
      id: 10,
      sender_side: 'dti',
      sender_name: 'Evaluator',
      vendor_user_id: 3,
      body: '[Ref: LOI-2026-000011] Please submit distributor receipt.',
      read_at: null,
      created_at: '2026-09-28T02:00:00Z',
      attachment: null,
    })
    const user = userEvent.setup()
    render(<StoreCommunications />)
    await user.click(await screen.findByRole('button', { name: /Antique Grocery/ }))

    // Switch to Formal Notices view via header action button
    await user.click(screen.getByRole('button', { name: /Formal Notices & Responses/ }))
    const filings = screen.getByRole('region', { name: 'Formal Notices & Responses' })
    expect(within(filings).getByText('LOI-2026-000011')).toBeInTheDocument()

    // Click Pinpoint Notice in Chat -> swaps body back to messages view!
    await user.click(within(filings).getByRole('button', { name: 'Pinpoint Notice in Chat' }))

    // Verify view is back to messages with pinpoint banner
    expect(screen.getByLabelText('Message')).toBeInTheDocument()
    expect(screen.getByText(/Pinpointing Formal Notice:/)).toBeInTheDocument()
    expect(within(screen.getByText(/Pinpointing Formal Notice:/).parentElement!).getByText('LOI-2026-000011')).toBeInTheDocument()

    // Type and send
    await user.type(screen.getByLabelText('Message'), 'Please submit distributor receipt.')
    await user.click(screen.getByRole('button', { name: 'Send' }))

    expect(api.sendStoreMessage).toHaveBeenCalledWith(7, {
      body: '[Ref: LOI-2026-000011] Please submit distributor receipt.',
      attachment: undefined,
    })

    // Check clickable chip
    const chip = await screen.findByRole('button', { name: /LOI-2026-000011/ })
    expect(chip).toBeInTheDocument()
    expect(screen.getByText('Please submit distributor receipt.', { selector: 'p' })).toBeInTheDocument()

    // Clicking the chip in chat swaps body back to Formal Notices & Responses view!
    await user.click(chip)
    expect(screen.getByRole('region', { name: 'Formal Notices & Responses' })).toBeInTheDocument()
  })

  it('displays vendor response in filings view and allows pinpointing it', async () => {
    api.getConversation.mockResolvedValue(thread({
      notices: [
        {
          id: 11,
          notice_type: 'LOI',
          control_number: 'LOI-2026-000011',
          status: 'response_received',
          delivery_state: 'received',
          preceding_notice_id: null,
          created_at: '2026-09-27T00:00:00Z',
          issued_at: '2026-09-27T02:00:00Z',
          delivered_at: '2026-09-27T03:00:00Z',
          due_date_timestamp: '2026-10-01T01:00:00Z',
          response_received_at: '2026-09-29T02:00:00Z',
          response_text: 'Wholesale prices rose from our supplier.',
          response_reason_category: 'WHOLESALE_HIKE',
          response_channel: 'portal',
          closed_at: null,
          cancelled_at: null,
        },
      ],
    }))
    const user = userEvent.setup()
    render(<StoreCommunications />)
    await user.click(await screen.findByRole('button', { name: /Antique Grocery/ }))

    await user.click(screen.getByRole('button', { name: /Formal Notices & Responses/ }))
    const filings = screen.getByRole('region', { name: 'Formal Notices & Responses' })
    expect(within(filings).getByText('Establishment Response')).toBeInTheDocument()
    expect(within(filings).getByText('Wholesale prices rose from our supplier.')).toBeInTheDocument()

    // Pinpoint response in chat
    await user.click(within(filings).getByRole('button', { name: 'Pinpoint Response in Chat' }))
    expect(screen.getByLabelText('Message')).toBeInTheDocument()
    expect(screen.getByText(/Pinpointing Vendor Response to:/)).toBeInTheDocument()
  })

  it('filters conversations by All, Unread, and With Letters', async () => {
    const user = userEvent.setup()
    render(<StoreCommunications />)

    const list = await screen.findByRole('complementary', { name: 'Store conversations' })
    expect(await within(list).findByRole('button', { name: /Antique Grocery/ })).toBeInTheDocument()
    expect(within(list).getByRole('button', { name: /Old Store/ })).toBeInTheDocument()

    // Filter to Unread
    await user.click(within(list).getByRole('tab', { name: /Unread/ }))
    expect(within(list).getByRole('button', { name: /Antique Grocery/ })).toBeInTheDocument()
    expect(within(list).queryByRole('button', { name: /Old Store/ })).not.toBeInTheDocument()

    // Filter to Letters
    await user.click(within(list).getByRole('tab', { name: /^Letters/ }))
    expect(within(list).getByRole('button', { name: /Antique Grocery/ })).toBeInTheDocument()
    expect(within(list).queryByRole('button', { name: /Old Store/ })).not.toBeInTheDocument()

    // Filter back to All
    await user.click(within(list).getByRole('tab', { name: /All/ }))
    expect(within(list).getByRole('button', { name: /Antique Grocery/ })).toBeInTheDocument()
    expect(within(list).getByRole('button', { name: /Old Store/ })).toBeInTheDocument()
  })
})
