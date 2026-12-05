import { normalizeWebNfcUid } from '../utils/format';

export type NfcSourceKind = 'ACR1252_WEBUSB' | 'ACR1252_BRIDGE' | 'WEB_NFC_ANDROID' | 'IOS_CALLBACK';
export type QrSourceKind = 'KAW_QR_HID' | 'KAW_QR_SERIAL' | 'KAW_QR_BRIDGE';

export interface NfcReaderCallbacks {
  onUid: (uid: string, source: NfcSourceKind, readerName?: string) => void;
  onQr?: (qr: string, source: QrSourceKind, readerName?: string) => void;
  onStatus?: (status: { connected: boolean; readerName?: string; message: string }) => void;
  onError?: (message: string) => void;
}

export interface QrReaderCallbacks {
  onQr: (qr: string, source: QrSourceKind, readerName?: string) => void;
  onStatus?: (status: { connected: boolean; readerName?: string; message: string }) => void;
  onError?: (message: string) => void;
}

/**
 * Detect iOS / iPadOS devices (including iPadOS requesting desktop Safari UA)
 */
export function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  if (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1) return true;
  return false;
}

export function isAndroidDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android/i.test(navigator.userAgent || '');
}

export function isWebUsbSupported(): boolean {
  return typeof navigator !== 'undefined' && 'usb' in navigator;
}

export function isWebSerialSupported(): boolean {
  return typeof navigator !== 'undefined' && 'serial' in navigator;
}

export function isWebNfcSupported(): boolean {
  return typeof window !== 'undefined' && 'NDEFReader' in window;
}

/**
 * Detect whether a scanned string is a QR payload rather than a raw RFID UID / plain MSSV
 */
export function looksLikeQrPayload(raw: string): boolean {
  const s = String(raw || '').trim();
  if (!s) return false;
  if (/^https?:\/\//i.test(s)) return true;
  if (s.includes('?q=') || s.includes('&q=')) return true;
  if (s.split('-').length >= 5) return true;
  if (s.length >= 24 && /[^0-9A-Fa-f]/.test(s)) return true;
  return false;
}

/**
 * Build custom URL scheme to trigger the native HCMUE NFC iOS CoreNFC companion app
 * and bounce back to the exact current Safari page with ?nfcUid=<HEX_UID>
 */
export function buildIosNfcAppUrl(extra?: { sessionId?: string; roundId?: string }): string {
  const url = new URL(window.location.href);
  url.searchParams.delete('nfcUid');
  url.searchParams.delete('uid');
  if (extra?.sessionId) url.searchParams.set('sessionId', extra.sessionId);
  if (extra?.roundId) url.searchParams.set('roundId', extra.roundId);

  const params = new URLSearchParams({ callback: url.toString() });
  if (extra?.sessionId) params.set('sessionId', extra.sessionId);
  if (extra?.roundId) params.set('roundId', extra.roundId);
  return `hcmue-nfc://scan?${params.toString()}`;
}

/**
 * Read ?nfcUid= or ?uid= from URL (returned from iOS CoreNFC app or Apple Shortcuts / NFC Tools)
 * and clean the query param from history so page reload does not re-trigger.
 */
export function consumeNfcUidFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const url = new URL(window.location.href);
  const raw = url.searchParams.get('nfcUid') || url.searchParams.get('uid');
  if (!raw || !raw.trim()) return null;
  url.searchParams.delete('nfcUid');
  url.searchParams.delete('uid');
  window.history.replaceState({}, '', url.toString());
  return normalizeWebNfcUid(raw.trim());
}

/**
 * Direct WebUSB CCID Driver for ACS ACR1252U (and ACR122U / USB CCID NFC Readers)
 * Protocol: USB Smart Card Device Class (CCID) Rev 1.1
 *   - PC_to_RDR_GetSlotStatus (0x65)
 *   - PC_to_RDR_IccPowerOn    (0x62)
 *   - PC_to_RDR_XfrBlock      (0x6F) with APDU FF CA 00 00 00 (Get UID)
 *   - PC_to_RDR_IccPowerOff   (0x63)
 */
