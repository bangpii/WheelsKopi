package secure

import (
	"encoding/base64"
	"testing"
)

func testKey() string {
	return base64.StdEncoding.EncodeToString([]byte("0123456789abcdef0123456789abcdef"))
}

func TestEncryptDecrypt(t *testing.T) {
	cipher, err := NewCipher(testKey())

	if err != nil {
		t.Fatalf("NewCipher: %v", err)
	}

	plaintext := "rahasia WheelsKopi"

	encrypted, err := cipher.Encrypt(plaintext)

	if err != nil {
		t.Fatalf("Encrypt: %v", err)
	}

	if encrypted == plaintext {
		t.Fatal("ciphertext tidak boleh sama dengan plaintext")
	}

	decrypted, err := cipher.Decrypt(encrypted)

	if err != nil {
		t.Fatalf("Decrypt: %v", err)
	}

	if decrypted != plaintext {
		t.Fatalf("hasil dekripsi %q, ingin %q", decrypted, plaintext)
	}
}

func TestRejectWrongKeyAndInvalidLength(t *testing.T) {
	cipher, err := NewCipher(testKey())

	if err != nil {
		t.Fatalf("NewCipher: %v", err)
	}

	encrypted, err := cipher.Encrypt("data")

	if err != nil {
		t.Fatalf("Encrypt: %v", err)
	}

	otherKey := base64.StdEncoding.EncodeToString([]byte("abcdef0123456789abcdef0123456789"))
	otherCipher, err := NewCipher(otherKey)

	if err != nil {
		t.Fatalf("NewCipher other: %v", err)
	}

	if _, err := otherCipher.Decrypt(encrypted); err == nil {
		t.Fatal("dekripsi dengan key berbeda seharusnya gagal")
	}

	shortKey := base64.StdEncoding.EncodeToString([]byte("pendek"))

	if _, err := NewCipher(shortKey); err == nil {
		t.Fatal("key bukan 32 byte seharusnya ditolak")
	}
}
