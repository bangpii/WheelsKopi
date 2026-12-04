SHELL := /usr/bin/env bash

.PHONY: help migrate-create migrate-up migrate-down migrate-version migrate-force migrate-goto

help:
	@echo "Migration targets:"
	@echo "  make migrate-create name=create_users"
	@echo "  make migrate-up"
	@echo "  make migrate-down [n=1]"
	@echo "  make migrate-version"
	@echo "  make migrate-force version=<n>"
	@echo "  make migrate-goto version=<n>"

migrate-create:
	@if [ -z "$(name)" ]; then echo "Pakai: make migrate-create name=<nama>"; exit 1; fi
	./scripts/migrate.sh create "$(name)"

migrate-up:
	./scripts/migrate.sh up

migrate-down:
	./scripts/migrate.sh down $(if $(n),$(n),1)

migrate-version:
	./scripts/migrate.sh version

migrate-force:
	@if [ -z "$(version)" ]; then echo "Pakai: make migrate-force version=<n>"; exit 1; fi
	./scripts/migrate.sh force "$(version)"

migrate-goto:
	@if [ -z "$(version)" ]; then echo "Pakai: make migrate-goto version=<n>"; exit 1; fi
	./scripts/migrate.sh goto "$(version)"
