# WeFix Stripe billing observability

The website uses the production hosting environment with Stripe test credentials before launch. The `environment` label identifies hosting; `payment_mode` identifies Stripe test or live. Never sum test and live payment records. Database snapshots use max across replicas.

The dashboard UID is `wefix-billing` in WeFix Observability. The versioned rule definitions are in billing-rules.json. Eight Grafana-managed rules are provisioned in the existing WeFix website group and remain paused until deployment acceptance.

## Admission checklist

1. Deploy the reviewed website image and updated Alloy configuration.
2. Verify authenticated private metrics, expected production environment label and exactly the configured payment mode.
3. Confirm dashboard data and zero backlog or explain existing purchases.
4. Exercise a sandbox checkout and signed webhook, verify receipt and fulfilment, and confirm the corresponding metrics.
5. Read back the eight rules, confirm routing and enable them only after the preceding checks. At live cutover verify the mode has switched and no stale test series are interpreted as live.

Rules use five-minute recovery holds and initial operational thresholds. Missing metrics has a separate alert; other rules treat no data as OK. The absence rule detects loss of all supported modes, not the loss of one mode during a mixed-mode deployment. The website supports exactly one configured mode per deployment; mode transitions require verification.

| Rule | Threshold | Pending |
| --- | --- | --- |
| Billing snapshot unhealthy | below 1 | 2m |
| Billing metrics absent | no sample for 5m | 2m |
| Paid credits delayed | oldest paid state above 600 seconds | 5m |
| Credit fulfilment retries | above 3 per 15m | 2m |
| Stripe webhook errors | above 5 per 15m | 2m |
| Payment review queue | above 0 | 5m |
| Billing worker stalled | no completed queue iteration for 5m | 2m |
| Billing worker unhealthy | last cycle unhealthy, after 3m startup grace | 2m |

For review, inspect restricted purchase records and Stripe payment evidence; never retry payment or reverse credits automatically. Invalid signature traffic may contribute to webhook errors. A successful reconciliation check does not imply a paid session. Paid-state age is measured from the first locally verified payment timestamp; allocation retries cannot reset it. Legacy outstanding paid rows use creation time as a conservative fallback. Other state ages use updated_at. Worker gauges are per instance; an idle worker records completed checks even with no purchases. These alerts detect uncaught queue failures and stalled execution, not every provider-level failure (handled retries have their own counters). Independent risk-event recovery remains a separate feature.
