"""Isolated, bounded, at-most-once structured log collection."""
from __future__ import annotations

import http.client
import json
import os
import subprocess
import sys
import time

import log_validation
import loki_sender

MAX_WIRE = 160 * 1024
POLL_SECONDS = 5
CYCLE_DEADLINE_SECONDS = 15


def pull(config):
    """Fixed private endpoint. No proxy, redirects, raw error or body logging."""
    connection = http.client.HTTPConnection("website", port=3000, timeout=5)
    try:
        connection.request("POST", "/metrics/events", body=b"", headers={
            "Authorization": "Bearer " + config.local_token,
            "Content-Length": "0",
            "Connection": "close",
        })
        response = connection.getresponse()
        if response.status != 200:
            raise ValueError("private drain unavailable")
        if response.getheader("Content-Type", "").split(";", 1)[0] != "application/json":
            raise ValueError("unexpected wire format")
        raw = response.read(MAX_WIRE + 1)
        if len(raw) > MAX_WIRE:
            raise ValueError("oversized wire response")
        records = json.loads(raw.decode("ascii"))
        if type(records) is not list or len(records) > log_validation.MAX_BATCH:
            raise ValueError("unexpected wire batch")
        return tuple(tuple(record) for record in records
                     if type(record) is list and len(record) == 2)
    finally:
        connection.close()


def once(env):
    cfg = loki_sender.configure(env)
    if cfg is None:
        return 78
    try:
        records = pull(cfg)
        result = loki_sender.send(env, records)
        return 0 if result.reason in ("accepted", "empty") else 1
    except Exception:
        return 1


def supervise(env):
    if loki_sender.configure(env) is None:
        return 78
    # A fresh isolated subprocess enforces a wall-clock budget even when DNS
    # or a slow peer defeats a socket's per-operation timeout. No replay.
    child_env = {key: env[key] for key in loki_sender.KEYS}
    last = None
    while True:
        try:
            result = subprocess.run(
                [sys.executable, "-B", __file__, "--once"], env=child_env,
                stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL, timeout=CYCLE_DEADLINE_SECONDS,
            )
            state = "OK" if result.returncode == 0 else "UNAVAILABLE"
        except (OSError, subprocess.SubprocessError):
            state = "UNAVAILABLE"
        if state != last:
            print("LOG_COLLECTOR=" + state, flush=True)
            last = state
        time.sleep(POLL_SECONDS)


if __name__ == "__main__":
    if sys.argv[1:] == ["--once"]:
        raise SystemExit(once(os.environ))
    if sys.argv[1:]:
        raise SystemExit(64)
    raise SystemExit(supervise(os.environ))
