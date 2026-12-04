package cache

import (
	"context"
	"time"

	"github.com/redis/go-redis/v9"
)

// Client membungkus client Redis agar modul lain tidak bergantung langsung
// pada implementasi go-redis.
type Client struct {
	rdb *redis.Client
}

// New membuat client Redis dan memverifikasi koneksi lewat PING.
func New(ctx context.Context, url string) (*Client, error) {
	options, err := redis.ParseURL(url)

	if err != nil {
		return nil, err
	}

	rdb := redis.NewClient(options)

	pingCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()

	if err := rdb.Ping(pingCtx).Err(); err != nil {
		_ = rdb.Close()

		return nil, err
	}

	return &Client{rdb: rdb}, nil
}

// Raw memberi akses ke client go-redis untuk kebutuhan lanjutan (pub/sub,
// cache, dsb).
func (c *Client) Raw() *redis.Client {
	return c.rdb
}

// Ping mengecek kesehatan koneksi Redis.
func (c *Client) Ping(ctx context.Context) error {
	return c.rdb.Ping(ctx).Err()
}

// Close menutup koneksi Redis.
func (c *Client) Close() error {
	return c.rdb.Close()
}
