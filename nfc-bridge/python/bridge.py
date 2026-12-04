#!/usr/bin/env python3
"""
HCMUE MS - PC/SC NFC Local Bridge
Reuses APDU [0xFF, 0xCA, 0x00, 0x00, 0x00] and SW 90 00 logic from legacy read_nfc.py.
Runs on the local computer (Windows / Linux / macOS / Raspberry Pi) with a USB/integrated PC/SC NFC reader
and forwards normalized UIDs over HTTPS to the HCMUE MS backend.
"""
import argparse
import json
import os
import platform
import time
import uuid
import requests
from smartcard.System import readers
from smartcard.util import toHexString

APDU_GET_UID = [0xFF, 0xCA, 0x00, 0x00, 0x00]
CONFIG_PATH = os.path.expanduser("~/.hcmue_nfc_bridge.json")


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
    args = parser.parse_args()

    cfg = load_config()
    if args.pair:
        if not args.server:
            raise SystemExit("--server is required when using --pair")
        cfg = pair_device(args.server, args.pair, args.name)

    if not cfg.get("token") or not cfg.get("server_url"):
        raise SystemExit("Device not paired. Run with --server <URL> --pair <CODE> first.")

    print(f"[HCMUE Bridge] Starting PC/SC listener -> {cfg['server_url']}")
    last_uid = ""
    last_ts = 0.0
    last_hb = 0.0

    while True:
        now = time.time()
        if now - last_hb > 30:
            send_heartbeat(cfg)
            last_hb = now

        try:
            avail = readers()
            if not avail:
                time.sleep(1.5)
                continue
            # Auto-detect ACR1252 / ARC1252 NFC reader on PC
            acr_readers = [r for r in avail if "acr1252" in str(r).lower() or "arc1252" in str(r).lower()]
            reader = acr_readers[0] if acr_readers else avail[min(args.reader_index, len(avail) - 1)]
            conn = reader.createConnection()
            try:
                conn.connect()
                resp, sw1, sw2 = conn.transmit(APDU_GET_UID)
                if sw1 == 0x90 and sw2 == 0x00:
                    uid = normalize_uid(resp)
                    if uid and (uid != last_uid or now - last_ts > args.debounce):
                        last_uid = uid
                        last_ts = now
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
