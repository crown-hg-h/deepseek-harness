import { EventEmitter } from 'node:events'
import type { BrowserWindow, WebContents } from 'electron'
import { beforeEach, expect, it, vi } from 'vitest'
import { DESKTOP_IPC } from '../src/ipc.ts'

const electron = vi.hoisted(() => {
  const makeSession = () => ({
    setPermissionRequestHandler: vi.fn(),
    setPermissionCheckHandler: vi.fn(),
    setDevicePermissionHandler: vi.fn(),
    setDisplayMediaRequestHandler: vi.fn(),
    on: vi.fn(),
    webRequest: { onBeforeRequest: vi.fn() },
  })
  const sessions = new Map<string, ReturnType<typeof makeSession>>()
  return {
    sessions,
    app: { isPackaged: true },
    session: {
      fromPartition(partition: string) {
        const found = sessions.get(partition)
        if (found !== undefined) return found
        const created = makeSession()
        sessions.set(partition, created)
        return created
      },
    },
    ipcRenderer: { on: vi.fn(), invoke: vi.fn() },
  }
})
vi.mock('electron', () => electron)

const { DesktopBrowserGuests } = await import('../src/browser-guests.ts')
const { createDesktopBrowserBridge } = await import('../src/preload-browser.ts')

beforeEach(() => {
  electron.sessions.clear()
  vi.clearAllMocks()
})

const owner = () => new EventEmitter() as WebContents

it('reuses the default workspace partition only within a guest manager lifetime', () => {
  const first = new DesktopBrowserGuests(() => undefined)
  const next = new DesktopBrowserGuests(() => undefined)
  const initial = first.acquire(owner(), 'workspace')
  expect(first.acquire(owner(), 'workspace').partition).toBe(initial.partition)
  expect(initial).not.toHaveProperty('storageId')
  expect(initial.partition).not.toMatch(/^persist:/)
  expect(next.acquire(owner(), 'workspace').partition).not.toBe(initial.partition)
})

it('reopens storage with the same workspace and ID and isolates new allocations', async () => {
  const first = new DesktopBrowserGuests(() => undefined)
  const firstOwner = owner()
  const initial = first.acquire(firstOwner, 'plugin-workspace', { persistent: true })
  expect(initial.storageId).toBeDefined()
  expect(initial.partition).toMatch(/^persist:dsh-sidebar-browser-[0-9a-f]{64}$/)
  expect(initial.partition).not.toContain(String(initial.storageId))
  await first.release(firstOwner, initial.lease)
  const next = new DesktopBrowserGuests(() => undefined)
  const reopened = next.acquire(owner(), 'plugin-workspace', { persistent: initial.storageId })
  expect(reopened).toEqual({ ...initial, lease: expect.any(String) })
  expect(reopened.lease).not.toBe(initial.lease)
  expect(next.acquire(owner(), 'plugin-workspace', { persistent: true }).partition).not.toBe(initial.partition)
  expect(next.acquire(owner(), 'other-workspace', { persistent: initial.storageId }).partition).not.toBe(initial.partition)
  expect(next.acquire(owner(), 'plugin-workspace').partition).not.toBe(initial.partition)
  next.acquire(owner(), 'plugin-workspace', { persistent: initial.storageId })
  expect(electron.sessions.get(reopened.partition)?.webRequest.onBeforeRequest).toHaveBeenCalledTimes(2)
})

it.each([null, true, [], { persistent: false }, { persistent: 'persist:arbitrary' }])(
  'rejects malformed persistence requests before allocating a session (%j)',
  (options) => {
    const guests = new DesktopBrowserGuests(() => undefined)
    expect(() => guests.acquire(owner(), 'plugin-workspace', options)).toThrow()
    expect(electron.sessions.size).toBe(0)
  },
)

it('admits only the partition bound to the lease and applies the guest sandbox', () => {
  const guests = new DesktopBrowserGuests(() => undefined)
  const contents = owner()
  guests.bind({ webContents: contents } as BrowserWindow, vi.fn())
  const reservation = guests.acquire(contents, 'plugin-workspace', { persistent: true })
  const other = guests.acquire(contents, 'plugin-workspace', { persistent: true })
  const event = { preventDefault: vi.fn() }
  const src = `about:blank#${reservation.lease}`
  contents.emit('will-attach-webview', event, {}, { src, partition: other.partition })
  expect(event.preventDefault).toHaveBeenCalledOnce()
  event.preventDefault.mockClear()
  const preferences = { nodeIntegration: true, sandbox: false, webSecurity: false }
  contents.emit('will-attach-webview', event, preferences, { src, partition: reservation.partition })
  expect(event.preventDefault).not.toHaveBeenCalled()
  expect(preferences).toMatchObject({
    partition: reservation.partition,
    nodeIntegration: false,
    contextIsolation: true,
    sandbox: true,
    webSecurity: true,
  })
})

it('forwards the optional persistence request through the desktop preload bridge', async () => {
  const bridge = createDesktopBrowserBridge()
  await bridge.acquire('plugin-workspace', { persistent: true })
  expect(electron.ipcRenderer.invoke).toHaveBeenCalledWith(DESKTOP_IPC.browserAcquire, 'plugin-workspace', { persistent: true })
})
