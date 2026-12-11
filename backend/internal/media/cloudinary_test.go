package media

import "testing"

func TestParseAssetURL(t *testing.T) {
	service := &Service{cloudName: "demo"}

	cases := []struct {
		name         string
		url          string
		wantPublicID string
		wantType     string
		wantOK       bool
	}{
		{
			name:         "image dengan versi",
			url:          "https://res.cloudinary.com/demo/image/upload/v1712345678/wheelskopi/logo.png",
			wantPublicID: "wheelskopi/logo",
			wantType:     "image",
			wantOK:       true,
		},
		{
			name:         "image dengan transformasi",
			url:          "https://res.cloudinary.com/demo/image/upload/c_fill,w_256,h_256,q_auto/v1712345678/folder/foto.jpg",
			wantPublicID: "folder/foto",
			wantType:     "image",
			wantOK:       true,
		},
		{
			name:         "raw menjaga ekstensi",
			url:          "https://res.cloudinary.com/demo/raw/upload/v1712345678/docs/surat.pdf",
			wantPublicID: "docs/surat.pdf",
			wantType:     "raw",
			wantOK:       true,
		},
		{
			name:   "cloud berbeda diabaikan",
			url:    "https://res.cloudinary.com/lain/image/upload/v1/a.png",
			wantOK: false,
		},
		{
			name:   "data url diabaikan",
			url:    "data:image/png;base64,AAAA",
			wantOK: false,
		},
		{
			name:   "nama file lokal diabaikan",
			url:    "surat.pdf",
			wantOK: false,
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			gotPublicID, gotType, gotOK := service.parseAssetURL(tc.url)
			if gotOK != tc.wantOK {
				t.Fatalf("ok = %v, want %v", gotOK, tc.wantOK)
			}
			if gotPublicID != tc.wantPublicID {
				t.Fatalf("publicID = %q, want %q", gotPublicID, tc.wantPublicID)
			}
			if gotType != tc.wantType {
				t.Fatalf("resourceType = %q, want %q", gotType, tc.wantType)
			}
		})
	}
}
