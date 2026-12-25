# EC2 deployment for TRAPit web

This guide deploys the Next.js web app from this monorepo to one Ubuntu EC2 instance behind Nginx with HTTPS for `trapit.in` and `www.trapit.in`.

The Expo mobile app is not hosted on EC2. Only the web app under `apps/web` is deployed here.

## Important persistence constraint

TRAPit web currently stores tests, groups, question banks, and history in one JSON file on disk by default.

Poll questions, scheduled polls, and poll attempts can be moved to DynamoDB by setting the poll-store environment variables documented below.

That means this deployment guide is safe for:

1. One EC2 instance
2. One PM2 app process
3. Persistent data stored outside the Git checkout
4. Optional DynamoDB-backed poll storage for cross-device poll access

That also means this guide is not safe for:

1. Multiple EC2 instances behind a load balancer
2. Multiple PM2 cluster workers writing the same file
3. Auto-scaling without moving the remaining file-backed state to a real database

## Question pool incident recovery

Treat a missing pool in the UI as an access incident until the live data proves that the pool record is absent. Before changing production data, copy the live file and record its hash:

```bash
mkdir -p /tmp/trapit-pool-incident
cp /var/lib/trapit/testing-workspace.json /tmp/trapit-pool-incident/live.json
sha256sum /tmp/trapit-pool-incident/live.json
ls -lt /var/backups/trapit/testing-workspace-*.json | head
```

Validate the selected backup against live data, then create a staged selective merge without applying it:

```bash
./infra/ec2/validate-testing-data.sh \
   /var/backups/trapit/testing-workspace-BACKUP.json \
   /var/lib/trapit/testing-workspace.json

node infra/ec2/recover-question-pools.cjs \
   --live /var/lib/trapit/testing-workspace.json \
   --backup /var/backups/trapit/testing-workspace-BACKUP.json \
   --output /tmp/trapit-pool-incident/staged.json

./infra/ec2/validate-testing-data.sh \
   /tmp/trapit-pool-incident/staged.json \
   /var/lib/trapit/testing-workspace.json
```

Review the command report, restored owners, restored question counts, and unresolved question IDs. If a Cognito account was recreated, prepare an audited JSON ownership map from old subject to new subject and pass it with `--ownership-map`. Do not use a full restore to repair a subset of pools.

Apply only after the staged file is approved:

```bash
node infra/ec2/recover-question-pools.cjs \
   --live /var/lib/trapit/testing-workspace.json \
   --backup /var/backups/trapit/testing-workspace-BACKUP.json \
   --apply

./infra/ec2/validate-testing-data.sh /var/lib/trapit/testing-workspace.json
```

The recovery command creates a `.pre-pool-recovery-*.json` rollback copy beside the live file. Keep that copy until pool visibility, ownership, sharing, and question counts have been verified. The super-admin diagnostic endpoint `/api/admin/pools/diagnostics?identifier=...&sub=...` reports why each pool is visible and identifies missing question references without returning question content.

## Recommended architecture

1. EC2 instance runs the Next.js server on port `3000`.
2. Nginx listens on ports `80` and `443`.
3. Route 53 points `trapit.in` and `www.trapit.in` to the EC2 public IP.
4. Certbot issues a Let's Encrypt certificate.
5. PM2 keeps the Node.js process running.

## Page loading and performance verification

The web booking page requests `/api/apportion/<shareCode>?compact=1`. This keeps
booking metadata separate from branding images instead of repeating base64
images for every service and address. Images are fetched through the same
authenticated booking API using content-versioned URLs and private browser
caching. Replacing an image changes its URL. Existing stored branding and API
clients that do not request compact mode keep their original format.

Workspace refreshes are serialized with one latest trailing refresh, so realtime
events cannot start overlapping full dashboard request batches. Independent
requests within a batch run in parallel. The event stream disables Nginx response
buffering and cleans up subscriptions on timeout, disconnect, or cancellation.

After deploying, verify in browser Developer Tools:

1. Booking metadata contains no `data:image/` strings. With four services and two
   addresses, the regression fixture must stay below 30 KB even with a large
   promotional image.
2. Branding images load separately and are reused from browser cache when switching
   services. Changing a promotional image generates a new URL.