export class Acr1252WebUsbReader {
  private device: any = null;
  private interfaceNumber = -1;
  private epIn = -1;
  private epOut = -1;
  private seq = 0;
  private running = false;
  private cardPresent = false;
  private lastUid = '';
  private lastUidTs = 0;

  get isConnected(): boolean {
    return this.running && this.device !== null;
  }

  get readerName(): string {
    if (!this.device) return '';
    return this.device.productName || 'ACS ACR1252U (WebUSB)';
  }

  private nextSeq(): number {
    this.seq = (this.seq + 1) & 0xff;
    return this.seq;
  }

  private buildCcidPacket(msgType: number, data: number[] = [], slot = 0, param = 0): Uint8Array {
    const len = data.length;
    const buf = new Uint8Array(10 + len);
    buf[0] = msgType;
    buf[1] = len & 0xff;
    buf[2] = (len >> 8) & 0xff;
    buf[3] = (len >> 16) & 0xff;
    buf[4] = (len >> 24) & 0xff;
    buf[5] = slot;
    buf[6] = this.nextSeq();
    buf[7] = param & 0xff;
    buf[8] = (param >> 8) & 0xff;
    buf[9] = 0x00;
    for (let i = 0; i < len; i++) buf[10 + i] = data[i];
    return buf;
  }

  private async readResponse(): Promise<Uint8Array | null> {
    if (!this.device || this.epIn < 0) return null;
    for (let attempt = 0; attempt < 4; attempt++) {
      const res = await this.device.transferIn(this.epIn, 512);
      if (!res?.data || res.data.byteLength < 10) return null;
      const bytes = new Uint8Array(res.data.buffer, res.data.byteOffset, res.data.byteLength);
      const cmdStatus = (bytes[7] >> 6) & 0x03;
      // cmdStatus === 2 means Time Extension requested by CCID reader — read next packet
      if (cmdStatus === 2) continue;
      return bytes;
    }
    return null;
  }

  private async exchange(packet: Uint8Array): Promise<Uint8Array | null> {
    if (!this.device || this.epOut < 0 || this.epIn < 0) return null;
    await this.device.transferOut(this.epOut, packet);
    return this.readResponse();
  }

  /**
   * Auto-connect to an already-authorized ACR1252U WebUSB device (zero clicks on reload!)
   */
  async tryAutoConnect(callbacks: NfcReaderCallbacks): Promise<boolean> {
    if (!isWebUsbSupported()) return false;
    try {
      const usb = (navigator as any).usb;
      const devices: any[] = await usb.getDevices();
      const target = devices.find((d) => d.vendorId === 0x072f) || devices[0];
      if (!target) return false;
      return await this.openDevice(target, callbacks, true);
    } catch {
      return false;
    }
  }

  async connect(callbacks: NfcReaderCallbacks): Promise<boolean> {
    if (!isWebUsbSupported()) {
      callbacks.onError?.('Trình duyệt không hỗ trợ WebUSB (vui lòng dùng Google Chrome hoặc Microsoft Edge trên PC).');
      return false;
    }

    try {
      const usb = (navigator as any).usb;
      const dev = await usb.requestDevice({
        filters: [
          { vendorId: 0x072f }, // Advanced Card Systems (ACR1252U, ACR122U, etc.)
          { classCode: 0x0b },  // USB CCID Smart Card Class
        ],
      });
      return await this.openDevice(dev, callbacks, false);
    } catch (err: any) {
      if (err?.name === 'NotFoundError') {
        return false;
      }
      callbacks.onError?.(err?.message || 'Không thể kết nối ACR1252 qua WebUSB');
      return false;
    }
  }

