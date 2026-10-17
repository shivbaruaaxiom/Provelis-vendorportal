# Vendor Portal — FastAPI backend
# Build context: Compass/vendor-portal/backend/
#   az acr build --registry axiomnexusacr81508 \
#     --image vendor-portal-api:latest \
#     --file Compass/vendor-portal/backend/Dockerfile \
#     Compass/vendor-portal/backend/
FROM python:3.11-slim AS base
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
RUN apt-get update && apt-get install -y --no-install-recommends \
        gcc libpq-dev \
    && rm -rf /var/lib/apt/lists/*
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
EXPOSE 8000
# Run migrations manually before first deploy:
#   kubectl exec -n axiom deployment/vendor-portal-api -- python scripts/apply_sql_migration.py <script>.sql
# --max-requests/jitter recycle workers periodically so a slow memory leak can't
# be amplified into an OOM under sustained load; jitter staggers restarts so both
# workers never recycle at once.
CMD ["gunicorn", "app.main:app", "--workers", "2", "--worker-class", "uvicorn.workers.UvicornWorker", "--bind", "0.0.0.0:8000", "--timeout", "120", "--max-requests", "1000", "--max-requests-jitter", "100"]
