FROM node:22-alpine AS build

WORKDIR /app
COPY package.json package-lock.json ./
COPY apps ./apps
COPY packages ./packages
COPY tests ./tests
COPY tsconfig.base.json ./

RUN npm ci
RUN npm run build

FROM nginx:1.27-alpine

COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY deploy/security-headers.conf /etc/nginx/security-headers.conf
COPY deploy/embed-headers.conf /etc/nginx/embed-headers.conf
COPY deploy/business-center-headers.conf /etc/nginx/business-center-headers.conf
COPY --from=build /app/apps/studio/dist /usr/share/nginx/html

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1/healthz || exit 1