  private async openDevice(dev: any, callbacks: NfcReaderCallbacks, silent: boolean): Promise<boolean> {
    try {
      if (!dev.opened) {
        await dev.open();
      }
      if (!dev.configuration) {
        await dev.selectConfiguration(1);
      }

      // Locate CCID interface (class 0x0B); prefer Interface 0 (PICC contactless on ACR1252U)
      let foundIface = -1;
      let foundAlt = 0;
      let foundIn = -1;
      let foundOut = -1;

      const sortedIfaces = [...dev.configuration.interfaces].sort((a: any, b: any) => a.interfaceNumber - b.interfaceNumber);
      for (const iface of sortedIfaces) {
        for (const alt of iface.alternates) {
          if (alt.interfaceClass === 0x0b) {
            const epInObj = alt.endpoints.find((e: any) => e.direction === 'in' && e.type === 'bulk');
            const epOutObj = alt.endpoints.find((e: any) => e.direction === 'out' && e.type === 'bulk');
            if (epInObj && epOutObj) {
              foundIface = iface.interfaceNumber;
              foundAlt = alt.alternateSetting;
              foundIn = epInObj.endpointNumber;
              foundOut = epOutObj.endpointNumber;
              break;
            }
          }
        }
        if (foundIface >= 0) break;
      }

      if (foundIface < 0) {
        try {
          await dev.close();
        } catch {
          // ignore
        }
        if (!silent) callbacks.onError?.('Thiết bị USB được chọn không có giao diện CCID NFC.');
        return false;
      }

      try {
        await dev.claimInterface(foundIface);
        if (foundAlt !== 0) {
          await dev.selectAlternateInterface(foundIface, foundAlt);
        }
      } catch {
        try {
          await dev.close();
        } catch {
          // ignore
        }
        if (!silent) {
          callbacks.onError?.(
            'Windows đang khóa cổng USB ACR1252 bằng driver SmartCard mặc định (WUDFUsbccidDriver). Để kết nối TRỰC TIẾP trên trình duyệt mà không cần bất kỳ phần mềm chạy nền nào, hãy chuyển driver ACR1252 sang WinUSB 1 lần duy nhất bằng Zadig (sau đó dùng mãi trên Chrome/Edge không cần app).'
          );
        }
        return false;
      }

      this.device = dev;
      this.interfaceNumber = foundIface;
      this.epIn = foundIn;
      this.epOut = foundOut;
      this.running = true;
      this.cardPresent = false;

      const name = this.readerName;
      callbacks.onStatus?.({ connected: true, readerName: name, message: `Đã kết nối trực tiếp: ${name}` });
      this.pollLoop(callbacks);
      return true;
    } catch (err: any) {
      if (!silent) callbacks.onError?.(err?.message || 'Không thể mở thiết bị ACR1252 qua WebUSB');
      return false;
    }
  }

  private async pollLoop(callbacks: NfcReaderCallbacks): Promise<void> {
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    while (this.running && this.device) {
      try {
        // 1. Check slot status (0x65)
        const slotResp = await this.exchange(this.buildCcidPacket(0x65));
        if (!slotResp) {
          await sleep(250);
          continue;
        }
        const bStatus = slotResp[7];
        const iccStatus = bStatus & 0x03; // 0 = present & active, 1 = present & inactive, 2 = no card

        if (iccStatus === 2) {
          this.cardPresent = false;
          await sleep(220);
          continue;
        }

        if (!this.cardPresent) {
          // 2. Power on card (0x62)
          await this.exchange(this.buildCcidPacket(0x62, [], 0, 0x00));
          // 3. Transmit Get UID APDU [FF CA 00 00 00] via PC_to_RDR_XfrBlock (0x6F)
          const xfrResp = await this.exchange(this.buildCcidPacket(0x6f, [0xff, 0xca, 0x00, 0x00, 0x00], 0, 0x00));
          if (xfrResp && xfrResp[0] === 0x80) {
            const dataLen = xfrResp[1] | (xfrResp[2] << 8) | (xfrResp[3] << 16) | (xfrResp[4] << 24);
            if (dataLen >= 6 && xfrResp.length >= 10 + dataLen) {
              const payload = xfrResp.slice(10, 10 + dataLen);
              const sw1 = payload[payload.length - 2];
              const sw2 = payload[payload.length - 1];
              if (sw1 === 0x90 && sw2 === 0x00) {
                const uidBytes = payload.slice(0, payload.length - 2);
                const uid = Array.from(uidBytes)
                  .map((b) => b.toString(16).padStart(2, '0'))
                  .join('')
                  .toUpperCase();
                const now = Date.now();
                if (uid && (uid !== this.lastUid || now - this.lastUidTs > 2500)) {
                  this.lastUid = uid;
                  this.lastUidTs = now;
                  callbacks.onUid(uid, 'ACR1252_WEBUSB', this.readerName);
                }
                this.cardPresent = true;
              }
            }
          }
        }
      } catch {
        // Handle unplug or transient transfer error
        if (!this.device?.opened) {
          this.running = false;
          callbacks.onStatus?.({ connected: false, message: 'Đầu đọc ACR1252 WebUSB đã ngắt kết nối' });
          break;
        }
      }
      await sleep(220);
    }
  }

