import React, { useEffect, useRef, useState } from 'react';
import { Nfc, Usb, Smartphone, CheckCircle2, Info, ExternalLink } from 'lucide-react';
import { toast } from 'sonner';
import { normalizeWebNfcUid } from '../utils/format';
import {
  Acr1252WebUsbReader,
  LocalNfcBridgeClient,
  NfcSourceKind,
  buildIosNfcAppUrl,
  consumeNfcUidFromUrl,
  isAndroidDevice,
  isIosDevice,
  isWebNfcSupported,
  isWebUsbSupported,
} from '../services/nfcHardware';

interface NfcHardwareBarProps {
  onUid: (uid: string, source: NfcSourceKind) => void;
  sessionId?: string;
  roundId?: string;
  compact?: boolean;
}

export default function NfcHardwareBar({ onUid, sessionId, roundId, compact = false }: NfcHardwareBarProps) {
  const onUidRef = useRef(onUid);
  onUidRef.current = onUid;

  const isIos = isIosDevice();
  const isAndroid = isAndroidDevice();
  const isPc = !isIos && !isAndroid;

  const [androidNfcActive, setAndroidNfcActive] = useState(false);
  const [webUsbConnected, setWebUsbConnected] = useState(false);
  const [webUsbReaderName, setWebUsbReaderName] = useState('');
  const [bridgeConnected, setBridgeConnected] = useState(false);
  const [bridgeStatus, setBridgeStatus] = useState('');
  const [showIosGuide, setShowIosGuide] = useState(false);
  const [showPcGuide, setShowPcGuide] = useState(false);

  const webUsbRef = useRef<Acr1252WebUsbReader | null>(null);

  // 1. Automatically consume ?nfcUid= returned from iOS CoreNFC App / Apple Shortcuts / NFC Tools
  useEffect(() => {
    const uidFromUrl = consumeNfcUidFromUrl();
    if (uidFromUrl) {
      toast.success(`Đã nhận thẻ NFC từ iOS: ${uidFromUrl}`);
      onUidRef.current(uidFromUrl, 'IOS_CALLBACK');
    }
  }, []);

  // 2. On PC, silently auto-connect to Local ACR1252 WebSocket Bridge (ws://127.0.0.1:8765)
  useEffect(() => {
    if (!isPc) return;
    const bridge = new LocalNfcBridgeClient({
      onUid: (uid, src) => {
        onUidRef.current(uid, src);
      },
      onStatus: (st) => {
        setBridgeConnected(st.connected);
        setBridgeStatus(st.connected ? st.message : '');
      },
    });
    bridge.start();
    return () => {
      bridge.stop();
      webUsbRef.current?.disconnect();
    };
  }, [isPc]);

  const handleAndroidWebNfc = async () => {
    if (!isWebNfcSupported()) {
      toast.error('Trình duyệt không hỗ trợ Web NFC (cần Google Chrome trên Android + HTTPS)');
      return;
    }
    if (androidNfcActive) {
      setAndroidNfcActive(false);
      return;
    }
    try {
      const ndef = new (window as any).NDEFReader();
      await ndef.scan();
      setAndroidNfcActive(true);
      toast.success('Đã bật NFC Android — hãy chạm thẻ sinh viên vào mặt sau điện thoại');
      ndef.onreading = (ev: any) => {
        if (ev.serialNumber) {
          onUidRef.current(normalizeWebNfcUid(ev.serialNumber), 'WEB_NFC_ANDROID');
        }
      };
      ndef.onreadingerror = () => toast.error('Không đọc được thẻ NFC, vui lòng chạm lại');
    } catch (err: any) {
      toast.error(err?.message || 'Không thể bật NFC');
    }
  };

  const handleToggleAcr1252WebUsb = async () => {
    if (webUsbConnected && webUsbRef.current) {
      await webUsbRef.current.disconnect();
      webUsbRef.current = null;
      setWebUsbConnected(false);
      setWebUsbReaderName('');
      toast.info('Đã ngắt kết nối ACR1252 WebUSB');
      return;
    }

    const reader = new Acr1252WebUsbReader();
    webUsbRef.current = reader;
    const ok = await reader.connect({
      onUid: (uid, src) => {
        onUidRef.current(uid, src);
      },
      onStatus: (st) => {
        setWebUsbConnected(st.connected);
        setWebUsbReaderName(st.readerName || '');
        if (st.connected) toast.success(st.message);
      },
      onError: (msg) => {
        setWebUsbConnected(false);
        setShowPcGuide(true);
        toast.error(msg, { duration: 7000 });
      },
    });
    if (!ok) {
      webUsbRef.current = null;
    }
  };

  const handleIosNfcLaunch = () => {
    const deepLink = buildIosNfcAppUrl({ sessionId, roundId });
    window.location.href = deepLink;
    setShowIosGuide(true);
  };

  const currentCallbackTemplate = () => {
    const u = new URL(window.location.href);
    u.searchParams.delete('nfcUid');
    u.searchParams.delete('uid');
    if (sessionId) u.searchParams.set('sessionId', sessionId);
    if (roundId) u.searchParams.set('roundId', roundId);
    u.searchParams.set('nfcUid', '{UID}');
    return decodeURIComponent(u.toString());
  };

  return (
    <div className={compact ? 'space-y-2' : 'space-y-2.5'}>
      {/* PC Controls: Auto Local Bridge (zero driver swap) + Direct WebUSB */}
      {isPc && (
        <div className="space-y-2">
          {bridgeConnected ? (
            <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-semibold">
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span className="truncate">{bridgeStatus || 'Đầu đọc ACR1252 đã kết nối — chạm thẻ để quét ngay'}</span>
              </div>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900 shrink-0">Sẵn sàng</span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <a
                href="/downloads/HCMUE-NFC-Portable.exe"
                download="HCMUE-NFC-Portable.exe"
                className="flex-1 min-w-[200px] inline-flex items-center justify-center gap-2 py-2.5 px-3.5 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] text-white text-xs font-semibold transition"
              >
                <Nfc className="w-4 h-4 shrink-0" />
                Tải &amp; Mở cầu nối ACR1252 (Windows)
              </a>
              {isWebUsbSupported() && (
                <button
                  type="button"
                  onClick={handleToggleAcr1252WebUsb}
                  className={`inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl border text-xs font-semibold transition ${
                    webUsbConnected
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                      : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <Usb className="w-3.5 h-3.5 shrink-0" />
                  {webUsbConnected ? `${webUsbReaderName} (Ngắt)` : 'WebUSB'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowPcGuide((v) => !v)}
                className="inline-flex items-center gap-1 py-2.5 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                title="Hướng dẫn dùng đầu đọc ACR1252 trên trình duyệt PC"
              >
                <Info className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {showPcGuide && (
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300 space-y-1.5 leading-relaxed">
              <div className="font-bold text-slate-800 dark:text-white">Dùng đầu đọc ACR1252U trực tiếp trên trình duyệt Web PC:</div>
              <div>
                <strong>Cách 1 (Nhanh nhất trên Windows — không đổi driver):</strong> Tải &amp; mở{' '}
                <code className="px-1 py-0.5 rounded bg-slate-200 dark:bg-slate-700 font-mono">HCMUE-NFC-Portable.exe</code> → bấm{' '}
                <strong>Chạy Cầu nối ACR1252 cho Trình duyệt Web PC</strong> (không cần đăng nhập lại). Trình duyệt sẽ tự hiện trạng thái xanh{' '}
                <strong className="text-emerald-700">Sẵn sàng</strong> và quét thẻ trực tiếp ngay trên trang này.
              </div>
              <div>
                <strong>Cách 2 (WebUSB thuần trình duyệt):</strong> Trên macOS/Linux bấm <em>WebUSB</em> chạy ngay; trên Windows cần đổi driver ACR1252 sang{' '}
                <strong>WinUSB</strong> bằng Zadig.
              </div>
            </div>
          )}
        </div>
      )}

      {/* Android Controls: Native Web NFC */}
      {isAndroid && (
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
          {androidNfcActive ? 'Đang chờ chạm thẻ NFC (Android)...' : 'Bật quét thẻ NFC trên Android'}
        </button>
      )}

      {/* iOS (iPhone / iPad) Controls: Native CoreNFC App Deep Link + URL Callback */}
      {isIos && (
        <div className="space-y-2">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleIosNfcLaunch}
              className="flex-1 inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] text-white text-xs font-bold transition"
            >
              <Smartphone className="w-4 h-4" />
              Quét thẻ NFC trên iPhone (iOS)
            </button>
            <button
              type="button"
              onClick={() => setShowIosGuide((v) => !v)}
              className="inline-flex items-center gap-1 px-3 py-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300"
            >
              <Info className="w-4 h-4" />
            </button>
          </div>

          {showIosGuide && (
            <div className="p-3.5 rounded-xl bg-blue-50/70 dark:bg-slate-800/80 border border-blue-200 dark:border-slate-700 text-[11px] text-slate-700 dark:text-slate-300 space-y-2 leading-relaxed">
              <div className="font-bold text-[#1e3a5f] dark:text-sky-300 flex items-center gap-1.5">
                <Nfc className="w-3.5 h-3.5" /> Hướng dẫn quét NFC trên iPhone (iOS)
              </div>
              <p>
                Safari trên iOS chưa mở API Web NFC trực tiếp, nên hệ thống hỗ trợ <strong>2 cách đọc thẻ sinh viên trên iPhone</strong>:
              </p>
              <div>
                <strong>1. Ứng dụng HCMUE NFC (CoreNFC native):</strong> Cài bản <code className="font-mono">HCMUE-DiemDanh-iOS.ipa</code> — bấm nút xanh phía trên sẽ tự gọi CoreNFC quét thẻ và trả mã UID ngay về Safari.
              </div>
              <div>
                <strong>2. Mở trực tiếp qua NFC Tools / Phím tắt iOS:</strong> Thiết lập mở URL callback về đúng trang này:
                <div className="mt-1 flex items-center gap-1.5">
                  <code className="flex-1 px-2 py-1 rounded bg-white dark:bg-slate-900 border text-[10px] font-mono break-all">
                    {currentCallbackTemplate()}
                  </code>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(currentCallbackTemplate());
                      toast.success('Đã copy URL callback NFC cho iOS');
                    }}
                    className="px-2 py-1 rounded bg-[#1e3a5f] text-white text-[10px] font-semibold shrink-0 inline-flex items-center gap-1"
                  >
                    <ExternalLink className="w-3 h-3" /> Copy
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
