FROM node:22-alpine AS ui
WORKDIR /u
RUN npm i react@18.3.1 react-dom@18.3.1 htm@3.1.1 && mkdir v && cp node_modules/react/umd/react.production.min.js node_modules/react-dom/umd/react-dom.production.min.js node_modules/htm/dist/htm.umd.js v/
FROM golang:1.23-alpine AS go
WORKDIR /s
COPY backend/ .
RUN go mod tidy && CGO_ENABLED=0 go build -o /app .
FROM alpine:3.21
RUN apk add --no-cache git
COPY --from=go /app /app
COPY web /web
COPY --from=ui /u/v /web/v
CMD ["/app"]