3. Rapid service/address changes preserve the final selection and availability.
   Superseded metadata requests may be cancelled intentionally.
4. Dashboard API requests within each loading stage start together; realtime
   events do not produce overlapping full refresh batches.
5. Booking, invitation, permissions, Business Panel saves, and live game updates
   still work. Check for HTTP/2 stream errors and correlate any remaining failures
   with Nginx/application logs and EC2 metrics.

These code changes do not resize EBS or change the live Nginx configuration.
An HTTP/2 protocol error still requires production verification; large responses
and duplicate loads alone do not prove its underlying transport cause.

## 1. Create the EC2 instance

Use these baseline choices:

1. AMI: Ubuntu Server 24.04 LTS
2. Instance type: `t3.small` or larger
3. Storage: at least `20 GB`
4. Security group inbound rules:
   - SSH `22` from your IP
   - HTTP `80` from `0.0.0.0/0`
   - HTTPS `443` from `0.0.0.0/0`

Attach an Elastic IP if you want the public IP to stay stable.

## 2. Point Route 53 to EC2

In the hosted zone for `trapit.in` create:

1. `A` record for `trapit.in` to the EC2 public IP or Elastic IP
2. `A` record for `www.trapit.in` to the same IP

Wait for DNS to resolve before requesting the SSL certificate.

## 3. Install server dependencies

SSH into the instance and run:

```bash
sudo apt update
sudo apt install -y nginx git curl build-essential
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs
sudo npm install -g corepack pm2
corepack enable
```

Verify versions:

```bash
node -v
npm -v
pnpm -v
```

If `pnpm -v` fails, run:

```bash
corepack prepare pnpm@9.15.0 --activate
```

## 4. Upload the code

Clone into `/var/www/trapit`:

```bash
sudo mkdir -p /var/www
sudo chown -R $USER:$USER /var/www
git clone <your-repo-url> /var/www/trapit
cd /var/www/trapit
```

If the repo is already present, pull the latest changes instead.

## 5. Add production environment variables

Create the production env file:

```bash
cp .env.example apps/web/.env.production
```

Edit `apps/web/.env.production` and fill in at least:

```bash
COGNITO_REGION=...
COGNITO_USER_POOL_ID=...
COGNITO_WEB_CLIENT_ID=...
COGNITO_MOBILE_CLIENT_ID=...
COGNITO_ADMIN_GROUP=admins
COGNITO_USER_GROUP=users
TRAPIT_COOKIE_DOMAIN=trapit.in
NEXT_PUBLIC_COGNITO_REGION=...
NEXT_PUBLIC_COGNITO_USER_POOL_ID=...
NEXT_PUBLIC_COGNITO_WEB_CLIENT_ID=...
EXPO_PUBLIC_API_BASE_URL=https://trapit.in
TRAPIT_DATA_DIR=/var/lib/trapit
TRAPIT_POLL_STORE_MODE=file
TRAPIT_NOTIFICATION_WORKER_SECRET=<generate-a-long-random-secret>
NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY=<web-push-public-vapid-key>
WEB_PUSH_PRIVATE_KEY=<web-push-private-vapid-key>
WEB_PUSH_SUBJECT=mailto:admin@trapit.in
```

If you want automatic user group assignment in Cognito, also provide AWS credentials on the instance with permission for `cognito-idp:AdminAddUserToGroup`.

Set `TRAPIT_COOKIE_DOMAIN=trapit.in` when both `trapit.in` and `www.trapit.in` point at this deployment. That makes the secure auth cookies available on both hosts so signed-in users keep their session when opening a public poll link on either domain.

One common EC2 approach is to attach an IAM role to the instance instead of storing AWS keys in env files.

To receive WhatsApp replies (shown in Super Admin Manage Upgrades), also set `WHATSAPP_APP_SECRET` (Meta app dashboard → App settings → Basic) and `WHATSAPP_WEBHOOK_VERIFY_TOKEN` (any long random value). In Meta → WhatsApp → Configuration, set the callback URL to `https://trapit.in/api/webhooks/whatsapp` with the same verify token and subscribe to the `messages` field. Without the app secret every incoming message is rejected with HTTP 503.

