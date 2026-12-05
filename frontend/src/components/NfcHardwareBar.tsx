import React, { useEffect, useRef, useState } from 'react';
import { Nfc, Usb, Smartphone, CheckCircle2, Info, ExternalLink, QrCode } from 'lucide-react';
import { toast } from 'sonner';
import { normalizeWebNfcUid } from '../utils/format';
import {
  Acr1252WebUsbReader,
  KawQrHidListener,
  KawQrSerialReader,
  LocalNfcBridgeClient,
  NfcSourceKind,
  QrSourceKind,
  buildIosNfcAppUrl,
  consumeNfcUidFromUrl,
  isAndroidDevice,
  isIosDevice,
  isWebNfcSupported,
  isWebSerialSupported,
  isWebUsbSupported,
} from '../services/nfcHardware';

interface NfcHardwareBarProps {
  onUid: (uid: string, source: NfcSourceKind) => void;
  onQr?: (qr: string, source: QrSourceKind) => void;
  sessionId?: string;
  roundId?: string;
  compact?: boolean;
}

export default function NfcHardwareBar({ onUid, onQr, sessionId, roundId, compact = false }: NfcHardwareBarProps) {
  const onUidRef = useRef(onUid);
  onUidRef.current = onUid;
  const onQrRef = useRef(onQr);
  onQrRef.current = onQr;

  const isIos = isIosDevice();
  const isAndroid = isAndroidDevice();
  const isPc = !isIos && !isAndroid;

  const [androidNfcActive, setAndroidNfcActive] = useState(false);
  const [webUsbConnected, setWebUsbConnected] = useState(false);
  const [webUsbReaderName, setWebUsbReaderName] = useState('');
  const [kawSerialConnected, setKawSerialConnected] = useState(false);
  const [kawSerialName, setKawSerialName] = useState('');
  const [kawBaudRate, setKawBaudRate] = useState<number>(() => {
    const saved = Number(localStorage.getItem('hcmue_kaw_baud') || '9600');
    return saved === 115200 ? 115200 : 9600;
  });
  const [bridgeConnected, setBridgeConnected] = useState(false);
  const [bridgeStatus, setBridgeStatus] = useState('');
  const [showIosGuide, setShowIosGuide] = useState(false);
  const [showPcGuide, setShowPcGuide] = useState(false);

  const webUsbRef = useRef<Acr1252WebUsbReader | null>(null);
  const kawSerialRef = useRef<KawQrSerialReader | null>(null);

  // 1. Automatically consume ?nfcUid= returned from iOS CoreNFC App / Apple Shortcuts / NFC Tools
  useEffect(() => {
    const uidFromUrl = consumeNfcUidFromUrl();
    if (uidFromUrl) {
      toast.success(`Đã nhận thẻ NFC từ iOS: ${uidFromUrl}`);
      onUidRef.current(uidFromUrl, 'IOS_CALLBACK');
    }
  }, []);

  // 2. On PC, auto-connect WebUSB ACR1252, Web Serial KAW QR, global KAW USB HID wedge, and optional local WS bridge
  useEffect(() => {
    if (!isPc) return;
    const usbReader = new Acr1252WebUsbReader();
    usbReader.tryAutoConnect({
      onUid: (uid, src) => onUidRef.current(uid, src),
      onStatus: (st) => {
        setWebUsbConnected(st.connected);
        setWebUsbReaderName(st.readerName || '');
        if (st.connected) webUsbRef.current = usbReader;
      },
    });

    const kawSerial = new KawQrSerialReader();
    kawSerial.tryAutoConnect(
      {
        onQr: (qr, src) => onQrRef.current?.(qr, src),
        onStatus: (st) => {
          setKawSerialConnected(st.connected);
          setKawSerialName(st.readerName || '');
          if (st.connected) kawSerialRef.current = kawSerial;
        },
      },
      kawBaudRate
    );

    const kawHid = new KawQrHidListener({
      onQr: (qr, src) => onQrRef.current?.(qr, src),
    });
    kawHid.start();

    const bridge = new LocalNfcBridgeClient({
      onUid: (uid, src) => {
        onUidRef.current(uid, src);
      },
      onQr: (qr, src) => {
        onQrRef.current?.(qr, src);
      },
      onStatus: (st) => {
        setBridgeConnected(st.connected);
        setBridgeStatus(st.connected ? st.message : '');
      },
    });
    bridge.start();
    return () => {
      kawHid.stop();
      bridge.stop();
      usbReader.disconnect();
      webUsbRef.current?.disconnect();
      kawSerial.disconnect();
      kawSerialRef.current?.disconnect();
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

  const handleToggleKawQrSerial = async () => {
    if (kawSerialConnected && kawSerialRef.current) {
      await kawSerialRef.current.disconnect();
      kawSerialRef.current = null;
      setKawSerialConnected(false);
      setKawSerialName('');
      toast.info('Đã ngắt kết nối máy quét QR KAW (USB COM)');
      return;
    }

    const reader = new KawQrSerialReader();
    kawSerialRef.current = reader;
    const ok = await reader.connect(
      {
        onQr: (qr, src) => onQrRef.current?.(qr, src),
        onStatus: (st) => {
          setKawSerialConnected(st.connected);
          setKawSerialName(st.readerName || '');
          if (st.connected) toast.success(st.message);
        },
        onError: (msg) => {
          setKawSerialConnected(false);
          toast.error(msg, { duration: 6000 });
        },
      },
      kawBaudRate
    );
    if (!ok) {
      kawSerialRef.current = null;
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
      {/* PC Controls: Direct WebUSB ACR1252 (zero companion app) + optional Auto Bridge */}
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
              {isWebUsbSupported() && (
                <button
                  type="button"
                  onClick={handleToggleAcr1252WebUsb}
                  className={`flex-1 min-w-[210px] inline-flex items-center justify-center gap-2 py-2.5 px-3.5 rounded-xl border text-xs font-semibold transition ${
                    webUsbConnected
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                      : 'border-[#1e3a5f] bg-[#1e3a5f] text-white hover:bg-[#162d4a]'
                  }`}
                >
                  <Usb className="w-4 h-4 shrink-0" />
                  {webUsbConnected ? `ACR1252 trực tiếp: ${webUsbReaderName} (Ngắt)` : 'Kết nối ACR1252 trực tiếp (WebUSB)'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowPcGuide((v) => !v)}
                className="inline-flex items-center gap-1 py-2.5 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                title="Hướng dẫn thiết lập ACR1252 và máy quét QR KAW"
              >
                <Info className="w-3.5 h-3.5" /> Hướng dẫn
              </button>
            </div>
          )}

          {/* KAW 2D QR Scanner Controls: Plug-and-play USB HID + Optional USB COM (Web Serial) */}
          {onQr && (
            <div className="flex flex-wrap items-center gap-2">
              {isWebSerialSupported() ? (
                <>
                  <button
                    type="button"
                    onClick={handleToggleKawQrSerial}
                    className={`flex-1 min-w-[200px] inline-flex items-center justify-center gap-2 py-2 px-3 rounded-xl border text-xs font-semibold transition ${
                      kawSerialConnected
                        ? 'border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                        : 'border-teal-600 bg-teal-50/70 text-teal-800 hover:bg-teal-100/80 dark:bg-teal-950/30 dark:text-teal-300 dark:border-teal-700'
                    }`}
                  >
                    <QrCode className="w-4 h-4 shrink-0" />
                    {kawSerialConnected ? `${kawSerialName} (Ngắt)` : 'Kết nối máy quét QR KAW (USB COM)'}
                  </button>
                  <select
                    value={kawBaudRate}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setKawBaudRate(val);
                      localStorage.setItem('hcmue_kaw_baud', String(val));
                    }}
                    disabled={kawSerialConnected}
                    title="Tốc độ baud máy quét QR KAW USB COM"
                    className="px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[11px] font-mono text-slate-600 dark:text-slate-300 disabled:opacity-50"
                  >
                    <option value={9600}>9600</option>
                    <option value={115200}>115200</option>
                  </select>
                </>
              ) : null}
              <div className="w-full flex items-center gap-1.5 text-[11px] text-teal-700 dark:text-teal-300 px-1">
                <QrCode className="w-3.5 h-3.5 shrink-0" />
                <span>
                  Máy quét QR <strong>KAW USB HID</strong> luôn sẵn sàng (cắm là quét mọi lúc, không cần bấm ô nhập).
                </span>
              </div>
            </div>
          )}

          {showPcGuide && (
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300 space-y-1.5 leading-relaxed">
              <div className="font-bold text-slate-800 dark:text-white">1. Đầu đọc NFC ACR1252U trên Chrome/Edge:</div>
              <div>
                • <strong>macOS / Linux / Chromebook:</strong> Bấm <strong>Kết nối ACR1252 trực tiếp (WebUSB)</strong>.
              </div>
              <div>
                • <strong>Windows (1 lần duy nhất):</strong> Mở{' '}
                <a href="https://zadig.akeo.ie/" target="_blank" rel="noreferrer" className="underline font-semibold text-[#1e3a5f] dark:text-sky-400">
                  Zadig
                </a>{' '}
                → chọn <strong>ACS ACR1252 1S CL Reader (Interface 0 / PICC)</strong> → đổi sang <strong>WinUSB</strong>. Hoặc chạy app <strong>HCMUE-NFC-Portable.exe</strong>.
              </div>
              <div className="font-bold text-slate-800 dark:text-white pt-1">2. Máy quét QR KAW (USB HID &amp; USB COM):</div>
              <div>
                • <strong>Chế độ USB HID (mặc định):</strong> Cắm dây USB là quét trực tiếp mọi lúc trên trang này. Nên chuyển <strong>UniKey sang chế độ E (tiếng Anh)</strong> để không bị lỗi ký tự khi quét mã QR URL/Base64.
              </div>
              <div>
                • <strong>Chế độ USB COM (VCP):</strong> Bấm <strong>Kết nối máy quét QR KAW (USB COM)</strong> và chọn cổng COM của KAW — hoàn toàn không bị ảnh hưởng bởi UniKey.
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
