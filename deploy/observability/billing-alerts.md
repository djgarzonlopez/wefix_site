# WeFix Stripe sandbox alert specification

Do not provision active rules until the isolated sandbox runtime has been admitted, the authenticated /metrics handler has appended billingCandidate.exposition(), the worker is running, and the collector environment label is verified. The dashboard's constant environment must match that admitted non-production label (default sandbox). Never point this candidate at production. Use Grafana Cloud datasource grafanacloud-prom, folder WeFix Observability. All thresholds below are initial proposed operational defaults, not commercial policy. Evaluate every minute, use a 5-minute recovery hold where supported. No data before admission is expected; after admission missing metrics must be investigated independently of a zero backlog. Use max rather than sum for replicated database snapshots.

| Rule | PromQL | Condition | Pending |
| --- | --- | --- | --- |
| Billing snapshot unhealthy | min(wefix_billing_snapshot_up{job="wefix-website",product="wefix",environment="sandbox"}) | below 1 | 2m |
| Billing metrics absent | absent_over_time(wefix_billing_snapshot_up{job="wefix-website",product="wefix",environment="sandbox"}[5m]) | above 0 | 2m |
| Paid credits delayed | max(wefix_billing_oldest_state_seconds{job="wefix-website",product="wefix",environment="sandbox",state="paid"}) | above 600 | 5m |
| Fulfilment retries | sum(increase(wefix_billing_operations_total{job="wefix-website",product="wefix",environment="sandbox",operation="fulfilment",outcome="retry"}[15m])) | above 3 | 2m |
| Webhook errors | sum(increase(wefix_billing_operations_total{job="wefix-website",product="wefix",environment="sandbox",operation="webhook",outcome="error"}[15m])) | above 5 | 2m |
| Payment review queue | max(wefix_billing_purchases{job="wefix-website",product="wefix",environment="sandbox",state="review"}) | above 0 | 5m |

For review, inspect restricted purchase records and Stripe payment evidence; never retry payment or reverse credits automatically. For delayed fulfilment verify worker status, isolated ledger availability and purchase receipt before intervention. Invalid signature traffic may contribute to webhook errors; do not infer failed legitimate payments from that counter. A successful reconciliation check does not imply a paid session. Oldest-state age is based on updated_at, not original payment time. Worker liveness, independent risk-event recovery and age since first payment still require instrumentation. No alert rules are active as part of this PR.
