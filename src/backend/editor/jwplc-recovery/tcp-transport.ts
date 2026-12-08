/**
 * JWPLC Edition — Modbus TCP transport for the JWPLC network upload
 * (`src/backend/shared/jwplc-recovery/network-upload.ts`). One request at a
 * time, MBAP framing with reassembly (a reply may arrive split or joined), unit
 * id 0 like the editor's debugger.
 */

import { Socket } from 'net'

import type { RecoveryTransport } from '../../shared/jwplc-recovery/network-upload'

const MODBUS_TCP_PORT = 502
const CONNECT_TIMEOUT_MS = 3000

export function connectJwplcRecoveryTransport(ip: string, port = MODBUS_TCP_PORT): Promise<RecoveryTransport> {
  return new Promise((resolve, reject) => {
    const socket = new Socket()
    let buffer = new Uint8Array(0)
    let transactionId = 0
    let pending: {
      id: number
      resolve(pdu: Uint8Array): void
      reject(error: Error): void
      timer: NodeJS.Timeout
    } | null = null

    const fail = (error: Error) => {
      if (!pending) return
      clearTimeout(pending.timer)
      const { reject: rejectPending } = pending
      pending = null
      rejectPending(error)
    }

    const connectTimer = setTimeout(() => {
      socket.destroy()
      reject(new Error(`Connection to ${ip}:${port} timed out`))
    }, CONNECT_TIMEOUT_MS)

    socket.setNoDelay(true)
    socket.once('error', (error) => {
      clearTimeout(connectTimer)
      reject(error)
    })
    socket.on('error', (error) => fail(error))
    socket.on('close', () => fail(new Error('Connection closed by the JWPLC')))
    socket.on('data', (chunk: Buffer) => {
      const merged = new Uint8Array(buffer.length + chunk.byteLength)
      merged.set(buffer)
      merged.set(new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength), buffer.length)
      buffer = merged
      while (buffer.length >= 7) {
        const length = (buffer[4] << 8) | buffer[5]
        if (buffer.length < 6 + length) break
        const frame = buffer.subarray(0, 6 + length)
        buffer = buffer.subarray(6 + length)
        if (pending && ((frame[0] << 8) | frame[1]) === pending.id) {
          clearTimeout(pending.timer)
          const { resolve: resolvePending } = pending
          pending = null
          resolvePending(new Uint8Array(frame.subarray(7)))
        }
      }
    })

    socket.connect(port, ip, () => {
      clearTimeout(connectTimer)
      resolve({
        request(pdu: Uint8Array, timeoutMs = 10000): Promise<Uint8Array> {
          if (pending) return Promise.reject(new Error('A request is already in flight'))
          if (socket.destroyed) return Promise.reject(new Error('Not connected to the JWPLC'))
          transactionId = (transactionId + 1) & 0xffff
          const id = transactionId
          // MBAP: transaction id, protocol 0, length (unit + PDU), unit 0
          const frame = new Uint8Array(7 + pdu.length)
          frame[0] = id >>> 8
          frame[1] = id & 0xff
          frame[4] = (pdu.length + 1) >>> 8
          frame[5] = (pdu.length + 1) & 0xff
          frame.set(pdu, 7)
          return new Promise<Uint8Array>((resolveRequest, rejectRequest) => {
            pending = {
              id,
              resolve: resolveRequest,
              reject: rejectRequest,
              timer: setTimeout(
                () => fail(new Error(`No reply from the JWPLC to 0x${pdu[0].toString(16)}`)),
                timeoutMs,
              ),
            }
            socket.write(frame)
          })
        },
        close() {
          fail(new Error('Connection closed'))
          socket.destroy()
        },
      })
    })
  })
}
