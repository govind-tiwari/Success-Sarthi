'use client';

import {
  normalizeUsbCardRead,
  shouldIgnoreKeyboardWedgeTarget,
} from './voiceAnnouncement';

export interface ReaderHardwareCapabilities {
  keyboardWedge: boolean;
  webHid: boolean;
  webSerial: boolean;
  webUsb: boolean;
  webNfc: boolean;
}

export interface ConnectedReaderInfo {
  transport: 'hid-keyboard' | 'webhid' | 'webserial' | 'webusb' | 'webnfc';
  name: string;
}

export function detectReaderCapabilities(): ReaderHardwareCapabilities {
  if (typeof window === 'undefined') {
    return {
      keyboardWedge: false,
      webHid: false,
      webSerial: false,
      webUsb: false,
      webNfc: false,
    };
  }
  const nav = navigator as unknown as {
    hid?: { requestDevice?: unknown; getDevices?: unknown };
    serial?: { requestPort?: unknown; getPorts?: unknown };
    usb?: { requestDevice?: unknown; getDevices?: unknown };
  };
  const win = window as unknown as { NDEFReader?: unknown };
  return {
    keyboardWedge: true,
    webHid: Boolean(nav.hid?.requestDevice),
    webSerial: Boolean(nav.serial?.requestPort),
    webUsb: Boolean(nav.usb?.requestDevice),
    webNfc: Boolean(win.NDEFReader),
  };
}

/**
 * Checks already-permitted USB/HID/Serial devices so returning users immediately
 * see their connected laptop NFC/RFID card reader name without re-prompting.
 */
export async function probeAlreadyAuthorizedReaders(): Promise<ConnectedReaderInfo[]> {
  if (typeof window === 'undefined') return [];
  const found: ConnectedReaderInfo[] = [];
  const nav = navigator as unknown as {
    usb?: {
      getDevices?: () => Promise<Array<{ productName?: string; manufacturerName?: string; vendorId?: number; productId?: number }>>;
    };
    hid?: {
      getDevices?: () => Promise<Array<{ productName?: string; vendorId?: number; productId?: number }>>;
    };
    serial?: {
      getPorts?: () => Promise<Array<{ getInfo?: () => { usbVendorId?: number; usbProductId?: number } }>>;
    };
  };

  try {
    if (nav.usb?.getDevices) {
      const devices = await nav.usb.getDevices();
      devices.forEach((d) => {
        const label = [d.manufacturerName, d.productName].filter(Boolean).join(' ').trim();
        found.push({
          transport: 'webusb',
          name: label || `USB Reader (${d.vendorId?.toString(16) || '?'}:${d.productId?.toString(16) || '?'})`,
        });
      });
    }
  } catch {
    // ignore permission errors
  }

  try {
    if (nav.hid?.getDevices) {
      const devices = await nav.hid.getDevices();
      devices.forEach((d) => {
        found.push({
          transport: 'webhid',
          name: d.productName || `HID Reader (${d.vendorId?.toString(16) || '?'}:${d.productId?.toString(16) || '?'})`,
        });
      });
    }
  } catch {
    // ignore permission errors
  }

  try {
    if (nav.serial?.getPorts) {
      const ports = await nav.serial.getPorts();
      ports.forEach((p, idx) => {
        const info = p.getInfo?.();
        const vidPid =
          info?.usbVendorId && info?.usbProductId
            ? `${info.usbVendorId.toString(16)}:${info.usbProductId.toString(16)}`
            : `#${idx + 1}`;
        found.push({
          transport: 'webserial',
          name: `Serial RFID Reader (${vidPid})`,
        });
      });
    }
  } catch {
    // ignore permission errors
  }

  return found;
}

/**
 * Prompts the browser device picker to recognize a laptop-attached USB/HID/Serial RFID/NFC reader.
 */
