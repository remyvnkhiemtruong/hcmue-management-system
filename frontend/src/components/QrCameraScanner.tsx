import React from 'react';

interface QrCameraScannerProps {
  onScan: (decodedText: string) => void;
  onClose?: () => void;
  continuous?: boolean;
}

export default function QrCameraScanner(_props: QrCameraScannerProps) {
  return null;
}