If you want poll responses shared across web devices and public QR sessions, switch the poll store to DynamoDB instead:

```bash
TRAPIT_POLL_STORE_MODE=dynamodb
TRAPIT_DYNAMODB_REGION=us-east-1
TRAPIT_POLL_QUESTIONS_TABLE=trapit-poll-questions
TRAPIT_SCHEDULED_POLLS_TABLE=trapit-scheduled-polls
TRAPIT_POLL_ATTEMPTS_TABLE=trapit-poll-attempts
TRAPIT_SIGNIN_ACTIVITY_TABLE=trapit-signin-activity
```

Create those tables using the examples in `infra/dynamodb/README.md`, and give the EC2 instance role these permissions on them: `dynamodb:BatchGetItem`, `dynamodb:GetItem`, `dynamodb:PutItem`, `dynamodb:Query`, and `dynamodb:Scan`.

For the new sign-in activity table specifically, you can attach the example policy document in `infra/dynamodb/trapit-signin-activity-policy.json` after replacing `REGION` and `ACCOUNT_ID` with your AWS values.

`TRAPIT_DATA_DIR` moves the web app data file outside the Git checkout so deployments do not overwrite test history, group data, or results. The live file becomes `/var/lib/trapit/testing-workspace.json`.

`TRAPIT_NOTIFICATION_WORKER_SECRET` protects the internal notification worker endpoint that sends free Expo push reminders for tests and polls starting soon. Use a long random value and keep the same value in the cron command below.

`NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY`, `WEB_PUSH_PRIVATE_KEY`, and `WEB_PUSH_SUBJECT` enable free browser push notifications for web users. Generate the VAPID keys once with:

```bash
cd /var/www/trapit
corepack pnpm --filter @trapit/web exec web-push generate-vapid-keys
```

Put the public key in `NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY`, the private key in `WEB_PUSH_PRIVATE_KEY`, and a contact email in `WEB_PUSH_SUBJECT`. Because `NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY` is compiled into the browser bundle, set these values before running the deployment build.

## 5.1 Create the persistent application data directory

Run this once on the server:

```bash
sudo mkdir -p /var/lib/trapit
sudo chown -R $USER:$USER /var/lib/trapit
chmod +x infra/ec2/prepare-persistent-data.sh infra/ec2/validate-testing-data.sh infra/ec2/backup-data.sh infra/ec2/restore-data.sh infra/ec2/deploy-web.sh
./infra/ec2/prepare-persistent-data.sh
```

Verify the file exists:

```bash
ls -l /var/lib/trapit/testing-workspace.json
```

If the script reports that no file exists yet, that is acceptable on a brand new deployment. The app will create the file on first write.

## 6. Install dependencies and build

From `/var/www/trapit` run:

```bash
corepack pnpm install --frozen-lockfile
corepack pnpm --filter @trapit/web build
```

## 7. Start the app with PM2

Start the app with the checked-in PM2 config:

```bash
pm2 start /var/www/trapit/infra/ec2/ecosystem.config.cjs --only trapit-web
pm2 save
pm2 startup systemd
```

The checked-in PM2 config already sets `TRAPIT_DATA_DIR=/var/lib/trapit`.

After `pm2 startup systemd`, run the command PM2 prints to finish startup registration.

Check the app:

```bash
pm2 status
pm2 logs trapit-web
curl http://127.0.0.1:3000
```

## 7.1 Enable free push reminders

The app includes an internal worker endpoint. Browser test/poll alerts cover creation/sharing, thirty minutes before and one minute before each instance, for explicit invitees and assigned group members only. Browser appointment/invitation alerts use the same phases and notify only the customer. There is no additional start-time alert; reminder phases already passed when an event is created/shared are skipped. Mobile reminders retain their existing Expo behavior. This has no per-message Renflair/SMS cost, but users must allow notifications through the user-dashboard card so their subscription can be registered. HTTPS is required; iOS browser push requires a supported Home Screen installation. The one-minute worker targets these due times but cannot guarantee exact browser/OS delivery.

