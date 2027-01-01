# UnitBiz ERP (Universal Core) — Backend API Docker Image
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

# psycopg[binary] bundles libpq; upgrade because the base image lags Debian security fixes.
RUN apt-get update && apt-get upgrade -y && rm -rf /var/lib/apt/lists/*

COPY requirements.txt /app/
# pip is dropped after install: the read-only runtime never installs anything.
RUN pip install -r requirements.txt && pip uninstall -y pip

COPY manage.py /app/
COPY backend /app/backend
COPY ledger /app/ledger

RUN mkdir -p /app/staticfiles && \
    DJANGO_SECRET_KEY=build-only-placeholder DEBUG=0 python manage.py collectstatic --no-input

USER 65534
EXPOSE 8000
# ponytail: migrate on every start is fine for one replica; move to a one-off job if scaled out.

CMD ["sh", "-c", "python manage.py migrate --no-input && exec gunicorn backend.wsgi:application --bind 0.0.0.0:8000 --workers 2 --timeout 120"]
