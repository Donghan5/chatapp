FROM node:20-alpine AS builder

WORKDIR /usr/src/app

COPY package.json package-lock.json ./
COPY app/backend/package.json app/backend/
COPY app/frontend/package.json app/frontend/
COPY packages/common-types/package.json packages/common-types/
RUN npm ci --no-audit --no-fund

COPY tsconfig.base.json ./
COPY packages packages
COPY app/frontend app/frontend
RUN npm run build -w frontend

FROM nginx:alpine

RUN rm /etc/nginx/conf.d/default.conf

COPY --from=builder /usr/src/app/app/frontend/dist /usr/share/nginx/html
COPY app/frontend/nginx.conf /etc/nginx/nginx.conf
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
