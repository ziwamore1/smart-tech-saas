# Backend Dockerfile
FROM public.ecr.aws/docker/library/node:22-alpine AS builder

WORKDIR /app

# Install build dependencies for native modules (canvas, etc.)
RUN apk add --no-cache python3 build-base cairo-dev pango-dev libjpeg-turbo-dev giflib-dev librsvg-dev pixman-dev openssl

# Install dependencies (including devDependencies needed for build)
COPY package*.json ./
RUN npm ci --legacy-peer-deps

# Copy source code (including prisma schema)
# .dockerignore excludes node_modules to avoid overwriting Alpine builds
COPY . .

# Generate Prisma client from schema (OpenSSL 3 detection)
RUN npx prisma generate

# Build the application (swc builder — low memory, ~10x faster than tsc)
RUN node --max-old-space-size=1024 ./node_modules/@nestjs/cli/bin/nest.js build && \
    echo "=== BUILD SUCCESS ===" && \
    test -f /app/dist/main.js && \
    echo "=== DIST VERIFIED ===" || \
    (echo "=== BUILD FAILED ===" && ls -la /app/ && exit 1)

# Production stage
FROM public.ecr.aws/docker/library/node:22-alpine

WORKDIR /app

# Install build dependencies for native modules (canvas, etc.)
RUN apk add --no-cache --virtual .build-deps python3 build-base cairo-dev pango-dev libjpeg-turbo-dev giflib-dev librsvg-dev pixman-dev

# Install OpenSSL for Prisma engine — NOT in .build-deps so it persists after cleanup
RUN apk add --no-cache openssl

# Install Chromium for Puppeteer PDF generation
RUN apk add --no-cache chromium
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium-browser
ENV PUPPETEER_SKIP_DOWNLOAD=true

# Copy package.json and install ALL deps (including dev, needed for build at runtime if start command rebuilds)
COPY package*.json ./
RUN npm ci --legacy-peer-deps && npm cache clean --force

# Copy built application from builder
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/CBC_SYLLABI ./CBC_SYLLABI
COPY --from=builder /app/CBC_ASSESSMENT_GUIDELINE ./CBC_ASSESSMENT_GUIDELINE
COPY --from=builder /app/src/scripts ./src/scripts

# Copy Handlebars templates for report card generation
COPY --from=builder /app/src/templates ./src/templates

# Official institutional return workbooks used by the exact Excel renderer.
COPY --from=builder /app/hr_profile_docs ./hr_profile_docs

# Copy the Smart Tech seal used by certificate rendering.
COPY --from=builder /app/smart_tech_images ./smart_tech_images

# Remove build-only deps to shrink image
RUN apk del .build-deps

# Generate Prisma client from schema (OpenSSL 3 detection)
RUN npx prisma generate

# Create logs and uploads directory
RUN mkdir -p logs uploads/cbc-syllabi

# Port auto-detected by Railway via PORT env var

# Run as non-root user
RUN addgroup -g 1001 -S nodejs && \
    adduser -S nodejs -u 1001 && \
    chown -R nodejs:nodejs /app/logs /app/uploads
USER nodejs

# Railway runs migrations in preDeployCommand; the container only starts the API.
CMD ["node", "dist/main.js"]
