FROM node:24-alpine
WORKDIR /app
COPY package.json server.mjs request-policy.mjs ./
COPY public ./public
RUN mkdir /app/data && chown -R node:node /app
USER node
ENV HOST=0.0.0.0 PORT=4173 DATA_DIR=/app/data
EXPOSE 4173
CMD ["node", "server.mjs"]
