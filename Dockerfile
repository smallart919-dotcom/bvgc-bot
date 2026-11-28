FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
# data.json, saved log/progress books and backups live here — mount it as a volume so nothing is lost
ENV DATA_DIR=/data
VOLUME ["/data"]
CMD ["node", "index.js"]
