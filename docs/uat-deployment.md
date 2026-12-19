# WeFix UAT deployment

- `main` push (normally a merged PR) → canonical CI → successful exact SHA → Deploy UAT on `145.225.86.36`.
- Reviewed stable tag → existing **Deploy Production** manual dispatch → production environment (`145.225.71.20`). Tag push alone still does not deploy.
- UAT uses the private `ghcr.io/maistudio-ltd/wefix-website-uat` package, full-SHA selector and digest. `v0.0.0` is an internal image/readiness version, not a Git tag. A superseded main SHA is skipped before deployment.
- CI and UAT deployment use repository-local workflow logic and GitHub-hosted runners for now; the UAT workflow does not use shared RT or mAIstudio release actions. GitHub/Docker pinned third-party actions are retained for checkout/build/publish. No changes to the production receiver installation, its workflow, or production secrets are needed for UAT. Do not copy production data or keys to UAT.

## 1. Host enrollment (human operator)

Follow the host enrolment, capacity, backup and pinned SSH requirements in [tagged-deployment.md](tagged-deployment.md). On the verified **wefix-uat** server only, after updates and reboot:

```bash
hostname -s
free -h
df -h /
sudo apt update
sudo docker version
# Install Docker only if missing, using one consistent package source.
# Do not install Ubuntu docker.io/compose-v2 over Docker CE/compose-plugin.
sudo systemctl is-active docker
sudo docker compose version
sudo ss -ltnp
sudo docker ps -a
sudo docker volume ls
```

Check the hostname is `wefix-uat`, minimum 4 GB RAM and 5 GiB free disk, no existing WeFix installation or untracked volume, port 8082 free, and no public reverse proxy. If an existing stack is present, identify its owner, Compose files, volume and backup before proceeding; do not remove or adopt it blindly. Then:

```bash
sudo adduser --disabled-password --gecos "" wefix-deploy
sudo install -d -o root -g root -m 0700 /opt/apps/wefix /opt/apps/wefix/releases /etc/wefix /var/backups/wefix
sudo install -o root -g root -m 0600 /etc/machine-id /etc/wefix/host-id
printf 'uat\n' | sudo tee /etc/wefix/deployment-environment >/dev/null
sudo chown root:root /etc/wefix/deployment-environment
sudo chmod 0600 /etc/wefix/deployment-environment
sudo install -d -o wefix-deploy -g wefix-deploy -m 0700 /home/wefix-deploy/.ssh
```

Generate a fresh SSH deployment key locally, independent of production and all human/agent keys:

```bash
ssh-keygen -t ed25519 -N '' -f ~/.ssh/wefix-uat-deploy -C wefix-uat-github-deploy
{ printf 'restrict '; cat ~/.ssh/wefix-uat-deploy.pub; } > /tmp/wefix-uat-authorized-key
scp /tmp/wefix-uat-authorized-key wefix-uat:/home/stu/wefix-uat-authorized-key
rm /tmp/wefix-uat-authorized-key
ssh wefix-uat
sudo install -o wefix-deploy -g wefix-deploy -m 0600 ~/wefix-uat-authorized-key /home/wefix-deploy/.ssh/authorized_keys
rm ~/wefix-uat-authorized-key
exit
```

From a trusted workstation checkout of the exact reviewed revision, copy `deploy/website/release.py` to a temporary file on UAT, verify its SHA256 against the local reviewed file and install root-owned:

```bash
sha256sum deploy/website/release.py
scp deploy/website/release.py wefix-uat:/home/stu/wefix-release.py
ssh wefix-uat
sha256sum ~/wefix-release.py
sudo install -o root -g root -m 0755 ~/wefix-release.py /usr/local/sbin/wefix-deploy
rm ~/wefix-release.py
printf 'wefix-deploy ALL=(root) NOPASSWD: /usr/local/sbin/wefix-deploy ""\n' |
  sudo tee /root/wefix-deploy.sudoers >/dev/null
sudo chmod 0440 /root/wefix-deploy.sudoers
sudo visudo -cf /root/wefix-deploy.sudoers && sudo install -o root -g root -m 0440 /root/wefix-deploy.sudoers /etc/sudoers.d/wefix-deploy
sudo rm /root/wefix-deploy.sudoers
sudo visudo -c
sudo -l -U wefix-deploy
id wefix-deploy
sudo ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
sudo awk '{print "145.225.86.36 " $1 " " $2}' /etc/ssh/ssh_host_ed25519_key.pub
```

Compare the two file hashes before installing; use the independently verified host key line as the GitHub known-hosts variable. The UAT workflow also checks the independently verified host fingerprint; coordinate any legitimate host-key rotation with a reviewed workflow update. The deployment account must not have Docker-group or other sudo rights. The `agent` account remains separate. Only reviewed root operators may upgrade the receiver; the UAT role file is root-owned and checked at every invocation. A deployment cannot install its own replacement receiver.

