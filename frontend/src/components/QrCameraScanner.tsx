import React, { useEffect, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { Camera, AlertTriangle } from 'lucide-react';

interface QrCameraScannerProps {
  onScan: (decodedText: string) => void;
  onClose?: () => void;
  continuous?: boolean;
}

export default function QrCameraScanner({ onScan, onClose, continuous = true }: QrCameraScannerProps) {
  const containerId = useRef(`hcmue-qr-${Math.random().toString(36).slice(2, 9)}`).current;
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const onScanRef = useRef(onScan);
  const onCloseRef = useRef(onClose);
  onScanRef.current = onScan;
  onCloseRef.current = onClose;

  const [cameras, setCameras] = useState<Array<{ id: string; label: string }>>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [starting, setStarting] = useState(true);
  const lastDecodedRef = useRef<{ text: string; ts: number }>({ text: '', ts: 0 });

  useEffect(() => {
    let cancelled = false;

    const init = async () => {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        setErrorMsg('Trình duyệt yêu cầu kết nối HTTPS để truy cập Camera.');
        setStarting(false);
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true });
        stream.getTracks().forEach((t) => t.stop());

        const devices = await Html5Qrcode.getCameras();
        if (cancelled) return;
        if (!devices || devices.length === 0) {
          setErrorMsg('Không tìm thấy camera nào trên thiết bị này.');
          setStarting(false);
          return;
        }
        setCameras(devices);
        const backCam = devices.find((d) => /back|rear|environment|sau/i.test(d.label));
        setSelectedCameraId((backCam || devices[0]).id);
      } catch (err: any) {
        if (!cancelled) {
          const name = err?.name || '';
          if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
            setErrorMsg('Bạn đã từ chối quyền truy cập Camera. Vui lòng cấp quyền Camera trong trình duyệt rồi thử lại.');
          } else {
            setErrorMsg(`Không thể khởi động Camera: ${err?.message || name || 'Lỗi không xác định'}`);
          }
          setStarting(false);
        }
      }
    };

    init();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!selectedCameraId) return;
    let active = true;
    setStarting(true);
    setErrorMsg('');

    const startScanner = async () => {
      try {
        if (scannerRef.current) {
          await scannerRef.current.stop().catch(() => {});
          try {
            scannerRef.current.clear();
          } catch {}
        }
        const scanner = new Html5Qrcode(containerId, {
          verbose: false,
          experimentalFeatures: { useBarCodeDetectorIfSupported: true },
        });
        scannerRef.current = scanner;

        await scanner.start(
          selectedCameraId,
          {
            fps: 15,
            qrbox: (viewfinderWidth: number, viewfinderHeight: number) => {
              const size = Math.max(180, Math.floor(Math.min(viewfinderWidth, viewfinderHeight) * 0.72));
              return { width: size, height: size };
            },
          },
          (decodedText) => {
            if (!active) return;
            const now = Date.now();
            if (lastDecodedRef.current.text === decodedText && now - lastDecodedRef.current.ts < 2500) {
              return;
            }
            lastDecodedRef.current = { text: decodedText, ts: now };
            onScanRef.current(decodedText);
            if (!continuous) {
              scanner.stop().catch(() => {});
              onCloseRef.current?.();
            }
          },
          () => {}
        );
        if (active) setStarting(false);
      } catch (err: any) {
        if (active) {
          setErrorMsg(`Lỗi mở camera: ${err?.message || 'Vui lòng thử chọn camera khác'}`);
          setStarting(false);
        }
      }
    };

    startScanner();

    return () => {
      active = false;
      const inst = scannerRef.current;
      scannerRef.current = null;
      if (inst) {
        inst.stop().catch(() => {});
      }
    };
  }, [selectedCameraId, containerId, continuous]);

  return (
    <div className="space-y-2">
      {cameras.length > 1 && (
        <div className="flex items-center gap-2">
          <Camera className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <select
            value={selectedCameraId}
            onChange={(e) => setSelectedCameraId(e.target.value)}
            className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
          >
            {cameras.map((c, idx) => (
              <option key={c.id} value={c.id}>
                {c.label || `Camera ${idx + 1}`}
              </option>
            ))}
          </select>
        </div>
      )}

      {errorMsg ? (
        <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      ) : (
        <div className="relative rounded-xl overflow-hidden bg-black min-h-[260px]">
          {starting && (
            <div className="absolute inset-0 flex items-center justify-center text-xs text-white/80 z-10">
              Đang khởi động Camera...
            </div>
          )}
          <div id={containerId} className="w-full" />
        </div>
      )}
    </div>
  );
}