Set `EXPO_PUBLIC_API_BASE_URL=https://trapit.in` (or `https://www.trapit.in`) in the web server runtime environment for browser subscription origin validation behind Nginx. Both exact HTTPS production hosts are supported; unrelated origins and untrusted forwarded headers are not accepted. Keep VAPID keys stable across releases.

The same authenticated endpoint catches up Apportion slot-end Delayed transitions, day-end Missed transitions, durable staff management handovers and pending notification retries. Slots retain their type/time until Done or Missed at the first IST midnight at/after their saved end; queues retain their existing expiry/Absent behavior. Proven automatically converted active slots are restored; ambiguous conversions are logged with appointment IDs for review. It runs inside the existing web process; cron must not run a separate script that writes the appointment files. Keep exactly one web app process while persistence is file-backed.

Back up the entire persistent data directory before deployment, including testing-workspace.json, apportion-appointments.json and notification-state.json (or the configured TRAPIT_NOTIFICATION_FILE). The notification store now retains scheduling intents, observed recipient/instance keys, the historical baseline and per-subscription deliveries. Preexisting schedules are not replayed as new confirmations on first initialization; scheduling hooks baseline before mutation and the worker recovers missing intents after restart. DynamoDB polls still require this persistent local notification store. Existing notification cron settings remain one minute with the connection/request timeouts above. No database or additional worker process is required.

Add a cron job on the EC2 instance to call the worker every minute:

```bash
crontab -e
```

Add this line, replacing the secret with the same `TRAPIT_NOTIFICATION_WORKER_SECRET` value from `apps/web/.env.production`:

```cron
* * * * * curl --connect-timeout 10 --max-time 55 -fsS -X POST https://trapit.in/api/internal/notifications/run -H "Authorization: Bearer REPLACE_WITH_TRAPIT_NOTIFICATION_WORKER_SECRET" >/tmp/trapit-notifications.log 2>&1
```

To test manually after deployment:

```bash
curl -i -X POST https://trapit.in/api/internal/notifications/run -H "Authorization: Bearer REPLACE_WITH_TRAPIT_NOTIFICATION_WORKER_SECRET"
```

The response includes `tokensChecked`, `browserSubscriptionsChecked`, and `sent`. Duplicate reminders are prevented by `notification-state.json` under `TRAPIT_DATA_DIR`.

Delivery failures return HTTP 503 with diagnostic errors and remain retryable. Verify VAPID configuration and worker responses after deployment; expired browser subscriptions are removed on 404/410 responses. A successful transport followed by a crash before recording can still redeliver. Browser/OS delivery latency is outside the worker's control.

Replace the previous five-minute entry rather than adding a second job. Missed runs catch up on the next successful call; normal transition latency is up to roughly one minute. Overlapping worker requests are serialized in the app process. Successful push deliveries are recorded per device so ordinary retries do not repeat them, but a crash between delivery and recording can still redeliver a push. In-app notices remain durable without notification permission; browser delivery requires subscriptions and VAPID configuration.

## 8. Configure Nginx reverse proxy

Copy the sample config:

```bash
sudo cp infra/ec2/nginx-trapit.conf /etc/nginx/sites-available/trapit
sudo ln -s /etc/nginx/sites-available/trapit /etc/nginx/sites-enabled/trapit
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t
sudo systemctl reload nginx
```

The checked-in Nginx config includes larger proxy header buffers for Cognito sign-in responses. For an existing site, compare the sample with the live configuration and merge only the required buffer/upload directives, preserving existing Certbot TLS and HTTP/2 settings. Validate with `nginx -t` before reloading.

Business image uploads now require the supplied `client_max_body_size 20m` setting. Without it, Nginx's default 1 MB limit can reject valid base64 image payloads with an HTML 413 response before Next.js receives them. The application limits combined branding requests to 18 MiB and each image to 2 MB; the proxy returns JSON for its own 413 errors. Reapply the updated configuration, run `nginx -t`, and reload Nginx. These repository changes do not update a running server automatically.

Use the named `@trapit_upload_too_large` error handler as supplied. Redirecting 413 errors to a normal internal URI can trigger the same body-size check again and produce an HTML 413 instead of the JSON response. Verify that an unauthenticated 18 MiB request reaches application authentication and a 21 MiB request returns HTTP 413 with `Content-Type: application/json`; these checks do not replace an authenticated image-upload test.

