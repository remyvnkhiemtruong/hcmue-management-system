#!/usr/bin/env python3
"""
HCMUE MS - PC/SC NFC Local Bridge
Reuses APDU [0xFF, 0xCA, 0x00, 0x00, 0x00] and SW 90 00 logic from legacy read_nfc.py.
Runs on the local computer (Windows / Linux / macOS / Raspberry Pi) with a USB/integrated PC/SC NFC reader
and forwards normalized UIDs over HTTPS to the HCMUE MS backend.
"""
import argparse
import base64
import hashlib
import json
import os
import platform
import socket
import struct
import threading
import time
import uuid
import requests
from smartcard.System import readers
from smartcard.util import toHexString

APDU_GET_UID = [0xFF, 0xCA, 0x00, 0x00, 0x00]
CONFIG_PATH = os.path.expanduser("~/.hcmue_nfc_bridge.json")
WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"


class BrowserWsServer:
    """Broadcasts ACR1252 NFC UIDs directly to PC Web Browsers via ws://127.0.0.1:8765."""

    def __init__(self, host="127.0.0.1", port=8765):
        self.host = host
        self.port = port
        self._clients = set()
        self._lock = threading.Lock()
        self._last_status = {"type": "status", "ready": False, "reader": "", "message": "Đang chờ đầu đọc ACR1252..."}

    def start(self):
        threading.Thread(target=self._serve, daemon=True).start()

    def _encode(self, text: str) -> bytes:
        data = text.encode("utf-8")
        n = len(data)
        if n < 126:
            return bytes([0x81, n]) + data
        if n < 65536:
            return struct.pack("!BBH", 0x81, 126, n) + data
        return struct.pack("!BBQ", 0x81, 127, n) + data

    def broadcast(self, payload: dict):
        if payload.get("type") == "status":
            self._last_status = payload
        frame = self._encode(json.dumps(payload, ensure_ascii=False))
        dead = []
        with self._lock:
            for c in list(self._clients):
                try:
                    c.sendall(frame)
                except Exception:
                    dead.append(c)
            for c in dead:
                self._clients.discard(c)
                try:
                    c.close()
                except Exception:
                    pass

    def _serve(self):
        try:
            srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
            srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            srv.bind((self.host, self.port))
            srv.listen(16)
            print(f"[HCMUE Bridge] Local Browser WebSocket listening on ws://{self.host}:{self.port}")
        except Exception as e:
            print(f"[HCMUE Bridge] WebSocket bind skipped: {e}")
            return
        while True:
            try:
                conn, _ = srv.accept()
                threading.Thread(target=self._handle, args=(conn,), daemon=True).start()
            except Exception:
                break

    def _handle(self, conn: socket.socket):
        try:
            req = conn.recv(4096).decode("utf-8", errors="ignore")
            key = ""
            for line in req.splitlines():
                if line.lower().startswith("sec-websocket-key:"):
                    key = line.split(":", 1)[1].strip()
                    break
            if not key:
                conn.close()
                return
            acc = base64.b64encode(hashlib.sha1((key + WS_GUID).encode("ascii")).digest()).decode("ascii")
            conn.sendall(
                f"HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: {acc}\r\n\r\n".encode("ascii")
            )
            with self._lock:
                self._clients.add(conn)
            conn.sendall(self._encode(json.dumps(self._last_status, ensure_ascii=False)))
            while True:
                if not conn.recv(1024):
                    break
        except Exception:
            pass
        finally:
            with self._lock:
                self._clients.discard(conn)
            try:
                conn.close()
            except Exception:
                pass


def normalize_uid(raw_bytes) -> str:
    return toHexString(raw_bytes).replace(" ", "").upper()


def load_config():
    if os.path.exists(CONFIG_PATH):
        with open(CONFIG_PATH, "r", encoding="utf-8") as f:
            return json.load(f)
    return {}


def save_config(cfg):
    with open(CONFIG_PATH, "w", encoding="utf-8") as f:
        json.dump(cfg, f, indent=2)


def pair_device(server_url: str, code: str, device_name: str):
    url = f"{server_url.rstrip('/')}/api/devices/pair"
    res = requests.post(
        url,
        json={
            "code": code.strip().upper(),
            "name": device_name,
            "deviceType": "PC_BRIDGE",
            "platform": platform.system(),
            "capabilities": {"nfc": True, "pcsc": True},
        },
        timeout=10,
    )
    res.raise_for_status()
    data = res.json()
    cfg = {"server_url": server_url.rstrip("/"), "device_id": data["deviceId"], "token": data["token"], "name": data["name"]}
    save_config(cfg)
    print(f"[HCMUE Bridge] Paired successfully as '{data['name']}' (ID: {data['deviceId']})")
    return cfg


