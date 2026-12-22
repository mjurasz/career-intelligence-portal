# Career Intelligence Portal – one image for web, worker and migrations.
FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM deps AS build
WORKDIR /app
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000
RUN groupadd -r cip && useradd -r -g cip -d /app cip
# JobSpy (Python) for the LinkedIn source, in its own virtual environment
COPY scripts/jobspy/requirements.txt /tmp/jobspy-requirements.txt
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv \
  && python3 -m venv /opt/jobspy \
  && /opt/jobspy/bin/pip install --no-cache-dir --require-hashes -r /tmp/jobspy-requirements.txt \
  && rm -rf /var/lib/apt/lists/* /tmp/jobspy-requirements.txt
ENV JOBSPY_PYTHON=/opt/jobspy/bin/python
COPY --from=build --chown=cip:cip /app/package.json /app/next.config.ts /app/tsconfig.json ./
COPY --from=build --chown=cip:cip /app/node_modules ./node_modules
COPY --from=build --chown=cip:cip /app/.next ./.next
COPY --from=build --chown=cip:cip /app/src ./src
COPY --from=build --chown=cip:cip /app/drizzle ./drizzle
COPY --from=build --chown=cip:cip /app/scripts ./scripts
USER cip
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD node -e "fetch('http://127.0.0.1:3000/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node_modules/.bin/next", "start", "-H", "0.0.0.0"]