  async disconnect(): Promise<void> {
    this.running = false;
    if (this.device) {
      try {
        await this.exchange(this.buildCcidPacket(0x63));
      } catch {
        // ignore
      }
      try {
        if (this.interfaceNumber >= 0) await this.device.releaseInterface(this.interfaceNumber);
        await this.device.close();
      } catch {
        // ignore
      }
    }
    this.device = null;
    this.interfaceNumber = -1;
    this.epIn = -1;
    this.epOut = -1;
    this.cardPresent = false;
  }
}

/**
 * Localhost WebSocket Client (ws://127.0.0.1:8765)
 * Auto-connects to HCMUE-NFC-Portable.exe or nfc-bridge/python/bridge.py
 * Works with the default Windows ACR1252U driver with ZERO driver changes!
 */
export class LocalNfcBridgeClient {
  private ws: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private stopped = false;
  private callbacks: NfcReaderCallbacks;

  constructor(callbacks: NfcReaderCallbacks) {
    this.callbacks = callbacks;
  }

  start(): void {
    this.stopped = false;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }

  private connect(): void {
    if (this.stopped || typeof WebSocket === 'undefined') return;
    try {
      const ws = new WebSocket('ws://127.0.0.1:8765');
      this.ws = ws;

      ws.onopen = () => {
        this.callbacks.onStatus?.({
          connected: true,
          readerName: 'ACR1252 Local Bridge',
          message: 'Đã kết nối cầu nối ACR1252 trên máy tính',
        });
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data || '{}'));
          if (msg.type === 'uid' && msg.uid) {
            this.callbacks.onUid(normalizeWebNfcUid(String(msg.uid)), 'ACR1252_BRIDGE', msg.reader || 'ACR1252');
          } else if (msg.type === 'qr' && msg.qr) {
            this.callbacks.onQr?.(String(msg.qr).trim(), 'KAW_QR_BRIDGE', msg.reader || 'KAW QR');
          } else if (msg.type === 'status') {
            this.callbacks.onStatus?.({
              connected: true,
              readerName: msg.reader || 'ACR1252',
              message: msg.message || (msg.ready ? `Sẵn sàng: ${msg.reader}` : 'Đang chờ cắm đầu đọc ACR1252...'),
            });
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onerror = () => {
        // Silent — bridge might not be running on this machine
      };

      ws.onclose = () => {
        this.ws = null;
        this.callbacks.onStatus?.({
          connected: false,
          message: 'Chưa kết nối cầu nối ACR1252 cục bộ',
        });
        if (!this.stopped) {
          this.reconnectTimer = window.setTimeout(() => this.connect(), 5000);
        }
      };
    } catch {
      // Blocked or unsupported
    }
  }
}

/**
 * Direct Web Serial Driver for KAW 2D QR Scanners in USB Virtual COM (VCP) mode.
 * Immune to Windows UniKey Vietnamese IME interference.
 */
