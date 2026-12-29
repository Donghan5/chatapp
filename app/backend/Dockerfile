FROM node:20-alpine

WORKDIR /usr/src/app

COPY package.json package-lock.json ./
COPY app/backend/package.json app/backend/
COPY app/frontend/package.json app/frontend/
COPY packages/common-types/package.json packages/common-types/
# Dev dependencies stay: the server still needs bcrypt, kafkajs and others listed there.
RUN npm ci --no-audit --no-fund

COPY tsconfig.base.json ./
COPY packages packages
COPY app/backend app/backend
COPY demo/check.mjs demo/check.mjs
RUN npm run build -w backend

WORKDIR /usr/src/app/app/backend
RUN mkdir -p uploads && chown -R node:node uploads
USER node

EXPOSE 3000

CMD ["node", "dist/main"]