Back up the full persistent directory before the version-two delegation/schedule migration. First panel/directory access creates `testing-workspace.json.delegation-capacity-v2.backup` beside the configured workspace store, removes delegations conflicting with two-slot reservations or global service exclusivity, and notifies owners/former Admins. Obsolete custom date/weekly hours are cleared; intentional full-day leave, current schedules and appointment dates/status/history are preserved. Run one web process; do not execute migrations through independent file-writing scripts. Browser schedule phases and appointment browser-outbox baselines migrate without replaying old creation alerts.

At this stage HTTP should work, but HTTPS will not until the certificate is created.

## 9. Issue the HTTPS certificate

Install Certbot:

```bash
sudo apt install -y certbot python3-certbot-nginx
```

Request the certificate:

```bash
sudo certbot --nginx -d trapit.in -d www.trapit.in
```

Choose the redirect option when Certbot asks whether HTTP traffic should redirect to HTTPS.

Then verify renewal:

```bash
sudo systemctl status certbot.timer
sudo certbot renew --dry-run
```

## 10. Verify the deployment

Test these URLs:

1. `http://trapit.in`
2. `https://trapit.in`
3. `http://www.trapit.in`
4. `https://www.trapit.in`

Expected behavior:

1. HTTP redirects to HTTPS
2. `www.trapit.in` redirects to `trapit.in`
3. The Next.js app loads over HTTPS

## Updating after code changes

When you push new code to the server, use the deployment script so the live data file is backed up before the app is rebuilt and restarted:

```bash
cd /var/www/trapit
./infra/ec2/deploy-web.sh
```

What the script does:

1. Ensures the persistent data directory exists
2. Migrates repo-scoped data to `/var/lib/trapit/testing-workspace.json` if needed
3. Validates that the live JSON file is readable and contains production data
4. Creates a timestamped backup in `/var/backups/trapit`
5. Pulls the latest code with `git pull --ff-only`
6. Installs dependencies and rebuilds the web app
7. Restarts PM2
8. Verifies the app responds on `http://127.0.0.1:3000`

After restart, verify the app still points at the external data file and confirm that the backup file was created:

```bash
pm2 logs trapit-web --lines 50
ls -l /var/lib/trapit/testing-workspace.json
ls -lt /var/backups/trapit | head
```

The backup script refuses to create a normal backup if the live file is invalid JSON or contains no recoverable workspace data. Suspect files are copied to `/var/backups/trapit/quarantine` so a bad 0-count file does not become the newest trusted backup.

For market launch, configure off-server backups as well. If the EC2 instance has an IAM role with S3 write access, set this before deployment or in the shell that runs backup jobs:

```bash
export TRAPIT_BACKUP_S3_URI=s3://YOUR_BUCKET/trapit/testing-workspace
./infra/ec2/backup-data.sh
```

When `TRAPIT_BACKUP_S3_URI` is set, each validated local backup is also uploaded to S3.

Poll question pictures live in `poll-images/` inside the data directory. The backup script copies them to `/var/backups/trapit/poll-images/` (and syncs them to S3 when configured); copy that folder back into the data directory when restoring on a new server.

Do not keep production data in `/var/www/trapit/apps/web/data/testing-workspace.json` after migration. That file lives inside the repo checkout and can be replaced during future updates.

## Restoring data from a backup

If you ever need to restore the live JSON store, use:

```bash
./infra/ec2/validate-testing-data.sh /var/backups/trapit/testing-workspace-YYYYMMDD-HHMMSS.json /var/lib/trapit/testing-workspace.json
./infra/ec2/restore-data.sh /var/backups/trapit/testing-workspace-YYYYMMDD-HHMMSS.json
pm2 restart trapit-web --update-env
```

The restore script validates the selected backup before replacing production data. It refuses invalid JSON, empty backups, and backups that would destructively reduce an existing non-empty live file. It first creates one more backup of the current live file, then performs an atomic restore.

Only bypass the guard for a deliberate fresh reset:

```bash
TRAPIT_ALLOW_DANGEROUS_RESTORE=1 TRAPIT_ALLOW_EMPTY_DATA_FILE=1 ./infra/ec2/restore-data.sh /path/to/confirmed-empty-file.json
```

