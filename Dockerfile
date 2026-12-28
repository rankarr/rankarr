# One image, two commands (compose): the web app (below) and the worker (node worker/index.ts).
# Built once, on whatever machine builds it: what comes out is only JavaScript, the same for a PC and an ARM machine.
FROM --platform=$BUILDPLATFORM node:26.15.1-alpine AS build
WORKDIR /app
ENV NUXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
# No package's install script runs, except esbuild's own, which only puts its program in place. And from here on nothing has
# a network: a bad package that got through can't send or fetch anything while it is tested and built (updates come by themselves).
RUN npm ci --ignore-scripts --no-audit --no-fund
RUN --network=none npm rebuild esbuild
COPY . .
RUN --network=none npx nuxt prepare && npm run check && npx nuxt build && mkdir /data

# Only the built app and the worker: no npm packages used for building.
FROM node:26.15.1-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=8080
COPY --from=build /app/.output ./.output
COPY lib ./lib
COPY worker ./worker
COPY package.json ./
COPY --from=build --chown=1000:1000 /data /data
VOLUME /data
USER 1000:1000
EXPOSE 8080
CMD ["node", ".output/server/index.mjs"]
