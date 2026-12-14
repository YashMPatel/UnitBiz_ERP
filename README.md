# UnitBiz ERP

Clean ERP foundation for UnitBiz ERP (`unitbiz-erp`), with a single company-wide double-entry General Ledger. Head Office, Trading, and Factory are reporting tags only; they never create separate cash, bank, debtor, creditor, or ledger books.

## Run locally

The project reads its root `.env` file. Create one from the example and set a persistent secret before starting:

```powershell
Copy-Item .env.example .env
python -c "import secrets; print(secrets.token_urlsafe(64))"
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python manage.py migrate
python manage.py seed_unitbiz_demo
python manage.py runserver
```

Put the generated value in `DJANGO_SECRET_KEY`; for local development set `DEBUG=True` and `CORS_ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173`. The `.env` file is ignored by Git.

PostgreSQL is the configured primary database (`DB_ENGINE=django.db.backends.postgresql`, database `unitbiz_erp`). Set `DB_USER`, `DB_PASSWORD`, `DB_HOST`, and `DB_PORT` in `.env` for the local server. If `DB_ENGINE` is unset, Django uses the optional SQLite database at `DJANGO_DB_PATH`.

The demo seed creates `UNIN` and `UNCA`, three cost centres, empty accounts, zero-quantity sample lots, and demo users. It does not create opening balances. Use `python manage.py seed_unitbiz_demo --sample-capital-deposit` only to explicitly post the optional balanced INR 25,000 partner-capital/bank deposit.

## Frontend

```powershell
cd frontend
npm install
npm run dev
npm run build
```

The frontend attaches the access JWT to API requests, refreshes it once after a `401`, and returns to sign-in if the refresh token has expired.

## Accounting guarantees

- Draft vouchers use temporary `TMP-*` numbers and do not touch the General Ledger.
- Admin submissions for partner capital, fixed assets, and opening balances are posted in the same transaction with `#CAP-*`, `#AST-*`, and `#OPN-*` numbers; failed postings leave no draft behind.
- Approval roles use the company's saved limit matrix; Owner / Admin is unlimited.
- Posted lines enter one unified ledger in a database transaction; debit and credit totals must match exactly to the cent.
- Staff cost-centre assignment and single-company access are enforced server-side.
- A locked financial year rejects new backdated vouchers.

Set a unique `DJANGO_SECRET_KEY`, configure `DJANGO_ALLOWED_HOSTS`, and set `DEBUG=False` before deployment. Production mode refuses to start without an explicit secret key and enables HTTPS-related security settings.