Do not use the bypass during normal production recovery.

## Selectively recovering missing question pools

Do not restore the whole workspace when only some users' pools or questions are missing. A whole-file restore can remove newer tests, attempts, polls, groups, and other production records.

First take a fresh validated backup and identify the newest historical backup that still contains the affected pools:

```bash
cd /var/www/trapit
./infra/ec2/backup-data.sh
./infra/ec2/validate-testing-data.sh /var/backups/trapit/testing-workspace-YYYYMMDD-HHMMSS.json /var/lib/trapit/testing-workspace.json
```

Run the selective recovery utility without `--apply`. Dry-run is the default. It writes a staged preview but does not change the live file:

```bash
node infra/ec2/recover-question-pools.cjs \
   --live /var/lib/trapit/testing-workspace.json \
   --backup /var/backups/trapit/testing-workspace-YYYYMMDD-HHMMSS.json \
   --output /tmp/testing-workspace-pool-recovery-preview.json

./infra/ec2/validate-testing-data.sh \
   /tmp/testing-workspace-pool-recovery-preview.json \
   /var/lib/trapit/testing-workspace.json
```

Review `restoredPoolsByOwner`, `restoredQuestionsByOwner`, and `unresolvedQuestionIds` in the report. Existing live IDs always win, and only missing pools plus their referenced missing questions are added. All other live collections remain unchanged.

If Cognito users were recreated and their `sub` identifiers changed, prepare a reviewed JSON mapping. Do not infer this mapping from names alone:

```json
{
   "old-cognito-sub": "current-cognito-sub"
}
```

Repeat the dry run with `--ownership-map /secure/path/ownership-map.json`. Compare the staged records and verify each mapping with Cognito and the affected account owner before applying it.

After review and approval, run the same command with `--apply`. The utility refuses unresolved question references, creates a timestamped pre-merge copy beside the live file, and atomically replaces the live JSON:

```bash
node infra/ec2/recover-question-pools.cjs \
   --live /var/lib/trapit/testing-workspace.json \
   --backup /var/backups/trapit/testing-workspace-YYYYMMDD-HHMMSS.json \
   --ownership-map /secure/path/ownership-map.json \
   --output /tmp/testing-workspace-pool-recovery-approved.json \
   --apply

pm2 restart trapit-web --update-env
pm2 logs trapit-web --lines 100
```

Sign in as every affected user and verify pool and question counts, then verify the super-admin view. Retain the pre-merge copy until all accounts are confirmed. Do not use `TRAPIT_ALLOW_DANGEROUS_RESTORE` for this selective recovery.

## Recurring production backups

Add a cron job so backups happen even when no deployment is running:

```bash
crontab -e
```

Example, every 15 minutes:

```cron
*/15 * * * * cd /var/www/trapit && TRAPIT_BACKUP_S3_URI=s3://YOUR_BUCKET/trapit/testing-workspace ./infra/ec2/backup-data.sh >/tmp/trapit-backup.log 2>&1
```

If you do not use S3 yet, remove `TRAPIT_BACKUP_S3_URI=...`, but keep the cron job so local backups are frequent.

## Safe next deployment checklist

For your next deployment on the current server, use this order:

1. Back up the live repo-scoped data file if it still contains the latest history.
2. Copy that file into `/var/lib/trapit/testing-workspace.json`.
3. Set `TRAPIT_DATA_DIR=/var/lib/trapit` in `apps/web/.env.production` or the PM2 config.
4. Run `./infra/ec2/deploy-web.sh`.
5. Confirm recent test history is still visible in the browser.

## Common issues

### App works on port 3000 but not in browser

Check:

1. Security group allows ports `80` and `443`
2. Nginx is running: `sudo systemctl status nginx`
3. DNS records point to the correct public IP
4. PM2 is running the app: `pm2 status`

### Auth cookies are missing in production

This app marks cookies as secure in production. Access the site over `https://trapit.in`, not plain HTTP.

### Cognito user group assignment fails

The server-side sign-up route needs AWS permission to call `AdminAddUserToGroup`. Use an EC2 IAM role with the required policy.