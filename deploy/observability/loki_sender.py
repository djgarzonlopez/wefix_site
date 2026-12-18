"""Inactive collector-side Loki sender. Never import into the control service."""
from __future__ import annotations

import base64
import http.client
import json
import re
import ssl
import time
from dataclasses import dataclass, field
from typing import Mapping

import log_validation

ENDPOINT = re.compile(r"https://(logs-prod-[a-z0-9](?:[a-z0-9-]{0,50}[a-z0-9])?\.grafana\.net)/loki/api/v1/push")
TIMEOUT_S = 5
MAX_BODY = 128 * 1024
KEYS = (
    "MAI_LOGS_TOKEN", "MAI_LOGS_HOST",
    "MAI_LOGS_ENVIRONMENT", "MAI_LOKI_URL", "MAI_GRAFANA_LOGS_USER",
    "MAI_GRAFANA_LOGS_TOKEN",
)


@dataclass(frozen=True)
class Config:
    host: str
    instance: str
    environment: str
    user: str
    token: str = field(repr=False)
    local_token: str = field(repr=False)


def configure(env: Mapping[str, str]) -> Config | None:
    """Offline shape checks only; absent/invalid/disabled always fail closed."""
    try:
        values = {key: env.get(key, "") for key in KEYS}
        if any(type(value) is not str for value in values.values()):
            return None
        endpoint = ENDPOINT.fullmatch(values["MAI_LOKI_URL"])
        checks = (
            (values["MAI_LOGS_TOKEN"], r"[A-Za-z0-9_-]{32,128}"),
            (values["MAI_LOGS_HOST"], r"wefix-[a-z0-9](?:[a-z0-9-]{0,51}[a-z0-9])?"),
            (values["MAI_LOGS_ENVIRONMENT"], r"development|staging|uat|production|prelaunch"),
            (values["MAI_GRAFANA_LOGS_USER"], r"[1-9][0-9]{0,19}"),
            (values["MAI_GRAFANA_LOGS_TOKEN"], r"glc_[A-Za-z0-9_+/=-]{32,4092}"),
        )
        if endpoint is None or any(re.fullmatch(pattern, value) is None for value, pattern in checks):
            return None
        if values["MAI_LOGS_TOKEN"] == env.get("MAI_METRICS_TOKEN"):
            return None
        if values["MAI_GRAFANA_LOGS_TOKEN"] == env.get("MAI_GRAFANA_METRICS_TOKEN"):
            return None
        return Config(endpoint.group(1), values["MAI_LOGS_HOST"],
                      values["MAI_LOGS_ENVIRONMENT"], values["MAI_GRAFANA_LOGS_USER"],
                      values["MAI_GRAFANA_LOGS_TOKEN"], values["MAI_LOGS_TOKEN"])
    except Exception:
        return None


@dataclass(frozen=True)
class Outcome:
    accepted: int = 0
    delivered: int = 0
    reason: str = "disabled"


def send(env: Mapping[str, str], records) -> Outcome:
    """One bounded batch, one HTTPS request, no redirect, response body or retry.

    Only canonical validated records enter the request. Socket timeouts are
    per-operation, not a hard end-to-end DNS/slow-peer deadline. A future
    isolated collector supervisor must enforce its own overall budget.
    """
    cfg = configure(env)
    if cfg is None:
        return Outcome()
    conn = None
    count = 0
    try:
        batch = log_validation.validate_batch(records, now_ns=time.time_ns())
        count = len(batch)
        if not count:
            return Outcome(reason="empty")
        # A single stable technical stream per instance; IDs are never labels.
        body = json.dumps({"streams": [{
            "stream": {"service_name": "wefix-website", "product": "wefix", "environment": cfg.environment,
                       "instance": cfg.instance},
            "values": [[str(stamp), line] for stamp, line in sorted(batch, key=lambda x: x[0])],
        }]}, separators=(",", ":"), ensure_ascii=True).encode("ascii")
        if len(body) > MAX_BODY:
            return Outcome(count, 0, "oversize")
        auth = base64.b64encode((cfg.user + ":" + cfg.token).encode("ascii")).decode("ascii")
        # Direct stdlib HTTPS: ignores proxy env, verifies hostname/certificate,
        # no redirect support, fixed host and path. Never read remote body.
        conn = http.client.HTTPSConnection(cfg.host, port=443, timeout=TIMEOUT_S,
                                          context=ssl.create_default_context())
        conn.request("POST", "/loki/api/v1/push", body=body,
                     headers={"Authorization": "Basic " + auth,
                              "Content-Type": "application/json",
                              "Connection": "close"})
        response = conn.getresponse()
        if response.status == 204:
            return Outcome(count, count, "accepted")
        return Outcome(count, 0, "rejected")
    except Exception:
        return Outcome(count, 0, "unavailable")
    finally:
        if conn is not None:
            try:
                conn.close()
            except Exception:
                pass
