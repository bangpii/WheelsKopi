#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

if [[ -f .env ]]; then
	set -a
	# shellcheck disable=SC1091
	source .env
	set +a
fi

MIGRATIONS_PATH="${MIGRATIONS_PATH:-migrations}"

resolve_migrate() {
	if [[ -n "${MIGRATE_BIN:-}" && -x "${MIGRATE_BIN}" ]]; then
		printf '%s' "${MIGRATE_BIN}"
		return 0
	fi

	if command -v migrate >/dev/null 2>&1; then
		command -v migrate
		return 0
	fi

	if [[ -x "${HOME}/go/bin/migrate" ]]; then
		printf '%s' "${HOME}/go/bin/migrate"
		return 0
	fi

	return 1
}

MIGRATE_BIN="$(resolve_migrate || true)"

if [[ -z "${MIGRATE_BIN}" ]]; then
	echo "migrate CLI tidak ditemukan." >&2
	echo "Install: go install -tags 'postgres' github.com/golang-migrate/migrate/v4/cmd/migrate@latest" >&2
	exit 1
fi

command="${1:-up}"
shift || true

case "${command}" in
	create)
		name="${1:-}"

		if [[ -z "${name}" ]]; then
			echo "Pakai: ./scripts/migrate.sh create <nama_migrasi>" >&2
			exit 1
		fi

		mkdir -p "${MIGRATIONS_PATH}"
		"${MIGRATE_BIN}" create -ext sql -dir "${MIGRATIONS_PATH}" -seq "${name}"
		;;
	*)
		: "${DATABASE_URL:?DATABASE_URL belum diisi di .env}"

		case "${command}" in
			up)
				output="$("${MIGRATE_BIN}" -path "${MIGRATIONS_PATH}" -database "${DATABASE_URL}" up 2>&1)" && code=0 || code=$?

				if [[ ${code} -ne 0 ]]; then
					if [[ "${output}" == *"no change"* || "${output}" == *"file does not exist"* ]]; then
						echo "Belum ada migrasi (folder ${MIGRATIONS_PATH} masih kosong)."
						exit 0
					fi

					echo "${output}" >&2
					exit "${code}"
				fi

				echo "${output}"
				;;
			down)
				"${MIGRATE_BIN}" -path "${MIGRATIONS_PATH}" -database "${DATABASE_URL}" down "${1:-1}"
				;;
			version|status)
				output="$("${MIGRATE_BIN}" -path "${MIGRATIONS_PATH}" -database "${DATABASE_URL}" version 2>&1)" && code=0 || code=$?

				if [[ ${code} -ne 0 ]]; then
					if [[ "${output}" == *"no migration"* ]]; then
						echo "Belum ada migrasi (folder ${MIGRATIONS_PATH} masih kosong)."
						exit 0
					fi

					echo "${output}" >&2
					exit "${code}"
				fi

				echo "${output}"
				;;
			force)
				version="${1:-}"

				if [[ -z "${version}" ]]; then
					echo "Pakai: ./scripts/migrate.sh force <version>" >&2
					exit 1
				fi

				"${MIGRATE_BIN}" -path "${MIGRATIONS_PATH}" -database "${DATABASE_URL}" force "${version}"
				;;
			goto)
				version="${1:-}"

				if [[ -z "${version}" ]]; then
					echo "Pakai: ./scripts/migrate.sh goto <version>" >&2
					exit 1
				fi

				"${MIGRATE_BIN}" -path "${MIGRATIONS_PATH}" -database "${DATABASE_URL}" goto "${version}"
				;;
			*)
				echo "Perintah tidak dikenal: ${command}" >&2
				echo "Pakai: up | down [n] | version | create <nama> | force <version> | goto <version>" >&2
				exit 1
				;;
		esac
		;;
esac
