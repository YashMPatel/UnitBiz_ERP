# UnitBiz ERP — production deployment

Push to `main` → GitHub Actions builds both images on arm64, runs the Django
checks and tests, pushes to GHCR → the server pulls them within 3 minutes
(`unitbiz-pull.timer`) → the API container runs `migrate` and starts.
A failed check pushes nothing, so the running version stays up. The server never builds.

| Service | What | Reachable from |
|---|---|---|
| `unitbiz-web` | nginx: React build, proxies `/api/` | reverse proxy network only |
| `unitbiz-api` | Django + gunicorn | `unitbiz-web` only |
| `unitbiz-db` | PostgreSQL 16 | `unitbiz-api` only |

No host ports are published. TLS is terminated by an existing reverse proxy,
which must share `EDGE_NETWORK` and forward `UNITBIZ_ADDRESS` to `unitbiz-web:8080`
with `X-Forwarded-Proto: https`. Django admin (`/admin/`) is not exposed.

## Server setup (once)

```bash
sudo mkdir -p /opt/unitbiz && sudo chown $USER /opt/unitbiz
git clone git@github.com:YashMPatel/UnitBiz_ERP.git /opt/unitbiz
cd /opt/unitbiz/deploy
cp .env.example .env && chmod 600 .env   # fill in, see comments
./pull-update.sh
sudo cp unitbiz-*.service unitbiz-*.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now unitbiz-pull.timer unitbiz-backup.timer
```

The GHCR packages must be public, so the server needs no token.

## Operations (in `/opt/unitbiz/deploy`)

```bash
journalctl -u unitbiz-pull.service -n 50     # deploy log
docker compose logs -f unitbiz-api           # app log
sudo systemctl start unitbiz-pull.service    # deploy now
docker compose exec unitbiz-api python manage.py createsuperuser
```

Roll back: set `UNITBIZ_IMAGE_TAG` in `.env` to a full commit SHA and deploy now.
Migrations are not undone by this.

## Backups

`unitbiz-backup.timer` dumps the database daily at 02:45 into `deploy/backups/`
(newest 14 kept). They live on the same server: copy them elsewhere too.

```bash
./backup-db.sh                               # dump now
# Restore (replaces all current data):
docker compose stop unitbiz-api
docker compose exec -T unitbiz-db dropdb -U unitbiz unitbiz_erp
docker compose exec -T unitbiz-db createdb -U unitbiz unitbiz_erp
docker compose exec -T unitbiz-db pg_restore -U unitbiz -d unitbiz_erp --no-owner < backups/<file>.dump
docker compose up -d
```
