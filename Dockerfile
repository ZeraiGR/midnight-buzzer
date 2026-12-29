FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && mkdir /data && chown node /data
COPY public/ public/
COPY src/ src/
ENV HOST=0.0.0.0 PORT=3000 DB_PATH=/data/rooms.sqlite
USER node
CMD ["node", "src/server.js"]
