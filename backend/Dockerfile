# backend/Dockerfile
FROM node:20-alpine AS deps
WORKDIR /app
# copy package files first for better caching
COPY package*.json ./
RUN npm ci --production

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
# copy prod node_modules
COPY --from=deps /app/node_modules ./node_modules
# copy app source
COPY . .

# ensure server listens on process.env.PORT or 4000
EXPOSE 4000

# non-root user (optional but recommended)
RUN addgroup -S appgroup && adduser -S appuser -G appgroup
USER appuser

CMD ["node", "server.js"]