export class KawQrSerialReader {
  private port: any = null;
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private running = false;
  private lastQr = '';
  private lastQrTs = 0;

  get isConnected(): boolean {
    return this.running && this.port !== null;
  }

  private getPortLabel(port: any): string {
    try {
      const info = port.getInfo?.() || {};
      if (info.usbVendorId) {
        const vid = Number(info.usbVendorId).toString(16).padStart(4, '0').toUpperCase();
        const pid = Number(info.usbProductId || 0).toString(16).padStart(4, '0').toUpperCase();
        return `KAW QR COM (${vid}:${pid})`;
      }
    } catch {
      // ignore
    }
    return 'Máy quét QR KAW (USB COM)';
  }

  async tryAutoConnect(callbacks: QrReaderCallbacks, baudRate = 9600): Promise<boolean> {
    if (!isWebSerialSupported()) return false;
    try {
      const ports: any[] = await (navigator as any).serial.getPorts();
      if (!ports || ports.length === 0) return false;
      return await this.openPort(ports[0], callbacks, baudRate, true);
    } catch {
      return false;
    }
  }

  async connect(callbacks: QrReaderCallbacks, baudRate = 9600): Promise<boolean> {
    if (!isWebSerialSupported()) {
      callbacks.onError?.('Trình duyệt không hỗ trợ Web Serial (hãy dùng Chrome hoặc Edge trên máy tính, hoặc cắm KAW ở chế độ USB HID mặc định).');
      return false;
    }
    try {
      const port = await (navigator as any).serial.requestPort();
      return await this.openPort(port, callbacks, baudRate, false);
    } catch (err: any) {
      if (err?.name === 'NotFoundError') return false;
      callbacks.onError?.(err?.message || 'Không thể mở cổng USB COM cho máy quét QR KAW');
      return false;
    }
  }

  private async openPort(port: any, callbacks: QrReaderCallbacks, baudRate: number, silent: boolean): Promise<boolean> {
    try {
      await port.open({ baudRate, dataBits: 8, stopBits: 1, parity: 'none' });
      this.port = port;
      this.running = true;
      const label = this.getPortLabel(port);
      callbacks.onStatus?.({ connected: true, readerName: label, message: `Đã kết nối ${label} (${baudRate} bps)` });
      this.readLoop(callbacks, label);
      return true;
    } catch (err: any) {
      if (!silent) {
        callbacks.onError?.(
          err?.message || 'Không thể mở cổng COM (có thể phần mềm khác đang chiếm cổng COM này).'
        );
      }
      return false;
    }
  }

  private emitQr(raw: string, callbacks: QrReaderCallbacks, label: string) {
    const cleaned = raw.replace(/[\x00-\x1F\x7F]+/g, '').trim();
    if (cleaned.length < 4) return;
    const now = Date.now();
    if (cleaned === this.lastQr && now - this.lastQrTs < 2200) return;
    this.lastQr = cleaned;
    this.lastQrTs = now;
    callbacks.onQr(cleaned, 'KAW_QR_SERIAL', label);
  }

  private async readLoop(callbacks: QrReaderCallbacks, label: string): Promise<void> {
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let flushTimer: number | null = null;

    const scheduleFlush = () => {
      if (flushTimer !== null) window.clearTimeout(flushTimer);
      flushTimer = window.setTimeout(() => {
        if (buffer.trim()) {
          const payload = buffer;
          buffer = '';
          this.emitQr(payload, callbacks, label);
        }
      }, 130);
    };

    try {
      while (this.running && this.port?.readable) {
        const reader = this.port.readable.getReader();
        this.reader = reader;
        try {
          while (this.running) {
            const { value, done } = await reader.read();
            if (done) break;
            if (!value) continue;
            buffer += decoder.decode(value, { stream: true });
            const parts = buffer.split(/[\r\n]+/);
            if (parts.length > 1) {
              buffer = parts.pop() || '';
              for (const line of parts) {
                if (line.trim()) this.emitQr(line, callbacks, label);
              }
            }
            if (buffer.trim()) {
              scheduleFlush();
            }
          }
        } finally {
          reader.releaseLock();
          this.reader = null;
        }
      }
    } catch {
      if (this.running) {
        this.running = false;
        callbacks.onStatus?.({ connected: false, message: 'Máy quét QR KAW (USB COM) đã ngắt kết nối' });
      }
    } finally {
      if (flushTimer !== null) window.clearTimeout(flushTimer);
    }
  }