## 2. GitHub environment

Create environment `uat` in repository Settings → Environments. Restrict its deployment branch policy to `main` only; no manual approval if automatic UAT is desired. Leave production protected for stable tags and verify its `DEPLOY_HOST` is `145.225.71.20`. Ensure main requires the canonical CI gate and protected changes by PR only.

Create these UAT environment variables:

| Variable | Value |
|---|---|
| DEPLOY_HOST | 145.225.86.36 |
| DEPLOY_USER | wefix-deploy |
| DEPLOY_PORT | 22 |
| DEPLOY_SSH_KNOWN_HOSTS | Exact verified host key line above |
| GOOGLE_CLIENT_ID | UAT Google OAuth client |
| STRIPE_ACCOUNT_ID | Existing admitted WeFix **test** account |
| STRIPE_PUBLISHABLE_KEY | test publishable key |
| WEFIX_CREDIT_PACKAGES | admitted test catalogue JSON |
| MAI_REMOTE_WRITE_URL | Grafana metrics endpoint |
| MAI_GRAFANA_METRICS_USER | Grafana metrics instance ID |
| MAI_LOKI_URL | Grafana logs endpoint |
| MAI_GRAFANA_LOGS_USER | Grafana logs instance ID |

Create the following secrets in the **uat GitHub environment**, using the same names as production but independent values. Do not define these at repository or organization level for this repository: Actions can otherwise fall back to those values if an environment secret is missing. Verify the complete environment inventory before merging.

- DEPLOY_SSH_PRIVATE_KEY (private key generated above, never pasted into chat)
- BETTER_AUTH_SECRET (independent random 48+ characters)
- POSTGRES_PASSWORD (independent random 32+ characters)
- GOOGLE_CLIENT_SECRET
- STRIPE_SECRET_KEY (test only)
- STRIPE_WEBHOOK_SECRET (separate UAT endpoint signing secret)
- CHATWOOT_API_ACCESS_TOKEN (admitted WeFix account 5/API inbox 9 credential; dedicated scoped token preferred)
- MAI_SUPPORT_CREDENTIAL_ADMISSION (matching v2 admission marker for the exact token; see support/provider admission)
- MAI_METRICS_TOKEN and MAI_LOGS_TOKEN (distinct URL-safe 32+ characters)
- MAI_GRAFANA_METRICS_TOKEN and MAI_GRAFANA_LOGS_TOKEN (separate Grafana write credentials)

Use e.g. `openssl rand -hex 32` independently for the DB, auth and private collector secrets. Keep their values stable across deployments. POSTGRES_PASSWORD is the application PostgreSQL role password, not a Linux user password. It initializes a new database volume and must match the existing role password for an existing volume. Do not change only the GitHub secret for an existing database; reconcile the deployed configuration and role with a reviewed rotation procedure. Ensure the UAT GHCR package is private and linked to this repository with Actions write/read admission. No production registry secret is needed.

## 3. Application/provider boundaries

The initial UAT origin is `https://uat.wefix.pics`, including its Google OAuth redirect `https://uat.wefix.pics/api/auth/callback/google`. Configure a separate client and Stripe test webhook at `https://uat.wefix.pics/api/stripe/webhook`. Stripe is restricted to the currently admitted test account; test receipts are local to UAT. UAT shares the published Help Centre and support account 5/API inbox 9 with production by operator decision. Both support credentials must be present in GitHub; the receiver validates the same credential admission as production. UAT tickets use a separate contact identifier namespace, an environment attribute and a visible test-ticket marker. They appear in the real staff inbox and may trigger notifications/automations; same-email collision with an existing contact fails closed rather than linking cross-environment tickets. Do not copy production data into UAT. UAT loads its own test GTM container from the `uat` environment's `GTM_CONTAINER_ID` variable, and only after a visitor accepts analytics. The receiver refuses the production container on UAT, and an older receiver refuses any GTM ID there, so install the updated receiver before a deploy that sets one. The application still has incumbent external links; do not treat it as a sandbox of those external services. Verify provider access and ownership with synthetic accounts; UAT is not staff-only until the separately configured access gateway is installed. Restrict its use and do not submit real customer data. A root operator must install the reviewed updated release receiver on UAT before enabling the shared support credentials; the old receiver rejects them. Telemetry uses the admitted `uat` label and `wefix-uat` host; collectors are not started by deployment.

Keep port 8082 loopback-only. Prepare DNS/TLS and team-only ingress as a separate review (the deployment workflow changes none of them). For private readiness after deployment, from the server use `curl -fsS http://127.0.0.1:8082/health/ready`. Confirm the SHA against the successful main CI run. A deployment failure or a preserved pending witness follows the existing recovery procedure; never remove a witness or database volume blindly.
