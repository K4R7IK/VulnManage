# VulnManage

A self-hosted dashboard for tracking vulnerabilities across an organisation. Upload Nessus scans, and VulnManage follows every finding from the day it is first seen until it is fixed, including when it comes back years later.

## What it does

- Imports Nessus exports, both `.nessus` (XML) and CSV.
- Tracks each finding continuously with first seen and last seen dates, instead of comparing fixed quarters.
- Keeps a full history per finding: detected, fixed, reopened, status changes and comments.
- Reopens a finding that returns after being fixed, with its original history attached.
- Matches hosts to assets by scanner host ID, MAC address, FQDN or hostname, and by IP only when none of those disagree.
- Marks a finding fixed only when a later scan covers its asset and no longer reports it. Hosts missing from a scan are left alone.
- Holds your asset inventory and maps every scanned host back to it, so you can see listed assets that are never scanned and scanned hosts that are not listed.
- Supports risk acceptance and false positives, with a required justification.
- Tracks SLA deadlines per severity, with the policy set per tenant.
- Shows a dashboard with open findings over time, SLA compliance, average time to fix, the most widespread vulnerabilities and asset coverage, for the whole tenant or one business unit.
- Separates tenants completely, each with its own business units, users, assets and findings.
- Has four roles: viewer, analyst, tenant admin and platform admin.

## Run it

You need Docker or Podman with the compose plugin.

```bash
git clone https://github.com/K4R7IK/VulnManage.git
cd VulnManage
cp .env.example .env
# edit .env and set POSTGRES_PASSWORD

docker compose up -d --build
# or: podman compose up -d --build
```

Open `http://localhost:3000`. On first start you are asked to create the administrator, the organisation and its first business unit. After that, go to Scans and upload a Nessus export.

Database migrations run automatically every time the app container starts.

### Settings

All settings live in `.env`.

| Variable | Default | Meaning |
| --- | --- | --- |
| `POSTGRES_PASSWORD` | none | Database password. Required. Letters and digits only. |
| `APP_PORT` | `3000` | Host port for the web UI. |
| `COOKIE_SECURE` | `false` | Set to `true` when you serve the app over HTTPS. |
| `MAX_UPLOAD_MB` | `500` | Largest scan file accepted. |

### HTTPS

The app speaks plain HTTP. For anything beyond a trusted network, put a reverse proxy with TLS in front of it (Caddy, nginx, Traefik) and set `COOKIE_SECURE=true`. Make sure the proxy passes the `Host` header through and allows request bodies as large as `MAX_UPLOAD_MB`.

### Backups

Everything that matters is in the `db` volume. To take a backup:

```bash
docker compose exec db pg_dump -U vulnmanage vulnmanage > backup.sql
```

### Upgrading from the old version

This is a rewrite with a new data model, and data from the earlier quarter-based version is not migrated. Start with a fresh database volume and upload your scans again, oldest first.

## Which export to use

Prefer the `.nessus` export. It carries the scan time and the host details (FQDN, MAC address, operating system) that make asset matching reliable. CSV works too, with two limits: you supply the scan date yourself, and a host only counts as scanned if it has at least one row in the file.

Upload scans in any order. A scan older than what is already known adds history but never changes the current status of a finding.

## Asset inventory

On the Assets page, upload a CSV with one asset per row. The columns are `hostname`, `fqdn`, `ip`, `mac`, `os`, `owner`, `criticality`, `environment` and `description`, and each row needs at least one of the first four. Common header names such as "IP Address" or "Host Name" are recognised, and a template is linked on the page.

A scanned host is matched to an inventory record by MAC address, FQDN, hostname or IP, in that order of trust. The page then shows:

- assets in the inventory that were scanned recently
- assets in the inventory with no scan for 30 days
- assets in the inventory that no scan has ever reached
- hosts a scan found that are not in the inventory

Each scan also records how many of its hosts were not in the inventory. IP ranges are not supported in the file, only single addresses.

## SLA

Each tenant has a number of days allowed to fix a finding for each severity. The defaults are 7, 30, 90 and 180 days for critical, high, medium and low, and a tenant admin can change them under Settings. The clock starts when a finding is first seen. A finding that returns after a fix gets a new deadline from the day it came back.

## Develop

```bash
cp .env.example .env        # point DATABASE_URL at a local Postgres
npm install
npm run db:deploy
npm run dev
```

```bash
npm run typecheck
npm run lint
npm test                    # set TEST_DATABASE_URL to also run the import tests
```

The stack is Next.js, React, Mantine, Prisma and PostgreSQL.

## Roadmap

- Nessus API sync, so finished scans import without an upload
- SLA adjusted by asset criticality
- Audit log
- More scanners
