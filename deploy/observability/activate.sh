#!/bin/sh
# Shared, offline validation. Never echo values or run Alloy unless every check passes.
set -eu
export LC_ALL=C
hold() {
    printf 'HOLD: collector %s\n' "$1" >&2
    exit 78
}
matches() {
    # grep is line-oriented: reject embedded newlines before exact matching.
    case "$1" in
        *'
'*) return 1 ;;
    esac
    printf '%s\n' "$1" | grep -Eqx "$2"
}
matches "${MAI_METRICS_TOKEN:-}" '[A-Za-z0-9_-]{32,128}' || hold "invalid scrape credential"
matches "${MAI_OBSERVABILITY_HOST:-}" 'wefix-[a-z0-9]([a-z0-9-]{0,51}[a-z0-9])?' || hold "invalid stable host alias"
matches "${MAI_OBSERVABILITY_ENVIRONMENT:-}" 'development|staging|uat|production|prelaunch' || hold "invalid environment"
# Exact Grafana Cloud Prometheus HTTPS endpoint, without userinfo, port, query, fragment or redirect.
matches "${MAI_REMOTE_WRITE_URL:-}" 'https://prometheus-[a-z0-9]([a-z0-9-]{0,50}[a-z0-9])?\.grafana\.net/api/prom/push' || hold "invalid Grafana metrics endpoint"
matches "${MAI_GRAFANA_METRICS_USER:-}" '[1-9][0-9]{0,19}' || hold "invalid Grafana metrics account"
matches "${MAI_GRAFANA_METRICS_TOKEN:-}" 'glc_[A-Za-z0-9_+/=-]{32,4092}' || hold "invalid Grafana access policy token"
case "${1:-}" in
    --check)
        printf 'COLLECTOR_CONFIG=VALID_SHAPE_ONLY\n'
        ;;
    --run)
        exec /bin/alloy run --server.http.listen-addr=127.0.0.1:12345 \
            --storage.path=/var/lib/alloy/data /etc/alloy/config.alloy
        ;;
    *) hold "unknown command" ;;
esac
