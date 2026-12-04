package realtime

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"sync"
	"time"

	"github.com/coder/websocket"
)

// Event adalah format pesan yang dikirim ke seluruh client WebSocket.
// Type dipakai client untuk menentukan aksi (mis. "sellout.created").
type Event struct {
	Type    string          `json:"type"`
	Payload json.RawMessage `json:"payload,omitempty"`
}

type client struct {
	conn *websocket.Conn
	send chan []byte
	done chan struct{}
	once sync.Once
}

func (c *client) stop() {
	c.once.Do(func() {
		close(c.done)
	})
}

// Hub mengelola kumpulan koneksi WebSocket dan menyiarkan event ke semuanya.
type Hub struct {
	logger   *slog.Logger
	allowAll bool
	origins  []string

	mu      sync.RWMutex
	clients map[*client]struct{}
}

// NewHub membuat hub baru. allowAllOrigins sebaiknya true hanya di mode
// development (FE di port berbeda dari backend).
func NewHub(logger *slog.Logger, allowAllOrigins bool, origins []string) *Hub {
	return &Hub{
		logger:   logger,
		allowAll: allowAllOrigins,
		origins:  origins,
		clients:  make(map[*client]struct{}),
	}
}

func (h *Hub) add(c *client) {
	h.mu.Lock()
	h.clients[c] = struct{}{}
	h.mu.Unlock()
}

func (h *Hub) remove(c *client) {
	h.mu.Lock()
	delete(h.clients, c)
	h.mu.Unlock()
}

// Count mengembalikan jumlah koneksi aktif.
func (h *Hub) Count() int {
	h.mu.RLock()
	defer h.mu.RUnlock()

	return len(h.clients)
}

// Broadcast mengirim event ke semua client aktif. Client yang lambat akan
// dilewati agar tidak memblok client lain.
func (h *Hub) Broadcast(event Event) {
	payload, err := json.Marshal(event)

	if err != nil {
		h.logger.Error("gagal marshal event websocket", "err", err)

		return
	}

	h.mu.RLock()
	defer h.mu.RUnlock()

	for c := range h.clients {
		select {
		case <-c.done:
		case c.send <- payload:
		default:
			// Buffer penuh: lewati client ini.
		}
	}
}

func (h *Hub) writePump(c *client) {
	for {
		select {
		case message := <-c.send:
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			err := c.conn.Write(ctx, websocket.MessageText, message)
			cancel()

			if err != nil {
				c.stop()

				return
			}
		case <-c.done:
			return
		}
	}
}

func (h *Hub) readPump(c *client) {
	for {
		// Read menangani frame kontrol (ping/pong/close) otomatis.
		if _, _, err := c.conn.Read(context.Background()); err != nil {
			return
		}
	}
}

// ServeWS adalah http.Handler untuk endpoint WebSocket.
func (h *Hub) ServeWS(w http.ResponseWriter, r *http.Request) {
	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{
		InsecureSkipVerify: h.allowAll,
		OriginPatterns:     h.origins,
	})

	if err != nil {
		h.logger.Warn("gagal menerima koneksi websocket", "err", err, "remote", r.RemoteAddr)

		return
	}

	c := &client{
		conn: conn,
		send: make(chan []byte, 32),
		done: make(chan struct{}),
	}

	h.add(c)

	go h.writePump(c)

	greeting, _ := json.Marshal(Event{Type: "connected"})
	select {
	case c.send <- greeting:
	default:
	}

	h.logger.Info("client websocket terhubung", "remote", r.RemoteAddr, "total", h.Count())

	h.readPump(c)

	c.stop()
	h.remove(c)
	_ = conn.Close(websocket.StatusNormalClosure, "sampai jumpa")

	h.logger.Info("client websocket terputus", "remote", r.RemoteAddr, "total", h.Count())
}
