import { useEffect, useRef, useState } from 'react';
import { Nfc } from 'lucide-react';
import { toast } from 'sonner';
import { normalizeWebNfcUid } from '../utils/format';
import {
  KawQrHidListener,
  LocalNfcBridgeClient,
  NfcSourceKind,
  QrSourceKind,
  consumeNfcUidFromUrl,
  isAndroidDevice,
  isIosDevice,
  isWebNfcSupported,
} from '../services/nfcHardware';

interface NfcHardwareBarProps {
  onUid: (uid: string, source: NfcSourceKind) => void;
  onQr?: (qr: string, source: QrSourceKind) => void;
  sessionId?: string;
  roundId?: string;
  compact?: boolean;
}

export default function NfcHardwareBar({ onUid, onQr }: NfcHardwareBarProps) {
  const onUidRef = useRef(onUid);
  onUidRef.current = onUid;
  const onQrRef = useRef(onQr);
  onQrRef.current = onQr;

  const isIos = isIosDevice();
  const isAndroid = isAndroidDevice();
  const isPc = !isIos && !isAndroid;

  const [androidNfcActive, setAndroidNfcActive] = useState(false);
  const ndefAbortRef = useRef<AbortController | null>(null);

  // 1. Automatically consume ?nfcUid= passed via URL callback
  useEffect(() => {
    const uidFromUrl = consumeNfcUidFromUrl();
    if (uidFromUrl) {
      toast.success(`Đã nhận thẻ NFC: ${uidFromUrl}`);
      onUidRef.current(uidFromUrl, 'URL_CALLBACK');
    }
  }, []);

  // Cleanup Android Web NFC listener on unmount
  useEffect(() => {
    return () => {
      ndefAbortRef.current?.abort();
      ndefAbortRef.current = null;
    };
  }, []);

  // 2. On PC, keep silent background listeners (USB HID keyboard-wedge QR & optional local NFC bridge) without rendering any PC hardware UI
  useEffect(() => {
    if (!isPc) return;
    let mounted = true;

    const kawHid = new KawQrHidListener({
      onQr: (qr, src) => {
        if (mounted) onQrRef.current?.(qr, src);
      },
    });
    kawHid.start();

    const bridge = new LocalNfcBridgeClient({
      onUid: (uid, src) => {
        if (mounted) onUidRef.current(uid, src);
      },
      onQr: (qr, src) => {
        if (mounted) onQrRef.current?.(qr, src);
      },
    });
    bridge.start();

    return () => {
      mounted = false;
      kawHid.stop();
      bridge.stop();
    };
  }, [isPc]);

  const handleAndroidWebNfc = async () => {
    if (!isWebNfcSupported()) {
      toast.error('Trình duyệt không hỗ trợ Web NFC (cần Google Chrome trên Android + HTTPS)');
      return;
    }
    if (androidNfcActive) {
      ndefAbortRef.current?.abort();
      ndefAbortRef.current = null;
      setAndroidNfcActive(false);
      toast.info('Đã tắt quẹt thẻ NFC');
      return;
    }
    try {
      ndefAbortRef.current?.abort();
      const controller = new AbortController();
      ndefAbortRef.current = controller;
      const ndef = new (window as any).NDEFReader();
      await ndef.scan({ signal: controller.signal });
      setAndroidNfcActive(true);
      toast.success('Đã bật NFC — hãy chạm thẻ vào mặt sau điện thoại');
      ndef.onreading = (ev: any) => {
        if (controller.signal.aborted) return;
        if (ev.serialNumber) {
          onUidRef.current(normalizeWebNfcUid(ev.serialNumber), 'WEB_NFC_ANDROID');
        }
      };
      ndef.onreadingerror = () => {
        if (!controller.signal.aborted) toast.error('Không đọc được thẻ NFC, vui lòng chạm lại');
      };
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        toast.error(err?.message || 'Không thể bật NFC');
      }
      ndefAbortRef.current = null;
      setAndroidNfcActive(false);
    }
  };

  // Only render NFC scan button on phones (Android Web NFC); render nothing on PC
  if (!isAndroid) return null;

  return (
    <button
      type="button"
      onClick={handleAndroidWebNfc}
      className={`w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl border text-xs font-bold transition ${
        androidNfcActive
          ? 'border-emerald-500 bg-emerald-600 text-white'
          : 'border-[#1e3a5f] bg-[#1e3a5f] text-white hover:bg-[#162d4a]'
      }`}
    >
      <Nfc className="w-4 h-4" />
      {androidNfcActive ? 'Đang chờ quẹt thẻ NFC...' : 'Quẹt thẻ NFC'}
    </button>
  );
}
