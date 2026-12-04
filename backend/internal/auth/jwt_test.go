package auth

import (
	"testing"
	"time"
)

const testSecret = "0123456789abcdef0123456789abcdef"

func TestGenerateAndParse(t *testing.T) {
	manager := NewManager(testSecret, "wheelskopi-test", time.Minute, time.Hour)

	access, refresh, err := manager.GeneratePair(Identity{
		UserID: "user-1",
		Email:  "owner@wheelskopi.test",
		Role:   "Owner",
		Tenant: "wheelskopi",
	})

	if err != nil {
		t.Fatalf("GeneratePair: %v", err)
	}

	claims, err := manager.Parse(access)

	if err != nil {
		t.Fatalf("Parse access: %v", err)
	}

	if claims.UserID != "user-1" || claims.Role != "Owner" || claims.TokenType != AccessToken {
		t.Fatalf("claims tidak sesuai: %+v", claims)
	}

	if _, err := manager.Parse(refresh); err != nil {
		t.Fatalf("Parse refresh: %v", err)
	}
}

func TestRejectTamperedAndWrongIssuer(t *testing.T) {
	manager := NewManager(testSecret, "wheelskopi-test", time.Minute, time.Hour)

	access, _, err := manager.GeneratePair(Identity{UserID: "user-1"})

	if err != nil {
		t.Fatalf("GeneratePair: %v", err)
	}

	if _, err := manager.Parse(access + "x"); err == nil {
		t.Fatal("token yang diubah seharusnya ditolak")
	}

	otherIssuer := NewManager(testSecret, "issuer-lain", time.Minute, time.Hour)

	if _, err := otherIssuer.Parse(access); err == nil {
		t.Fatal("issuer berbeda seharusnya ditolak")
	}
}
