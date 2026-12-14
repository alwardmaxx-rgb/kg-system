FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production DATA_DIR=/data PORT=3000
COPY package.json server.js fin.js cust.js demo.js ./
COPY public ./public
RUN mkdir -p /data && chown -R node:node /data
USER node
VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:${PORT:-3000}/healthz || exit 1
# DEMO=1 يشغّل النسخة التجريبية ببيانات وهمية (للعرض على خادم مجاني)، وإلا يعمل النظام الحقيقي
CMD ["sh", "-c", "if [ \"$DEMO\" = \"1\" ]; then exec node --disable-warning=ExperimentalWarning demo.js; else exec node --disable-warning=ExperimentalWarning server.js; fi"]
