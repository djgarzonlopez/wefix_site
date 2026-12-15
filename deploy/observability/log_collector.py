"""Isolated, bounded, at-most-once structured log collection."""
from __future__ import annotations

import http.client
import json
import os
import subprocess
import sys
import time
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import log_validation
import loki_sender

MAX_WIRE = 160 * 1024
POLL_SECONDS = 5
OUTCOMES = {0: 'accepted', 10: 'empty', 11: 'validation_loss', 12: 'delivery_failed', 13: 'drain_failed', 14: 'delivery_and_validation_failed', 78: 'configuration_failed'}


class Health:
    def __init__(self):
        self.lock = threading.Lock()
        self.counts = dict.fromkeys((*OUTCOMES.values(), 'timeout', 'worker_failed'), 0)
        self.last = 0

    def record(self, outcome):
        with self.lock:
            self.counts[outcome] += 1
            self.last = int(time.time())

    def exposition(self):
        with self.lock:
            lines = ['# TYPE wefix_log_collector_cycles_total counter']
            lines.extend(f'wefix_log_collector_cycles_total{{outcome="{key}"}} {value}' for key, value in self.counts.items())
            lines.extend(['# TYPE wefix_log_collector_last_cycle_timestamp_seconds gauge', f'wefix_log_collector_last_cycle_timestamp_seconds {self.last}'])
            return ('\n'.join(lines) + '\n').encode('ascii')


def metrics_server(health):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def do_GET(self):
            if self.path != '/metrics':
                self.send_error(404)
                return
            body = health.exposition()
            self.send_response(200)
            self.send_header('Content-Type', 'text/plain; version=0.0.4')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    class Server(HTTPServer):
        def get_request(self):
            conn, address = super().get_request()
            conn.settimeout(2)
            return conn, address

    return Server(('0.0.0.0', 9100), Handler)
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
        return tuple(tuple(record) if type(record) is list else None for record in records)
    finally:
        connection.close()


def once(env):
    cfg = loki_sender.configure(env)
    if cfg is None:
        return 78
    try:
        records = pull(cfg)
    except Exception:
        return 13
    try:
        result = loki_sender.send(env, records)
        lost = result.accepted < len(records)
        if result.reason not in ('accepted', 'empty'):
            return 14 if lost else 12
        if lost:
            return 11
        return 0 if result.reason == 'accepted' else 10
    except Exception:
        return 12


def supervise(env):
    if loki_sender.configure(env) is None:
        return 78
    # A fresh isolated subprocess enforces a wall-clock budget even when DNS
    # or a slow peer defeats a socket's per-operation timeout. No replay.
    child_env = {key: env[key] for key in loki_sender.KEYS}
    health = Health()
    server = metrics_server(health)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    last = None
    while True:
        try:
            result = subprocess.run(
                [sys.executable, "-B", __file__, "--once"], env=child_env,
                stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL, timeout=CYCLE_DEADLINE_SECONDS,
            )
            outcome = OUTCOMES.get(result.returncode, "worker_failed")
        except subprocess.TimeoutExpired:
            outcome = "timeout"
        except (OSError, subprocess.SubprocessError):
            outcome = "worker_failed"
        health.record(outcome)
        state = "OK" if outcome in ("accepted", "empty") else "UNAVAILABLE"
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