export async function requestLaptopUsbReader(): Promise<ConnectedReaderInfo> {
  if (typeof window === 'undefined') {
    throw new Error('Browser environment required to connect a USB reader.');
  }
  const nav = navigator as unknown as {
    usb?: {
      requestDevice: (opts: { filters: unknown[] }) => Promise<{
        productName?: string;
        manufacturerName?: string;
        vendorId?: number;
        productId?: number;
      }>;
    };
    hid?: {
      requestDevice: (opts: { filters: unknown[] }) => Promise<
        Array<{ productName?: string; vendorId?: number; productId?: number }>
      >;
    };
    serial?: {
      requestPort: () => Promise<{ getInfo?: () => { usbVendorId?: number; usbProductId?: number } }>;
    };
  };

  if (nav.usb?.requestDevice) {
    const dev = await nav.usb.requestDevice({ filters: [] });
    const label = [dev.manufacturerName, dev.productName].filter(Boolean).join(' ').trim();
    return {
      transport: 'webusb',
      name: label || `USB Reader (${dev.vendorId?.toString(16) || '?'}:${dev.productId?.toString(16) || '?'})`,
    };
  }
  if (nav.hid?.requestDevice) {
    const devs = await nav.hid.requestDevice({ filters: [] });
    const dev = devs[0];
    if (!dev) throw new Error('No HID reader selected.');
    return {
      transport: 'webhid',
      name: dev.productName || `HID Reader (${dev.vendorId?.toString(16) || '?'}:${dev.productId?.toString(16) || '?'})`,
    };
  }
  if (nav.serial?.requestPort) {
    const port = await nav.serial.requestPort();
    const info = port.getInfo?.();
    return {
      transport: 'webserial',
      name: info?.usbVendorId
        ? `Serial RFID Reader (${info.usbVendorId.toString(16)}:${info.usbProductId?.toString(16) || '?'})`
        : 'Serial RFID Reader',
    };
  }
  throw new Error(
    'This browser does not expose WebUSB/WebHID. Plug in any USB keyboard-wedge RFID reader and tap directly — auto-capture is already active.'
  );
}

/**
 * Attaches a global USB HID keyboard-wedge RFID/NFC scanner listener.
 * Most laptop 13.56 MHz / 125 kHz USB card readers emulate rapid keystrokes followed by Enter.
 * Normal typing inside inputs/textareas is ignored unless the input sets data-rfid-capture="true".
 */
export function attachUsbKeyboardWedgeListener(options: {
  enabled: boolean;
  onCardRead: (cardCode: string) => void;
  maxInterKeyMs?: number;
}): () => void {
  if (!options.enabled || typeof window === 'undefined') {
    return () => {};
  }
  const maxGap = options.maxInterKeyMs ?? 110;
  let buffer = '';
  let lastKeyAt = 0;
  let resetTimer: number | null = null;

  const clearBuffer = () => {
    buffer = '';
    lastKeyAt = 0;
    if (resetTimer !== null) {
      window.clearTimeout(resetTimer);
      resetTimer = null;
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const target = event.target as HTMLElement | null;
    const ignore = shouldIgnoreKeyboardWedgeTarget({
      tagName: target?.tagName,
      isContentEditable: target?.isContentEditable,
      rfidCaptureAttr: target?.getAttribute?.('data-rfid-capture'),
    });
    if (ignore) return;

    const now = Date.now();
    if (event.key === 'Enter' || event.key === 'Tab') {
      const normalized = normalizeUsbCardRead(buffer);
      if (normalized && now - lastKeyAt <= Math.max(maxGap * 2.5, 320)) {
        event.preventDefault();
        clearBuffer();
        options.onCardRead(normalized);
      } else {
        clearBuffer();
      }
      return;
    }

    if (event.key.length !== 1) return;

    if (lastKeyAt && now - lastKeyAt > maxGap) {
      buffer = '';
    }
    buffer += event.key;
    lastKeyAt = now;
    if (resetTimer !== null) window.clearTimeout(resetTimer);
    resetTimer = window.setTimeout(clearBuffer, 350);
  };

  window.addEventListener('keydown', onKeyDown, true);
  return () => {
    clearBuffer();
    window.removeEventListener('keydown', onKeyDown, true);
  };
}
