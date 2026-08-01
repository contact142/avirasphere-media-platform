FROM node:22-alpine AS build

WORKDIR /app
COPY package.json package-lock.json ./
COPY apps ./apps
COPY packages ./packages
COPY tests ./tests
COPY tsconfig.base.json ./

ARG VITE_STUDIO_BRAND_NAME=Avirasphere
ARG VITE_STUDIO_PRODUCT_NAME=360 Studio
ARG VITE_STUDIO_LOGO_URL=
ARG VITE_STUDIO_COMMAND_CENTER_URL=https://crm.avirasphere.com
ARG VITE_STUDIO_MARKETING_BANNER_URL=/marketing/avirasphere-360-studio-banner.png
ARG VITE_STUDIO_SALES_SHEET_URL=/marketing/Avirasphere-360-Studio-Sales-Sheet.pdf
ENV VITE_STUDIO_BRAND_NAME=$VITE_STUDIO_BRAND_NAME \
    VITE_STUDIO_PRODUCT_NAME=$VITE_STUDIO_PRODUCT_NAME \
    VITE_STUDIO_LOGO_URL=$VITE_STUDIO_LOGO_URL \
    VITE_STUDIO_COMMAND_CENTER_URL=$VITE_STUDIO_COMMAND_CENTER_URL \
    VITE_STUDIO_MARKETING_BANNER_URL=$VITE_STUDIO_MARKETING_BANNER_URL \
    VITE_STUDIO_SALES_SHEET_URL=$VITE_STUDIO_SALES_SHEET_URL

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