  async disconnect(): Promise<void> {
    this.running = false;
    try {
      if (this.reader) await this.reader.cancel();
    } catch {
      // ignore
    }
    try {
      if (this.port) await this.port.close();
    } catch {
      // ignore
    }
    this.reader = null;
    this.port = null;
  }
}

/**
 * Global USB HID Keyboard-Wedge Detector for KAW 2D QR Scanners.
 * Works plug-and-play without requiring focus inside an input field!
 * Distinguishes fast hardware scanner bursts (< 65ms/char) from human typing.
 */
export class KawQrHidListener {
  private buffer = '';
  private lastKeyTs = 0;
  private startTs = 0;
  private flushTimer: number | null = null;
  private lastQr = '';
  private lastQrTs = 0;
  private callbacks: QrReaderCallbacks;
  private boundHandler: (e: KeyboardEvent) => void;

  constructor(callbacks: QrReaderCallbacks) {
    this.callbacks = callbacks;
    this.boundHandler = this.handleKeyDown.bind(this);
  }

  start(): void {
    if (typeof window === 'undefined') return;
    window.addEventListener('keydown', this.boundHandler, true);
  }

  stop(): void {
    if (typeof window === 'undefined') return;
    window.removeEventListener('keydown', this.boundHandler, true);
    if (this.flushTimer !== null) {
      window.clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
  }

  private reset() {
    this.buffer = '';
    this.startTs = 0;
    this.lastKeyTs = 0;
    if (this.flushTimer !== null) {
      window.clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
  }

  private emit(raw: string) {
    const cleaned = raw.trim();
    if (cleaned.length < 5) return;
    const now = Date.now();
    if (cleaned === this.lastQr && now - this.lastQrTs < 2200) return;
    this.lastQr = cleaned;
    this.lastQrTs = now;
    this.callbacks.onQr(cleaned, 'KAW_QR_HID', 'Máy quét QR KAW (USB HID)');
  }

  private isEditableTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    return target.isContentEditable;
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (e.ctrlKey || e.altKey || e.metaKey) return;

    const editable = this.isEditableTarget(e.target);
    // Let dedicated input boxes handle their own typing & Enter submission normally
    if (editable) return;

    const now = performance.now();
    if (this.buffer.length > 0 && now - this.lastKeyTs > 85) {
      this.reset();
    }

    if (e.key === 'Enter' || e.key === 'Tab') {
      const elapsed = now - this.startTs;
      const avgInterval = this.buffer.length > 1 ? elapsed / (this.buffer.length - 1) : 999;
      if (this.buffer.length >= 5 && avgInterval < 70) {
        e.preventDefault();
        e.stopPropagation();
        const payload = this.buffer;
        this.reset();
        this.emit(payload);
      } else {
        this.reset();
      }
      return;
    }

    if (e.key.length === 1) {
      if (this.buffer.length === 0) {
        this.startTs = now;
      }
      this.buffer += e.key;
      this.lastKeyTs = now;

      // Auto-flush if KAW scanner is configured without trailing Enter
      if (this.flushTimer !== null) window.clearTimeout(this.flushTimer);
      this.flushTimer = window.setTimeout(() => {
        const len = this.buffer.length;
        const avg = len > 1 ? (this.lastKeyTs - this.startTs) / (len - 1) : 999;
        if (len >= 8 && avg < 55) {
          const payload = this.buffer;
          this.reset();
          this.emit(payload);
        } else {
          this.reset();
        }
      }, 160);
    }
  }
}
