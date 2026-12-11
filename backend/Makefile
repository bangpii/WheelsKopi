SHELL := /usr/bin/env bash

.PHONY: help migrate-create migrate-up migrate-down migrate-version migrate-force migrate-goto provision-branches provision-branches-dry branch-owners

help:
	@echo "Migration targets:"
	@echo "  make migrate-create name=create_users"
	@echo "  make migrate-up"
	@echo "  make migrate-down [n=1]"
	@echo "  make migrate-version"
	@echo "  make migrate-force version=<n>"
	@echo "  make migrate-goto version=<n>"
	@echo ""
	@echo "Cabang (butuh BRANCH_DB_MODE=database + PROVISION_DATABASE_URL):"
	@echo "  make provision-branches-dry [store=WK-MDN-01]"
	@echo "  make provision-branches [store=WK-MDN-01]"
	@echo "  make branch-owners  # buat role+user owner untuk cabang aktif"

provision-branches:
	go run ./cmd/branchprovision $(if $(store),-store $(store),)

provision-branches-dry:
	go run ./cmd/branchprovision -dry $(if $(store),-store $(store),)

branch-owners:
	go run ./cmd/branchowner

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