def send_heartbeat(cfg):
    try:
        requests.post(
            f"{cfg['server_url']}/api/devices/heartbeat",
            headers={"x-device-token": cfg["token"]},
            json={"bridgeVersion": "1.0.0"},
            timeout=5,
        )
    except Exception:
        pass


def send_uid(cfg, uid: str, session_id: str | None):
    payload = {
        "uid": uid,
        "platform": f"PCSC_{platform.system().upper()}",
        "requestId": str(uuid.uuid4()),
    }
    if session_id:
        payload["sessionId"] = session_id
    try:
        res = requests.post(
            f"{cfg['server_url']}/api/scan/nfc",
            headers={"x-device-token": cfg["token"]},
            json=payload,
            timeout=10,
        )
        data = res.json()
        print(f"[HCMUE Bridge] UID={uid} -> status={data.get('status')} | {data.get('message')}")
    except Exception as e:
        print(f"[HCMUE Bridge] Error sending UID {uid}: {e}")


def main():
    parser = argparse.ArgumentParser(description="HCMUE MS PC/SC NFC Local Bridge")
    parser.add_argument("--server", help="Server URL, e.g. https://160.191.242.238:8443")
    parser.add_argument("--pair", help="6-character pairing code from Admin -> Devices")
    parser.add_argument("--name", default=f"NFC Bridge ({platform.node()})", help="Device display name")
    parser.add_argument("--session", help="Optional Attendance Session ID")
    parser.add_argument("--reader-index", type=int, default=0, help="PC/SC reader index")
    parser.add_argument("--debounce", type=float, default=3.0, help="Duplicate scan debounce seconds")
    parser.add_argument("--browser-only", action="store_true", help="Only stream UIDs to PC browser via ws://127.0.0.1:8765 (no pairing required)")
    args = parser.parse_args()

    ws_server = BrowserWsServer()
    ws_server.start()

    cfg = load_config()
    if args.pair:
        if not args.server:
            raise SystemExit("--server is required when using --pair")
        cfg = pair_device(args.server, args.pair, args.name)

    if not args.browser_only and (not cfg.get("token") or not cfg.get("server_url")):
        print("[HCMUE Bridge] Running in PC Browser WebSocket mode only (ws://127.0.0.1:8765).")
        args.browser_only = True

    print(f"[HCMUE Bridge] Starting PC/SC listener (ACR1252 ready) -> {'Browser WS only' if args.browser_only else cfg['server_url']}")
    last_uid = ""
    last_ts = 0.0
    last_hb = 0.0
    last_reader_name = ""

    while True:
        now = time.time()
        if not args.browser_only and now - last_hb > 30:
            send_heartbeat(cfg)
            last_hb = now

        try:
            avail = readers()
            if not avail:
                if last_reader_name != "__NONE__":
                    last_reader_name = "__NONE__"
                    ws_server.broadcast({"type": "status", "ready": False, "reader": "", "message": "Chưa phát hiện đầu đọc ACR1252"})
                time.sleep(1.5)
                continue
            # Auto-detect ACR1252 / ARC1252 PICC NFC reader on PC
            acr_picc = [r for r in avail if ("acr1252" in str(r).lower() or "arc1252" in str(r).lower()) and "picc" in str(r).lower()]
            acr_readers = [r for r in avail if "acr1252" in str(r).lower() or "arc1252" in str(r).lower()]
            reader = acr_picc[0] if acr_picc else (acr_readers[0] if acr_readers else avail[min(args.reader_index, len(avail) - 1)])
            rname = str(reader)
            if rname != last_reader_name:
                last_reader_name = rname
                ws_server.broadcast({"type": "status", "ready": True, "reader": rname, "message": f"ACR1252 sẵn sàng: {rname}"})
            conn = reader.createConnection()
            try:
                conn.connect()
                resp, sw1, sw2 = conn.transmit(APDU_GET_UID)
                if sw1 == 0x90 and sw2 == 0x00:
                    uid = normalize_uid(resp)
                    if uid and (uid != last_uid or now - last_ts > args.debounce):
                        last_uid = uid
                        last_ts = now
                        ws_server.broadcast({"type": "uid", "uid": uid, "reader": rname})
                        if not args.browser_only:
                            send_uid(cfg, uid, args.session)
            finally:
                try:
                    conn.disconnect()
                except Exception:
                    pass
        except Exception:
            pass

        time.sleep(0.25)


if __name__ == "__main__":
    main()
