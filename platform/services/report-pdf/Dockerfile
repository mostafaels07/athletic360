# Runs anywhere that runs containers (Fly.io, Render, Railway, Google Cloud Run...).
FROM mcr.microsoft.com/playwright:v1.49.1-noble
WORKDIR /app
COPY package.json server.mjs ./
RUN npm install --omit=dev
ENV PORT=8080
EXPOSE 8080
USER pwuser
CMD ["node", "server.mjs"]
