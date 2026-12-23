package branch

import (
	"context"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

// StockPool membuka koneksi langsung ke database <toko>_barang.
// ok=false bila cabang tidak dipecah; pemanggil memakai pool cabang biasa.
func (m *Manager) StockPool(ctx context.Context, storeID uuid.UUID) (*pgxpool.Pool, bool, error) {
	if !m.Ready() || m.cfg.Mode != "database" {
		return nil, false, nil
	}
	name := m.stockDatabaseOf(ctx, storeID)
	if name == "" {
		return nil, false, nil
	}

	m.mu.Lock()
	defer m.mu.Unlock()
	if pool, found := m.pools[name]; found {
		return pool, true, nil
	}
	pool, err := m.openDatabasePool(ctx, name)
	if err != nil {
		return nil, false, err
	}
	m.pools[name] = pool

	return pool, true, nil
}
