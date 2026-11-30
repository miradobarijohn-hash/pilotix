# Image unique pour l'API, le worker et la CI (ce qui est testé est ce qui est déployé).
# --build-arg WITH_SHAP=false : image plus légère (contributions par ablation au lieu de SHAP).
FROM python:3.12-slim AS build
ARG WITH_SHAP=true
ENV PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1 PIP_DEFAULT_TIMEOUT=120 \
    UV_HTTP_TIMEOUT=300 UV_CONCURRENT_DOWNLOADS=4
RUN pip install uv==0.5.11
WORKDIR /build
COPY pyproject.toml ./
RUN uv venv /opt/venv && \
    if [ "$WITH_SHAP" = "true" ]; then EXTRA="--extra explain"; else EXTRA=""; fi && \
    VIRTUAL_ENV=/opt/venv uv pip install -r pyproject.toml $EXTRA

FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends fonts-dejavu-core && rm -rf /var/lib/apt/lists/* \
    && useradd --create-home --uid 1000 app
COPY --from=build /opt/venv /opt/venv
ENV PATH=/opt/venv/bin:$PATH PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 \
    LOCAL_STORAGE_DIR=/app/storage MODEL_DIR=/app/models
WORKDIR /app
COPY --chown=app:app . .
RUN mkdir -p /app/storage /app/models && chown -R app:app /app/storage /app/models
USER app
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s \
    CMD python -c "import os,urllib.request; urllib.request.urlopen(f'http://127.0.0.1:{os.environ.get(\"PORT\",\"8000\")}/health')" || exit 1
CMD ["sh", "scripts/start.sh"]
