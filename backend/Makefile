GO ?= go

.PHONY: build-api buid-mcp migrate-up

# build compiles the HTTP server.
build:
	@mkdir -p bin
	go build -o bin/server ./cmd/server

# migrate-up runs the migration CLI directly.
migrate:
	$(GO) run ./cmd/migrate -direction up