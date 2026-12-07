package database

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// DB membungkus connection pool PostgreSQL.
type DB struct {
	pool *pgxpool.Pool
}

// New membuat connection pool dan memverifikasi koneksi lewat Ping.
func New(ctx context.Context, databaseURL string, maxConns, minConns int32, schema ...string) (*DB, error) {
	cfg, err := pgxpool.ParseConfig(databaseURL)

	if err != nil {
		return nil, err
	}

	if len(schema) > 0 && schema[0] != "" {
		cfg.ConnConfig.RuntimeParams["search_path"] = schema[0] + ",public"
	}

	if maxConns <= 0 {
		maxConns = 25
	}

	if minConns < 0 {
		minConns = 0
	}

	if minConns > maxConns {
		minConns = maxConns
	}

	cfg.MaxConns = maxConns
	cfg.MinConns = minConns
	cfg.MaxConnLifetime = time.Hour
	cfg.MaxConnIdleTime = 30 * time.Minute

	pool, err := pgxpool.NewWithConfig(ctx, cfg)

	if err != nil {
		return nil, err
	}

	pingCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	if err := pool.Ping(pingCtx); err != nil {
		pool.Close()

		return nil, err
	}

	return &DB{pool: pool}, nil
}

// Pool memberi akses ke pgxpool untuk query.
func (d *DB) Pool() *pgxpool.Pool {
	return d.pool
}

// Ping mengecek kesehatan koneksi database.
func (d *DB) Ping(ctx context.Context) error {
	return d.pool.Ping(ctx)
}

// Close menutup seluruh koneksi di pool.
func (d *DB) Close() {
	d.pool.Close()
}
