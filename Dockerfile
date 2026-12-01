# The demo backend (Node.js + Express). Serves the API and the page on port 3000.
FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY public ./public
COPY db ./db
EXPOSE 3000
CMD ["node", "src/server.js"]
