CONFIG ?= config.yml

.PHONY: build migrate

# build compiles the HTTP server.
build:
	@mkdir -p bin
	go build -o bin/server ./cmd/server

# migrate runs the migration CLI directly.
migrate:
	go run ./cmd/migrate -c $(CONFIG) -direction up