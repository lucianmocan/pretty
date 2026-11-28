FROM node:22-alpine AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM dependencies AS development
RUN sha256sum package-lock.json | awk '{print $1}' > node_modules/.scripture-package-lock.sha256
COPY docker-entrypoint.sh /usr/local/bin/scripture-entrypoint
RUN chmod +x /usr/local/bin/scripture-entrypoint
COPY . .
EXPOSE 3000
ENTRYPOINT ["scripture-entrypoint"]
CMD ["npm", "run", "dev"]

FROM dependencies AS build
COPY . .
ENV SCRIPTURE_STANDALONE=1 NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:22-alpine AS production
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 3000
CMD ["node", "server.js"]
