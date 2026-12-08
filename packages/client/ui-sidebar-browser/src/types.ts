/** Type-only Electron bridge declarations shared by the desktop shell and browser provider. */
import type { Branded } from '@deepseek-ai/dsh-brand'

/** Main-issued identity of one guest reservation. */
export type DesktopBrowserLeaseId = Branded<'DesktopBrowserLeaseId'>

/**
 * Opaque key for reopening a persistent guest partition in the same workspace.
 * Store it privately and pass it back to the bridge after restart.
 */
export type DesktopBrowserStorageId = Branded<'DesktopBrowserStorageId'>

export interface DesktopBrowserAcquireOptions {
  /** Request new persistent storage with true, or reopen it with its previous ID. */
  readonly persistent?: true | DesktopBrowserStorageId
}

/** A guest's approved storage partition. */
export interface DesktopBrowserReservation {
  readonly lease: DesktopBrowserLeaseId
  readonly partition: string
  /** Present for a persistent partition, including on subsequent acquisitions. */
  readonly storageId?: DesktopBrowserStorageId
}

/** Main-approved request to open an HTTP(S) page from an existing guest. */
export interface DesktopBrowserOpenRequest {
  readonly lease: DesktopBrowserLeaseId
  readonly url: string
}

/** Origin-scoped operations; no Electron objects or arbitrary IPC cross this interface. */
export interface DesktopBrowserBridge {
  /**
   * @param workspace - stable storage identity chosen by the caller.
   * @param options - optional request for new or previously allocated persistent storage.
   * @returns one approved guest reservation.
   */
  acquire(workspace: string, options?: DesktopBrowserAcquireOptions): Promise<DesktopBrowserReservation>
  /** @param lease - the caller's reservation. @returns after its guest has been destroyed. */
  release(lease: DesktopBrowserLeaseId): Promise<void>
  /** @param lease - originating guest. @param listener - approved URL consumer. @returns unsubscribe callback. */
  onOpenRequested(lease: DesktopBrowserLeaseId, listener: (url: string) => void): () => void
}
