package secure

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
)

// ErrInvalidCiphertext dikembalikan bila data tidak bisa didekripsi.
var ErrInvalidCiphertext = errors.New("ciphertext tidak valid")

// Cipher membungkus AES-256-GCM.
type Cipher struct {
	aead cipher.AEAD
}

// NewCipher membuat AES-256-GCM dari key base64 (harus 32 byte setelah decode).
func NewCipher(keyBase64 string) (*Cipher, error) {
	key, err := base64.StdEncoding.DecodeString(keyBase64)

	if err != nil {
		return nil, fmt.Errorf("AES_KEY bukan base64 valid: %w", err)
	}

	if len(key) != 32 {
		return nil, fmt.Errorf("AES_KEY harus 32 byte (AES-256), sekarang %d byte", len(key))
	}

	block, err := aes.NewCipher(key)

	if err != nil {
		return nil, err
	}

	aead, err := cipher.NewGCM(block)

	if err != nil {
		return nil, err
	}

	return &Cipher{aead: aead}, nil
}

// Encrypt mengenkripsi plaintext dan mengembalikan base64(nonce+ciphertext).
func (c *Cipher) Encrypt(plaintext string) (string, error) {
	nonce := make([]byte, c.aead.NonceSize())

	if _, err := io.ReadFull(rand.Reader, nonce); err != nil {
		return "", err
	}

	sealed := c.aead.Seal(nonce, nonce, []byte(plaintext), nil)

	return base64.StdEncoding.EncodeToString(sealed), nil
}

// Decrypt membuka data hasil Encrypt.
func (c *Cipher) Decrypt(encoded string) (string, error) {
	raw, err := base64.StdEncoding.DecodeString(encoded)

	if err != nil {
		return "", ErrInvalidCiphertext
	}

	nonceSize := c.aead.NonceSize()

	if len(raw) < nonceSize {
		return "", ErrInvalidCiphertext
	}

	nonce, ciphertext := raw[:nonceSize], raw[nonceSize:]

	plaintext, err := c.aead.Open(nil, nonce, ciphertext, nil)

	if err != nil {
		return "", ErrInvalidCiphertext
	}

	return string(plaintext), nil
}
