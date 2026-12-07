# Detail Respons API Test

## 1. GET /

- Status: 200
- Waktu: 1ms
- Name: index

```json
{
  "endpoints": [
    "GET /health",
    "GET /ws",
    "GET /api/v1/ping",
    "POST /api/v1/media/upload",
    "GET /api/v1/auth/setup-status",
    "POST /api/v1/auth/register-admin",
    "POST /api/v1/auth/login",
    "POST /api/v1/auth/refresh",
    "POST /api/v1/auth/logout",
    "GET /api/v1/auth/me"
  ],
  "service": "wheelskopi-backend",
  "version": "0.1.0"
}

```

## 2. GET /health

- Status: 200
- Waktu: 1ms
- Name: health

```json
{
  "aes": true,
  "app_env": "test",
  "cloudinary": false,
  "jwt": true,
  "mail": true,
  "otp": true,
  "postgres": "ok",
  "redis": "ok",
  "status": "ok",
  "time": "2026-12-06T10:18:01+07:00",
  "websocket_clients": 0
}

```

## 3. GET /api/v1/ping

- Status: 200
- Waktu: 1ms
- Name: ping

```json
{
  "message": "pong"
}

```

## 4. GET /ws

SKIP: WebSocket upgrade tidak diuji lewat HTTP runner

## 5. GET /api/v1/auth/setup-status

- Status: 200
- Waktu: 6ms
- Name: setup-status

```json
{
  "adminExists": false,
  "needsSetup": true
}

```

## 6. POST /api/v1/auth/register-admin

- Status: 201
- Waktu: 38ms
- Name: register-admin

```json
{
  "user": {
    "id": "a653c426-ea42-495c-ab41-7dd4c2df675a",
    "name": "API Test Administrator",
    "email": "apitest+1796527081@example.com",
    "username": "apitest1796527081",
    "role": "Administrator",
    "status": "Aktif"
  },
  "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1aWQiOiJhNjUzYzQyNi1lYTQyLTQ5NWMtYWI0MS03ZGQ0YzJkZjY3NWEiLCJlbWFpbCI6ImFwaXRlc3QrMTc5NjUyNzA4MUBleGFtcGxlLmNvbSIsIm5hbWUiOiJBUEkgVGVzdCBBZG1pbmlzdHJhdG9yIiwicm9sZSI6IkFkbWluaXN0cmF0b3IiLCJ0eXAiOiJhY2Nlc3MiLCJqdGkiOiI5OWNhNTBhNGVkMDE4ZDFlNDA0NDFhMzhmNWJlNGZhZiIsImlzcyI6IndoZWVsc2tvcGkiLCJzdWIiOiJhNjUzYzQyNi1lYTQyLTQ5NWMtYWI0MS03ZGQ0YzJkZjY3NWEiLCJleHAiOjE3OTY1Mjc5ODEsIm5iZiI6MTc5NjUyNzA4MSwiaWF0IjoxNzk2NTI3MDgxfQ.DRGKXKqL60UQEuLH5ZhG114GZ0CiaUg7AnHR2kHsZ5s",
  "refreshToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1aWQiOiJhNjUzYzQyNi1lYTQyLTQ5NWMtYWI0MS03ZGQ0YzJkZjY3NWEiLCJlbWFpbCI6ImFwaXRlc3QrMTc5NjUyNzA4MUBleGFtcGxlLmNvbSIsIm5hbWUiOiJBUEkgVGVzdCBBZG1pbmlzdHJhdG9yIiwicm9sZSI6IkFkbWluaXN0cmF0b3IiLCJ0eXAiOiJyZWZyZXNoIiwianRpIjoiNWU5M2RkZDMwYTYxODMwNzJiZmVmZThiMjgwOTQ2NWUiLCJpc3MiOiJ3aGVlbHNrb3BpIiwic3ViIjoiYTY1M2M0MjYtZWE0Mi00OTVjLWFiNDEtN2RkNGMyZGY2NzVhIiwiZXhwIjoxNzk3MTMxODgxLCJuYmYiOjE3OTY1MjcwODEsImlhdCI6MTc5NjUyNzA4MX0.TsWpvUPkxLmsmb2t6319HW9IzNvvgig2C7DOFqxDZGI",
  "expiresIn": 900,
  "tokenType": "Bearer"
}

```

## 7. POST /api/v1/auth/login

- Status: 200
- Waktu: 29ms
- Name: login

```json
{
  "user": {
    "id": "a653c426-ea42-495c-ab41-7dd4c2df675a",
    "name": "API Test Administrator",
    "email": "apitest+1796527081@example.com",
    "username": "apitest1796527081",
    "role": "Administrator",
    "status": "Aktif"
  },
  "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1aWQiOiJhNjUzYzQyNi1lYTQyLTQ5NWMtYWI0MS03ZGQ0YzJkZjY3NWEiLCJlbWFpbCI6ImFwaXRlc3QrMTc5NjUyNzA4MUBleGFtcGxlLmNvbSIsIm5hbWUiOiJBUEkgVGVzdCBBZG1pbmlzdHJhdG9yIiwicm9sZSI6IkFkbWluaXN0cmF0b3IiLCJ0eXAiOiJhY2Nlc3MiLCJqdGkiOiJhZWU0YTdmNmU5MjQ1MjU5MTg5Y2IwNDRiNTlmOGZmOCIsImlzcyI6IndoZWVsc2tvcGkiLCJzdWIiOiJhNjUzYzQyNi1lYTQyLTQ5NWMtYWI0MS03ZGQ0YzJkZjY3NWEiLCJleHAiOjE3OTY1Mjc5ODEsIm5iZiI6MTc5NjUyNzA4MSwiaWF0IjoxNzk2NTI3MDgxfQ.DmyEUJI5WP5NaHns8skl7IuCn10vsaFjLpa5GsEeiGA",
  "refreshToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1aWQiOiJhNjUzYzQyNi1lYTQyLTQ5NWMtYWI0MS03ZGQ0YzJkZjY3NWEiLCJlbWFpbCI6ImFwaXRlc3QrMTc5NjUyNzA4MUBleGFtcGxlLmNvbSIsIm5hbWUiOiJBUEkgVGVzdCBBZG1pbmlzdHJhdG9yIiwicm9sZSI6IkFkbWluaXN0cmF0b3IiLCJ0eXAiOiJyZWZyZXNoIiwianRpIjoiZmI2MGZkYzBlOWNiZGU3MTE5ZWJiOGU3OTg1NWU2ODQiLCJpc3MiOiJ3aGVlbHNrb3BpIiwic3ViIjoiYTY1M2M0MjYtZWE0Mi00OTVjLWFiNDEtN2RkNGMyZGY2NzVhIiwiZXhwIjoxNzk3MTMxODgxLCJuYmYiOjE3OTY1MjcwODEsImlhdCI6MTc5NjUyNzA4MX0.1h1B-1slmJPW-emoaD2HA2IdGtOiarfS9CcRIVQ_MNo",
  "expiresIn": 900,
  "tokenType": "Bearer"
}

```

## 8. GET /api/v1/auth/me

- Status: 200
- Waktu: 2ms
- Name: me

```json
{
  "user": {
    "id": "a653c426-ea42-495c-ab41-7dd4c2df675a",
    "name": "API Test Administrator",
    "email": "apitest+1796527081@example.com",
    "username": "apitest1796527081",
    "role": "Administrator",
    "status": "Aktif"
  }
}

```

## 9. POST /api/v1/auth/refresh

- Status: 200
- Waktu: 4ms
- Name: refresh

```json
{
  "user": {
    "id": "a653c426-ea42-495c-ab41-7dd4c2df675a",
    "name": "API Test Administrator",
    "email": "apitest+1796527081@example.com",
    "username": "apitest1796527081",
    "role": "Administrator",
    "status": "Aktif"
  },
  "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1aWQiOiJhNjUzYzQyNi1lYTQyLTQ5NWMtYWI0MS03ZGQ0YzJkZjY3NWEiLCJlbWFpbCI6ImFwaXRlc3QrMTc5NjUyNzA4MUBleGFtcGxlLmNvbSIsIm5hbWUiOiJBUEkgVGVzdCBBZG1pbmlzdHJhdG9yIiwicm9sZSI6IkFkbWluaXN0cmF0b3IiLCJ0eXAiOiJhY2Nlc3MiLCJqdGkiOiI3ZmY4YWRjZmQyMjRjYTg4NmZlZGJhYmYzOWEzNGUzMCIsImlzcyI6IndoZWVsc2tvcGkiLCJzdWIiOiJhNjUzYzQyNi1lYTQyLTQ5NWMtYWI0MS03ZGQ0YzJkZjY3NWEiLCJleHAiOjE3OTY1Mjc5ODEsIm5iZiI6MTc5NjUyNzA4MSwiaWF0IjoxNzk2NTI3MDgxfQ.LzFNObd5uAamPYybw-mCllEnd-zOzIXWyUPhuPoZa4U",
  "refreshToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1aWQiOiJhNjUzYzQyNi1lYTQyLTQ5NWMtYWI0MS03ZGQ0YzJkZjY3NWEiLCJlbWFpbCI6ImFwaXRlc3QrMTc5NjUyNzA4MUBleGFtcGxlLmNvbSIsIm5hbWUiOiJBUEkgVGVzdCBBZG1pbmlzdHJhdG9yIiwicm9sZSI6IkFkbWluaXN0cmF0b3IiLCJ0eXAiOiJyZWZyZXNoIiwianRpIjoiMDUwZDc5NWIzMmVkZTY4ZTFiYWNjYjgzOGZlYjdkMjciLCJpc3MiOiJ3aGVlbHNrb3BpIiwic3ViIjoiYTY1M2M0MjYtZWE0Mi00OTVjLWFiNDEtN2RkNGMyZGY2NzVhIiwiZXhwIjoxNzk3MTMxODgxLCJuYmYiOjE3OTY1MjcwODEsImlhdCI6MTc5NjUyNzA4MX0.3KkYgCOHYJx7Lky4OnAkyPa54k-rb5ikVLCqBsBqK2A",
  "expiresIn": 900,
  "tokenType": "Bearer"
}

```

## 10. POST /api/v1/auth/logout

- Status: 200
- Waktu: 1ms
- Name: logout

```json
{
  "ok": true
}

```

## 11. GET /api/v1/users?limit=20

- Status: 200
- Waktu: 3ms
- Name: users-list-awal

```json
{
  "data": [
    {
      "id": "a653c426-ea42-495c-ab41-7dd4c2df675a",
      "tenant_id": null,
      "store_id": null,
      "role_id": "b24b632a-7fab-4a17-844b-a20ef1914f81",
      "name": "API Test Administrator",
      "email": "apitest+1796527081@example.com",
      "username": "apitest1796527081",
      "phone": "081200000001",
      "ktp_file": "",
      "status": "Aktif",
      "base_salary": 0.00,
      "salary_period": "Bulanan",
      "payday": "",
      "role": "Administrator",
      "store": "",
      "created_at": "2026-12-06T03:18:01.116+00:00",
      "updated_at": "2026-12-06T03:18:01.116+00:00"
    }
  ],
  "limit": 20,
  "offset": 0,
  "total": 1
}

```

## 12. GET /api/v1/roles

- Status: 200
- Waktu: 2ms
- Name: roles-list-awal

```json
{
  "data": [
    {
      "id": "b24b632a-7fab-4a17-844b-a20ef1914f81",
      "name": "Administrator",
      "is_system": true,
      "created_at": "2026-12-06T03:18:01.116+00:00",
      "updated_at": "2026-12-06T03:18:01.116+00:00"
    }
  ]
}

```

## 13. GET /api/v1/permissions

- Status: 200
- Waktu: 2ms
- Name: permissions-list

```json
{
  "data": []
}

```

## 14. POST /api/v1/tenants

- Status: 201
- Waktu: 4ms
- Name: tenant-create

```json
{
  "data": {
    "id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
    "slug": "apitest-1796527081",
    "name": "API Test Tenant",
    "status": "live",
    "created_at": "2026-12-06T03:18:01.170762+00:00",
    "updated_at": "2026-12-06T03:18:01.170762+00:00"
  }
}

```

## 15. GET /api/v1/tenants?limit=20

- Status: 200
- Waktu: 2ms
- Name: tenants-list

```json
{
  "data": [
    {
      "id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
      "slug": "apitest-1796527081",
      "name": "API Test Tenant",
      "status": "live",
      "created_at": "2026-12-06T03:18:01.170762+00:00",
      "updated_at": "2026-12-06T03:18:01.170762+00:00"
    }
  ],
  "limit": 20,
  "offset": 0,
  "total": 1
}

```

## 16. GET /api/v1/tenants/fb79b806-6b02-48c7-b35f-07cdc4edce25

- Status: 200
- Waktu: 1ms
- Name: tenants-get

```json
{
  "data": {
    "id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
    "slug": "apitest-1796527081",
    "name": "API Test Tenant",
    "status": "live",
    "created_at": "2026-12-06T03:18:01.170762+00:00",
    "updated_at": "2026-12-06T03:18:01.170762+00:00"
  }
}

```

## 17. PUT /api/v1/tenants/fb79b806-6b02-48c7-b35f-07cdc4edce25

- Status: 200
- Waktu: 4ms
- Name: tenants-update

```json
{
  "data": {
    "id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
    "slug": "apitest-1796527081",
    "name": "API Test Tenant Updated",
    "status": "live",
    "created_at": "2026-12-06T03:18:01.170762+00:00",
    "updated_at": "2026-12-06T03:18:01.178217+00:00"
  }
}

```

## 18. POST /api/v1/stores

- Status: 201
- Waktu: 7ms
- Name: store-create

```json
{
  "store": {
    "id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee",
    "branch_status": "failed",
    "branch_error": "PROVISION_DATABASE_URL belum diisi untuk mode database",
    "tenant_id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
    "code": "APT1796527081",
    "store_name": "API Test Store",
    "warehouse": "",
    "province": "Jawa Barat",
    "city": "Bandung",
    "kecamatan": "",
    "kelurahan": "",
    "address": "Jl. Test 1",
    "location_type": "",
    "primary_phone": "",
    "secondary_phone": "",
    "letter_file": "",
    "logo_file": "",
    "theme_color": "",
    "website_status": "live",
    "status": "ACTIVE",
    "created_at": "2026-12-06T10:18:01+07:00",
    "updated_at": "2026-12-06T10:18:01+07:00"
  }
}

```

## 19. GET /api/v1/stores?limit=20

- Status: 200
- Waktu: 1ms
- Name: stores-list

```json
{
  "limit": 20,
  "offset": 0,
  "stores": [
    {
      "id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee",
      "tenant_id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
      "code": "APT1796527081",
      "store_name": "API Test Store",
      "warehouse": "",
      "province": "Jawa Barat",
      "city": "Bandung",
      "kecamatan": "",
      "kelurahan": "",
      "address": "Jl. Test 1",
      "location_type": "",
      "primary_phone": "",
      "secondary_phone": "",
      "letter_file": "",
      "logo_file": "",
      "theme_color": "",
      "website_status": "live",
      "status": "ACTIVE",
      "created_at": "2026-12-06T10:18:01+07:00",
      "updated_at": "2026-12-06T10:18:01+07:00"
    }
  ],
  "total": 1
}

```

## 20. GET /api/v1/stores/29b2d856-0e79-46e0-9c8e-a020f1be03ee

- Status: 200
- Waktu: 1ms
- Name: store-get

```json
{
  "store": {
    "id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee",
    "tenant_id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
    "code": "APT1796527081",
    "store_name": "API Test Store",
    "warehouse": "",
    "province": "Jawa Barat",
    "city": "Bandung",
    "kecamatan": "",
    "kelurahan": "",
    "address": "Jl. Test 1",
    "location_type": "",
    "primary_phone": "",
    "secondary_phone": "",
    "letter_file": "",
    "logo_file": "",
    "theme_color": "",
    "website_status": "live",
    "status": "ACTIVE",
    "created_at": "2026-12-06T10:18:01+07:00",
    "updated_at": "2026-12-06T10:18:01+07:00"
  }
}

```

## 21. PUT /api/v1/stores/29b2d856-0e79-46e0-9c8e-a020f1be03ee

- Status: 200
- Waktu: 3ms
- Name: store-update

```json
{
  "store": {
    "id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee",
    "tenant_id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
    "code": "APT1796527081",
    "store_name": "API Test Store Updated",
    "warehouse": "",
    "province": "Jawa Barat",
    "city": "Bandung",
    "kecamatan": "",
    "kelurahan": "",
    "address": "Jl. Test 1",
    "location_type": "",
    "primary_phone": "",
    "secondary_phone": "",
    "letter_file": "",
    "logo_file": "",
    "theme_color": "",
    "website_status": "live",
    "status": "ACTIVE",
    "created_at": "2026-12-06T10:18:01+07:00",
    "updated_at": "2026-12-06T10:18:01+07:00"
  }
}

```

## 22. POST /api/v1/stores/29b2d856-0e79-46e0-9c8e-a020f1be03ee/provision

- Status: 500
- Waktu: 3ms
- Name: store-provision

```json
{
  "code": "internal_error",
  "error": "PROVISION_DATABASE_URL belum diisi untuk mode database"
}

```

## 23. POST /api/v1/roles

- Status: 201
- Waktu: 3ms
- Name: role-create

```json
{
  "data": {
    "id": "a12d942c-1142-4532-b8ff-022d2c6e33f4",
    "name": "API Test Role 1796527081",
    "is_system": true,
    "created_at": "2026-12-06T03:18:01.200082+00:00",
    "updated_at": "2026-12-06T03:18:01.200082+00:00"
  }
}

```

## 24. PUT /api/v1/roles/a12d942c-1142-4532-b8ff-022d2c6e33f4

- Status: 200
- Waktu: 2ms
- Name: role-update

```json
{
  "data": {
    "id": "a12d942c-1142-4532-b8ff-022d2c6e33f4",
    "name": "API Test Role 1796527081 Updated",
    "is_system": true,
    "created_at": "2026-12-06T03:18:01.200082+00:00",
    "updated_at": "2026-12-06T03:18:01.202859+00:00"
  }
}

```

## 25. PUT /api/v1/roles/a12d942c-1142-4532-b8ff-022d2c6e33f4/permissions

- Status: 200
- Waktu: 1ms
- Name: role-permissions-update

```json
{
  "count": 0,
  "ok": true
}

```

## 26. POST /api/v1/users

- Status: 201
- Waktu: 108ms
- Name: user-create

```json
{
  "data": {
    "id": "20e0bd06-f558-41b4-a699-f487572a2a1e",
    "tenant_id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
    "store_id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee",
    "role_id": "a12d942c-1142-4532-b8ff-022d2c6e33f4",
    "name": "API Test User",
    "email": "apitest-user+1796527081@example.com",
    "username": "apitestuser1796527081",
    "phone": "081200000002",
    "ktp_file": "",
    "status": "Aktif",
    "base_salary": 0.00,
    "salary_period": "Bulanan",
    "payday": "",
    "role": "API Test Role 1796527081 Updated",
    "store": "API Test Store Updated",
    "created_at": "2026-12-06T03:18:01.309121+00:00",
    "updated_at": "2026-12-06T03:18:01.309121+00:00"
  }
}

```

## 27. GET /api/v1/users/20e0bd06-f558-41b4-a699-f487572a2a1e

- Status: 200
- Waktu: 3ms
- Name: user-get

```json
{
  "data": {
    "id": "20e0bd06-f558-41b4-a699-f487572a2a1e",
    "tenant_id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
    "store_id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee",
    "role_id": "a12d942c-1142-4532-b8ff-022d2c6e33f4",
    "name": "API Test User",
    "email": "apitest-user+1796527081@example.com",
    "username": "apitestuser1796527081",
    "phone": "081200000002",
    "ktp_file": "",
    "status": "Aktif",
    "base_salary": 0.00,
    "salary_period": "Bulanan",
    "payday": "",
    "role": "API Test Role 1796527081 Updated",
    "store": "API Test Store Updated",
    "created_at": "2026-12-06T03:18:01.309121+00:00",
    "updated_at": "2026-12-06T03:18:01.309121+00:00"
  }
}

```

## 28. PUT /api/v1/users/20e0bd06-f558-41b4-a699-f487572a2a1e

- Status: 200
- Waktu: 5ms
- Name: user-update

```json
{
  "data": {
    "id": "20e0bd06-f558-41b4-a699-f487572a2a1e",
    "tenant_id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
    "store_id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee",
    "role_id": "a12d942c-1142-4532-b8ff-022d2c6e33f4",
    "name": "API Test User Updated",
    "email": "apitest-user+1796527081@example.com",
    "username": "apitestuser1796527081",
    "phone": "081200000002",
    "ktp_file": "",
    "status": "Aktif",
    "base_salary": 0.00,
    "salary_period": "Bulanan",
    "payday": "",
    "role": "API Test Role 1796527081 Updated",
    "store": "API Test Store Updated",
    "created_at": "2026-12-06T03:18:01.309121+00:00",
    "updated_at": "2026-12-06T03:18:01.317108+00:00"
  }
}

```

## 29. PATCH /api/v1/users/20e0bd06-f558-41b4-a699-f487572a2a1e/status

- Status: 200
- Waktu: 2ms
- Name: user-status

```json
{
  "ok": true,
  "status": "Aktif"
}

```

## 30. POST /api/v1/users/20e0bd06-f558-41b4-a699-f487572a2a1e/password/reveal

- Status: 200
- Waktu: 28ms
- Name: user-reveal-password

```json
{
  "email": "apitest-user+1796527081@example.com",
  "id": "20e0bd06-f558-41b4-a699-f487572a2a1e",
  "name": "API Test User Updated",
  "password": "Test123!"
}

```

## 31. GET /api/v1/suppliers?limit=20

- Status: 200
- Waktu: 2ms
- Name: suppliers-list

```json
{
  "data": [],
  "limit": 20,
  "offset": 0,
  "total": 0
}

```

## 32. POST /api/v1/suppliers

- Status: 201
- Waktu: 4ms
- Name: suppliers-create

```json
{
  "data": {
    "id": "77249d38-2594-44ab-afda-261dcc1ce09d",
    "tenant_id": null,
    "type": "Badan Usaha",
    "name": "API Test Supplier 1796527081",
    "contact_person": null,
    "email": null,
    "primary_phone": null,
    "phone": null,
    "document_file": null,
    "status": "Aktif",
    "created_at": "2026-12-06T03:18:01.353641+00:00",
    "updated_at": "2026-12-06T03:18:01.353641+00:00"
  }
}

```

## 33. GET /api/v1/suppliers/77249d38-2594-44ab-afda-261dcc1ce09d

- Status: 200
- Waktu: 1ms
- Name: suppliers-get

```json
{
  "data": {
    "id": "77249d38-2594-44ab-afda-261dcc1ce09d",
    "tenant_id": null,
    "type": "Badan Usaha",
    "name": "API Test Supplier 1796527081",
    "contact_person": null,
    "email": null,
    "primary_phone": null,
    "phone": null,
    "document_file": null,
    "status": "Aktif",
    "created_at": "2026-12-06T03:18:01.353641+00:00",
    "updated_at": "2026-12-06T03:18:01.353641+00:00"
  }
}

```

## 34. PUT /api/v1/suppliers/77249d38-2594-44ab-afda-261dcc1ce09d

- Status: 200
- Waktu: 3ms
- Name: suppliers-update

```json
{
  "data": {
    "id": "77249d38-2594-44ab-afda-261dcc1ce09d",
    "tenant_id": null,
    "type": "Badan Usaha",
    "name": "API Test Supplier 1796527081",
    "contact_person": "Tester",
    "email": null,
    "primary_phone": null,
    "phone": null,
    "document_file": null,
    "status": "Aktif",
    "created_at": "2026-12-06T03:18:01.353641+00:00",
    "updated_at": "2026-12-06T03:18:01.358823+00:00"
  }
}

```

## 35. GET /api/v1/payments?limit=20

- Status: 200
- Waktu: 2ms
- Name: payments-list

```json
{
  "data": [],
  "limit": 20,
  "offset": 0,
  "total": 0
}

```

## 36. POST /api/v1/payments

- Status: 201
- Waktu: 4ms
- Name: payments-create

```json
{
  "data": {
    "id": "c65a306a-0083-45a3-8578-614b8411d011",
    "tenant_id": null,
    "name": "API Test Payment 1796527081",
    "status": "Aktif",
    "created_at": "2026-12-06T03:18:01.364778+00:00",
    "updated_at": "2026-12-06T03:18:01.364778+00:00"
  }
}

```

## 37. GET /api/v1/payments/c65a306a-0083-45a3-8578-614b8411d011

- Status: 200
- Waktu: 1ms
- Name: payments-get

```json
{
  "data": {
    "id": "c65a306a-0083-45a3-8578-614b8411d011",
    "tenant_id": null,
    "name": "API Test Payment 1796527081",
    "status": "Aktif",
    "created_at": "2026-12-06T03:18:01.364778+00:00",
    "updated_at": "2026-12-06T03:18:01.364778+00:00"
  }
}

```

## 38. PUT /api/v1/payments/c65a306a-0083-45a3-8578-614b8411d011

- Status: 200
- Waktu: 3ms
- Name: payments-update

```json
{
  "data": {
    "id": "c65a306a-0083-45a3-8578-614b8411d011",
    "tenant_id": null,
    "name": "API Test Payment 1796527081",
    "status": "Aktif",
    "created_at": "2026-12-06T03:18:01.364778+00:00",
    "updated_at": "2026-12-06T03:18:01.369403+00:00"
  }
}

```

## 39. GET /api/v1/services?limit=20

- Status: 200
- Waktu: 2ms
- Name: services-list

```json
{
  "data": [],
  "limit": 20,
  "offset": 0,
  "total": 0
}

```

## 40. POST /api/v1/services

- Status: 201
- Waktu: 4ms
- Name: services-create

```json
{
  "data": {
    "id": "14a5922c-8702-4beb-9237-353c3e920414",
    "tenant_id": null,
    "name": "API Test Service 1796527081",
    "service_value": 50000.00,
    "status": "Aktif",
    "created_at": "2026-12-06T03:18:01.37502+00:00",
    "updated_at": "2026-12-06T03:18:01.37502+00:00"
  }
}

```

## 41. GET /api/v1/services/14a5922c-8702-4beb-9237-353c3e920414

- Status: 200
- Waktu: 1ms
- Name: services-get

```json
{
  "data": {
    "id": "14a5922c-8702-4beb-9237-353c3e920414",
    "tenant_id": null,
    "name": "API Test Service 1796527081",
    "service_value": 50000.00,
    "status": "Aktif",
    "created_at": "2026-12-06T03:18:01.37502+00:00",
    "updated_at": "2026-12-06T03:18:01.37502+00:00"
  }
}

```

## 42. PUT /api/v1/services/14a5922c-8702-4beb-9237-353c3e920414

- Status: 200
- Waktu: 4ms
- Name: services-update

```json
{
  "data": {
    "id": "14a5922c-8702-4beb-9237-353c3e920414",
    "tenant_id": null,
    "name": "API Test Service 1796527081",
    "service_value": 60000.00,
    "status": "Aktif",
    "created_at": "2026-12-06T03:18:01.37502+00:00",
    "updated_at": "2026-12-06T03:18:01.379972+00:00"
  }
}

```

## 43. GET /api/v1/communities?limit=20

- Status: 200
- Waktu: 3ms
- Name: communities-list

```json
{
  "data": [],
  "limit": 20,
  "offset": 0,
  "total": 0
}

```

## 44. POST /api/v1/communities

- Status: 201
- Waktu: 4ms
- Name: communities-create

```json
{
  "data": {
    "id": "a308cb5c-8420-40ee-ba47-3a24d45489c7",
    "tenant_id": null,
    "name": "API Test Community 1796527081",
    "leader": "Tester",
    "status": "Aktif",
    "created_at": "2026-12-06T03:18:01.387286+00:00",
    "updated_at": "2026-12-06T03:18:01.387286+00:00"
  }
}

```

## 45. GET /api/v1/communities/a308cb5c-8420-40ee-ba47-3a24d45489c7

- Status: 200
- Waktu: 1ms
- Name: communities-get

```json
{
  "data": {
    "id": "a308cb5c-8420-40ee-ba47-3a24d45489c7",
    "tenant_id": null,
    "name": "API Test Community 1796527081",
    "leader": "Tester",
    "status": "Aktif",
    "created_at": "2026-12-06T03:18:01.387286+00:00",
    "updated_at": "2026-12-06T03:18:01.387286+00:00"
  }
}

```

## 46. PUT /api/v1/communities/a308cb5c-8420-40ee-ba47-3a24d45489c7

- Status: 200
- Waktu: 3ms
- Name: communities-update

```json
{
  "data": {
    "id": "a308cb5c-8420-40ee-ba47-3a24d45489c7",
    "tenant_id": null,
    "name": "API Test Community 1796527081",
    "leader": "Tester Updated",
    "status": "Aktif",
    "created_at": "2026-12-06T03:18:01.387286+00:00",
    "updated_at": "2026-12-06T03:18:01.391802+00:00"
  }
}

```

## 47. GET /api/v1/customer-types?limit=20

- Status: 200
- Waktu: 2ms
- Name: customer-types-list

```json
{
  "data": [],
  "limit": 20,
  "offset": 0,
  "total": 0
}

```

## 48. POST /api/v1/customer-types

- Status: 201
- Waktu: 3ms
- Name: customer-types-create

```json
{
  "data": {
    "id": "3b00e148-9a6c-467c-b225-427c43dd2549",
    "tenant_id": null,
    "name": "API Test Customer Type 1796527081",
    "created_at": "2026-12-06T03:18:01.397017+00:00"
  }
}

```

## 49. GET /api/v1/customer-types/3b00e148-9a6c-467c-b225-427c43dd2549

- Status: 200
- Waktu: 2ms
- Name: customer-types-get

```json
{
  "data": {
    "id": "3b00e148-9a6c-467c-b225-427c43dd2549",
    "tenant_id": null,
    "name": "API Test Customer Type 1796527081",
    "created_at": "2026-12-06T03:18:01.397017+00:00"
  }
}

```

## 50. PUT /api/v1/customer-types/3b00e148-9a6c-467c-b225-427c43dd2549

- Status: 200
- Waktu: 3ms
- Name: customer-types-update

```json
{
  "data": {
    "id": "3b00e148-9a6c-467c-b225-427c43dd2549",
    "tenant_id": null,
    "name": "API Test Customer Type 1796527081 Updated",
    "created_at": "2026-12-06T03:18:01.397017+00:00"
  }
}

```

## 51. GET /api/v1/customers?limit=20

- Status: 200
- Waktu: 2ms
- Name: customers-list

```json
{
  "data": [],
  "limit": 20,
  "offset": 0,
  "total": 0
}

```

## 52. POST /api/v1/customers

- Status: 201
- Waktu: 4ms
- Name: customers-create

```json
{
  "data": {
    "id": "2fbdf32d-a43f-42a1-91b1-a1cb8f8d6aa4",
    "tenant_id": null,
    "customer_type_id": "3b00e148-9a6c-467c-b225-427c43dd2549",
    "community_id": "a308cb5c-8420-40ee-ba47-3a24d45489c7",
    "name": "API Test Customer 1796527081",
    "phone": "081233344444",
    "email": null,
    "address": null,
    "city": null,
    "status": "Aktif",
    "created_at": "2026-12-06T03:18:01.408263+00:00",
    "updated_at": "2026-12-06T03:18:01.408263+00:00"
  }
}

```

## 53. GET /api/v1/customers/2fbdf32d-a43f-42a1-91b1-a1cb8f8d6aa4

- Status: 200
- Waktu: 1ms
- Name: customers-get

```json
{
  "data": {
    "id": "2fbdf32d-a43f-42a1-91b1-a1cb8f8d6aa4",
    "tenant_id": null,
    "customer_type_id": "3b00e148-9a6c-467c-b225-427c43dd2549",
    "community_id": "a308cb5c-8420-40ee-ba47-3a24d45489c7",
    "name": "API Test Customer 1796527081",
    "phone": "081233344444",
    "email": null,
    "address": null,
    "city": null,
    "status": "Aktif",
    "created_at": "2026-12-06T03:18:01.408263+00:00",
    "updated_at": "2026-12-06T03:18:01.408263+00:00"
  }
}

```

## 54. PUT /api/v1/customers/2fbdf32d-a43f-42a1-91b1-a1cb8f8d6aa4

- Status: 200
- Waktu: 4ms
- Name: customers-update

```json
{
  "data": {
    "id": "2fbdf32d-a43f-42a1-91b1-a1cb8f8d6aa4",
    "tenant_id": null,
    "customer_type_id": "3b00e148-9a6c-467c-b225-427c43dd2549",
    "community_id": "a308cb5c-8420-40ee-ba47-3a24d45489c7",
    "name": "API Test Customer 1796527081",
    "phone": "081255566666",
    "email": null,
    "address": null,
    "city": null,
    "status": "Aktif",
    "created_at": "2026-12-06T03:18:01.408263+00:00",
    "updated_at": "2026-12-06T03:18:01.413468+00:00"
  }
}

```

## 55. GET /api/v1/discounts?limit=20

- Status: 200
- Waktu: 3ms
- Name: discounts-list

```json
{
  "data": [],
  "limit": 20,
  "offset": 0,
  "total": 0
}

```

## 56. POST /api/v1/discounts

- Status: 201
- Waktu: 4ms
- Name: discounts-create

```json
{
  "data": {
    "id": "f281c465-f4b5-40c1-b88b-33781c164a8f",
    "tenant_id": null,
    "store_id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee",
    "code": "APT1796527081",
    "discount_type": "Discount",
    "discount_percent": 10.00,
    "max_cut": 0.00,
    "usage_limit": 0,
    "used_count": 0,
    "from_date": null,
    "to_date": null,
    "status": "Aktif",
    "created_at": "2026-12-06T03:18:01.420027+00:00",
    "updated_at": "2026-12-06T03:18:01.420027+00:00"
  }
}

```

## 57. GET /api/v1/discounts/f281c465-f4b5-40c1-b88b-33781c164a8f

- Status: 200
- Waktu: 2ms
- Name: discounts-get

```json
{
  "data": {
    "id": "f281c465-f4b5-40c1-b88b-33781c164a8f",
    "tenant_id": null,
    "store_id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee",
    "code": "APT1796527081",
    "discount_type": "Discount",
    "discount_percent": 10.00,
    "max_cut": 0.00,
    "usage_limit": 0,
    "used_count": 0,
    "from_date": null,
    "to_date": null,
    "status": "Aktif",
    "created_at": "2026-12-06T03:18:01.420027+00:00",
    "updated_at": "2026-12-06T03:18:01.420027+00:00"
  }
}

```

## 58. PUT /api/v1/discounts/f281c465-f4b5-40c1-b88b-33781c164a8f

- Status: 200
- Waktu: 3ms
- Name: discounts-update

```json
{
  "data": {
    "id": "f281c465-f4b5-40c1-b88b-33781c164a8f",
    "tenant_id": null,
    "store_id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee",
    "code": "APT1796527081",
    "discount_type": "Discount",
    "discount_percent": 15.00,
    "max_cut": 0.00,
    "usage_limit": 0,
    "used_count": 0,
    "from_date": null,
    "to_date": null,
    "status": "Aktif",
    "created_at": "2026-12-06T03:18:01.420027+00:00",
    "updated_at": "2026-12-06T03:18:01.425581+00:00"
  }
}

```

## 59. GET /api/v1/spend-categories?limit=20

- Status: 200
- Waktu: 2ms
- Name: spend-categories-list

```json
{
  "data": [],
  "limit": 20,
  "offset": 0,
  "total": 0
}

```

## 60. POST /api/v1/spend-categories

- Status: 201
- Waktu: 4ms
- Name: spend-categories-create

```json
{
  "data": {
    "id": "9352cf4e-6e24-4661-b599-463d3fbedf73",
    "tenant_id": null,
    "name": "API Test Spend Category 1796527081",
    "created_at": "2026-12-06T03:18:01.430738+00:00"
  }
}

```

## 61. GET /api/v1/spend-categories/9352cf4e-6e24-4661-b599-463d3fbedf73

- Status: 200
- Waktu: 2ms
- Name: spend-categories-get

```json
{
  "data": {
    "id": "9352cf4e-6e24-4661-b599-463d3fbedf73",
    "tenant_id": null,
    "name": "API Test Spend Category 1796527081",
    "created_at": "2026-12-06T03:18:01.430738+00:00"
  }
}

```

## 62. PUT /api/v1/spend-categories/9352cf4e-6e24-4661-b599-463d3fbedf73

- Status: 200
- Waktu: 3ms
- Name: spend-categories-update

```json
{
  "data": {
    "id": "9352cf4e-6e24-4661-b599-463d3fbedf73",
    "tenant_id": null,
    "name": "API Test Spend Category 1796527081 Updated",
    "created_at": "2026-12-06T03:18:01.430738+00:00"
  }
}

```

## 63. GET /api/v1/product-categories?limit=20

- Status: 200
- Waktu: 2ms
- Name: product-categories-list

```json
{
  "data": [],
  "limit": 20,
  "offset": 0,
  "total": 0
}

```

## 64. POST /api/v1/product-categories

- Status: 201
- Waktu: 3ms
- Name: product-categories-create

```json
{
  "data": {
    "id": "fe75e5fe-a0e4-4126-97de-093d0bc5bc62",
    "tenant_id": null,
    "parent_id": null,
    "name": "API Test Category 1796527081",
    "slug": "api-test-category-1796527081",
    "kind": "Ban",
    "created_at": "2026-12-06T03:18:01.442313+00:00",
    "updated_at": "2026-12-06T03:18:01.442313+00:00",
    "sort_order": 1
  }
}

```

## 65. GET /api/v1/product-categories/fe75e5fe-a0e4-4126-97de-093d0bc5bc62

- Status: 200
- Waktu: 1ms
- Name: product-categories-get

```json
{
  "data": {
    "id": "fe75e5fe-a0e4-4126-97de-093d0bc5bc62",
    "tenant_id": null,
    "parent_id": null,
    "name": "API Test Category 1796527081",
    "slug": "api-test-category-1796527081",
    "kind": "Ban",
    "created_at": "2026-12-06T03:18:01.442313+00:00",
    "updated_at": "2026-12-06T03:18:01.442313+00:00",
    "sort_order": 1
  }
}

```

## 66. PUT /api/v1/product-categories/fe75e5fe-a0e4-4126-97de-093d0bc5bc62

- Status: 200
- Waktu: 4ms
- Name: product-categories-update

```json
{
  "data": {
    "id": "fe75e5fe-a0e4-4126-97de-093d0bc5bc62",
    "tenant_id": null,
    "parent_id": null,
    "name": "API Test Category 1796527081",
    "slug": "api-test-category-1796527081",
    "kind": "Ban",
    "created_at": "2026-12-06T03:18:01.442313+00:00",
    "updated_at": "2026-12-06T03:18:01.44693+00:00",
    "sort_order": 2
  }
}

```

## 67. GET /api/v1/product-brands?limit=20

- Status: 200
- Waktu: 3ms
- Name: product-brands-list

```json
{
  "data": [],
  "limit": 20,
  "offset": 0,
  "total": 0
}

```

## 68. POST /api/v1/product-brands

- Status: 201
- Waktu: 3ms
- Name: product-brands-create

```json
{
  "data": {
    "id": "6a0fd786-02fe-4405-beb9-52c465c4c794",
    "tenant_id": null,
    "kind": "Ban",
    "name": "API Test Brand 1796527081",
    "sort_order": 1,
    "created_at": "2026-12-06T03:18:01.453579+00:00",
    "updated_at": "2026-12-06T03:18:01.453579+00:00"
  }
}

```

## 69. GET /api/v1/product-brands/6a0fd786-02fe-4405-beb9-52c465c4c794

- Status: 200
- Waktu: 1ms
- Name: product-brands-get

```json
{
  "data": {
    "id": "6a0fd786-02fe-4405-beb9-52c465c4c794",
    "tenant_id": null,
    "kind": "Ban",
    "name": "API Test Brand 1796527081",
    "sort_order": 1,
    "created_at": "2026-12-06T03:18:01.453579+00:00",
    "updated_at": "2026-12-06T03:18:01.453579+00:00"
  }
}

```

## 70. PUT /api/v1/product-brands/6a0fd786-02fe-4405-beb9-52c465c4c794

- Status: 200
- Waktu: 3ms
- Name: product-brands-update

```json
{
  "data": {
    "id": "6a0fd786-02fe-4405-beb9-52c465c4c794",
    "tenant_id": null,
    "kind": "Ban",
    "name": "API Test Brand 1796527081",
    "sort_order": 2,
    "created_at": "2026-12-06T03:18:01.453579+00:00",
    "updated_at": "2026-12-06T03:18:01.45852+00:00"
  }
}

```

## 71. GET /api/v1/product-brand-types?limit=20

- Status: 200
- Waktu: 2ms
- Name: product-brand-types-list

```json
{
  "data": [],
  "limit": 20,
  "offset": 0,
  "total": 0
}

```

## 72. POST /api/v1/product-brand-types

- Status: 201
- Waktu: 4ms
- Name: product-brand-types-create

```json
{
  "data": {
    "id": "052e3f21-96ce-489a-ac31-0c9d4c96db40",
    "brand_id": "6a0fd786-02fe-4405-beb9-52c465c4c794",
    "name": "API Test Brand Type 1796527081",
    "sort_order": 1,
    "created_at": "2026-12-06T03:18:01.464231+00:00",
    "updated_at": "2026-12-06T03:18:01.464231+00:00"
  }
}

```

## 73. GET /api/v1/product-brand-types/052e3f21-96ce-489a-ac31-0c9d4c96db40

- Status: 200
- Waktu: 2ms
- Name: product-brand-types-get

```json
{
  "data": {
    "id": "052e3f21-96ce-489a-ac31-0c9d4c96db40",
    "brand_id": "6a0fd786-02fe-4405-beb9-52c465c4c794",
    "name": "API Test Brand Type 1796527081",
    "sort_order": 1,
    "created_at": "2026-12-06T03:18:01.464231+00:00",
    "updated_at": "2026-12-06T03:18:01.464231+00:00"
  }
}

```

## 74. PUT /api/v1/product-brand-types/052e3f21-96ce-489a-ac31-0c9d4c96db40

- Status: 200
- Waktu: 3ms
- Name: product-brand-types-update

```json
{
  "data": {
    "id": "052e3f21-96ce-489a-ac31-0c9d4c96db40",
    "brand_id": "6a0fd786-02fe-4405-beb9-52c465c4c794",
    "name": "API Test Brand Type 1796527081",
    "sort_order": 2,
    "created_at": "2026-12-06T03:18:01.464231+00:00",
    "updated_at": "2026-12-06T03:18:01.470106+00:00"
  }
}

```

## 75. GET /api/v1/product-rings?limit=20

- Status: 200
- Waktu: 2ms
- Name: product-rings-list

```json
{
  "data": [],
  "limit": 20,
  "offset": 0,
  "total": 0
}

```

## 76. POST /api/v1/product-rings

- Status: 201
- Waktu: 4ms
- Name: product-rings-create

```json
{
  "data": {
    "id": "777057a8-7ccf-4e51-94ff-705575949f77",
    "tenant_id": null,
    "size": "11",
    "sort_order": 1,
    "created_at": "2026-12-06T03:18:01.476103+00:00",
    "updated_at": "2026-12-06T03:18:01.476103+00:00"
  }
}

```

## 77. GET /api/v1/product-rings/777057a8-7ccf-4e51-94ff-705575949f77

- Status: 200
- Waktu: 1ms
- Name: product-rings-get

```json
{
  "data": {
    "id": "777057a8-7ccf-4e51-94ff-705575949f77",
    "tenant_id": null,
    "size": "11",
    "sort_order": 1,
    "created_at": "2026-12-06T03:18:01.476103+00:00",
    "updated_at": "2026-12-06T03:18:01.476103+00:00"
  }
}

```

## 78. PUT /api/v1/product-rings/777057a8-7ccf-4e51-94ff-705575949f77

- Status: 200
- Waktu: 4ms
- Name: product-rings-update

```json
{
  "data": {
    "id": "777057a8-7ccf-4e51-94ff-705575949f77",
    "tenant_id": null,
    "size": "11",
    "sort_order": 2,
    "created_at": "2026-12-06T03:18:01.476103+00:00",
    "updated_at": "2026-12-06T03:18:01.480567+00:00"
  }
}

```

## 79. POST /api/v1/products

- Status: 201
- Waktu: 10ms
- Name: product-create

```json
{
  "data": {
    "id": "094a4600-0d82-41e0-9606-a12cd460fa5a",
    "tenant_id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
    "category_id": "fe75e5fe-a0e4-4126-97de-093d0bc5bc62",
    "supplier_id": "77249d38-2594-44ab-afda-261dcc1ce09d",
    "sku": null,
    "kind": "Ban",
    "name": "Ban API Test 1796527081",
    "sub_category": null,
    "size": null,
    "ring": "15",
    "item_code": null,
    "brand": "API Test Brand 1796527081",
    "capital_price": 500000.00,
    "store_capital": 550000.00,
    "standard_price": 700000.00,
    "store_billing": 650000.00,
    "image": null,
    "notes": null,
    "keterangan": null,
    "status": "Aktif",
    "created_at": "2026-12-06T03:18:01.48563+00:00",
    "updated_at": "2026-12-06T03:18:01.48563+00:00",
    "goods_type": null,
    "gt_y_set": 0,
    "tire_details": {
      "product_id": "094a4600-0d82-41e0-9606-a12cd460fa5a",
      "tire_brand": "API Test Brand 1796527081",
      "tire_type": "Tubeless",
      "tread_size": "195",
      "height_size": "65",
      "store_billing": 650000.00
    },
    "wheel_details": null,
    "stocks": [
      {
        "id": "7d657b36-b479-4f88-86e7-e94304bd3000",
        "tenant_id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
        "store_id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee",
        "product_id": "094a4600-0d82-41e0-9606-a12cd460fa5a",
        "qty": 10,
        "min_stock": 0,
        "sold": 0,
        "created_at": "2026-12-06T03:18:01.48563+00:00",
        "updated_at": "2026-12-06T03:18:01.48563+00:00"
      }
    ]
  }
}

```

## 80. GET /api/v1/products?limit=20

- Status: 200
- Waktu: 2ms
- Name: products-list

```json
{
  "data": [
    {
      "id": "094a4600-0d82-41e0-9606-a12cd460fa5a",
      "tenant_id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
      "category_id": "fe75e5fe-a0e4-4126-97de-093d0bc5bc62",
      "supplier_id": "77249d38-2594-44ab-afda-261dcc1ce09d",
      "sku": null,
      "kind": "Ban",
      "name": "Ban API Test 1796527081",
      "sub_category": null,
      "size": null,
      "ring": "15",
      "item_code": null,
      "brand": "API Test Brand 1796527081",
      "capital_price": 500000.00,
      "store_capital": 550000.00,
      "standard_price": 700000.00,
      "store_billing": 650000.00,
      "image": null,
      "notes": null,
      "keterangan": null,
      "status": "Aktif",
      "created_at": "2026-12-06T03:18:01.48563+00:00",
      "updated_at": "2026-12-06T03:18:01.48563+00:00",
      "goods_type": null,
      "gt_y_set": 0,
      "tire_details": {
        "product_id": "094a4600-0d82-41e0-9606-a12cd460fa5a",
        "tire_brand": "API Test Brand 1796527081",
        "tire_type": "Tubeless",
        "tread_size": "195",
        "height_size": "65",
        "store_billing": 650000.00
      },
      "wheel_details": null,
      "stocks": [
        {
          "id": "7d657b36-b479-4f88-86e7-e94304bd3000",
          "tenant_id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
          "store_id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee",
          "product_id": "094a4600-0d82-41e0-9606-a12cd460fa5a",
          "qty": 10,
          "min_stock": 0,
          "sold": 0,
          "created_at": "2026-12-06T03:18:01.48563+00:00",
          "updated_at": "2026-12-06T03:18:01.48563+00:00"
        }
      ]
    }
  ],
  "limit": 20,
  "offset": 0,
  "total": 1
}

```

## 81. GET /api/v1/products/094a4600-0d82-41e0-9606-a12cd460fa5a

- Status: 200
- Waktu: 2ms
- Name: product-get

```json
{
  "data": {
    "id": "094a4600-0d82-41e0-9606-a12cd460fa5a",
    "tenant_id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
    "category_id": "fe75e5fe-a0e4-4126-97de-093d0bc5bc62",
    "supplier_id": "77249d38-2594-44ab-afda-261dcc1ce09d",
    "sku": null,
    "kind": "Ban",
    "name": "Ban API Test 1796527081",
    "sub_category": null,
    "size": null,
    "ring": "15",
    "item_code": null,
    "brand": "API Test Brand 1796527081",
    "capital_price": 500000.00,
    "store_capital": 550000.00,
    "standard_price": 700000.00,
    "store_billing": 650000.00,
    "image": null,
    "notes": null,
    "keterangan": null,
    "status": "Aktif",
    "created_at": "2026-12-06T03:18:01.48563+00:00",
    "updated_at": "2026-12-06T03:18:01.48563+00:00",
    "goods_type": null,
    "gt_y_set": 0,
    "tire_details": {
      "product_id": "094a4600-0d82-41e0-9606-a12cd460fa5a",
      "tire_brand": "API Test Brand 1796527081",
      "tire_type": "Tubeless",
      "tread_size": "195",
      "height_size": "65",
      "store_billing": 650000.00
    },
    "wheel_details": null,
    "stocks": [
      {
        "id": "7d657b36-b479-4f88-86e7-e94304bd3000",
        "tenant_id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
        "store_id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee",
        "product_id": "094a4600-0d82-41e0-9606-a12cd460fa5a",
        "qty": 10,
        "min_stock": 0,
        "sold": 0,
        "created_at": "2026-12-06T03:18:01.48563+00:00",
        "updated_at": "2026-12-06T03:18:01.48563+00:00"
      }
    ]
  }
}

```

## 82. PUT /api/v1/products/094a4600-0d82-41e0-9606-a12cd460fa5a

- Status: 200
- Waktu: 5ms
- Name: product-update

```json
{
  "data": {
    "id": "094a4600-0d82-41e0-9606-a12cd460fa5a",
    "tenant_id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
    "category_id": "fe75e5fe-a0e4-4126-97de-093d0bc5bc62",
    "supplier_id": "77249d38-2594-44ab-afda-261dcc1ce09d",
    "sku": null,
    "kind": "Ban",
    "name": "Ban API Test 1796527081 Updated",
    "sub_category": null,
    "size": null,
    "ring": "15",
    "item_code": null,
    "brand": "API Test Brand 1796527081",
    "capital_price": 500000.00,
    "store_capital": 550000.00,
    "standard_price": 700000.00,
    "store_billing": 650000.00,
    "image": null,
    "notes": null,
    "keterangan": null,
    "status": "Aktif",
    "created_at": "2026-12-06T03:18:01.48563+00:00",
    "updated_at": "2026-12-06T03:18:01.498742+00:00",
    "goods_type": null,
    "gt_y_set": 0,
    "tire_details": {
      "product_id": "094a4600-0d82-41e0-9606-a12cd460fa5a",
      "tire_brand": "API Test Brand 1796527081",
      "tire_type": "Tubeless",
      "tread_size": "195",
      "height_size": "65",
      "store_billing": 0.00
    },
    "wheel_details": null,
    "stocks": [
      {
        "id": "7d657b36-b479-4f88-86e7-e94304bd3000",
        "tenant_id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
        "store_id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee",
        "product_id": "094a4600-0d82-41e0-9606-a12cd460fa5a",
        "qty": 10,
        "min_stock": 0,
        "sold": 0,
        "created_at": "2026-12-06T03:18:01.48563+00:00",
        "updated_at": "2026-12-06T03:18:01.48563+00:00"
      }
    ]
  }
}

```

## 83. POST /api/v1/products

- Status: 201
- Waktu: 6ms
- Name: product-create-2

```json
{
  "data": {
    "id": "28c3d941-b918-407c-b58a-4776c67df24d",
    "tenant_id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
    "category_id": "fe75e5fe-a0e4-4126-97de-093d0bc5bc62",
    "supplier_id": "77249d38-2594-44ab-afda-261dcc1ce09d",
    "sku": null,
    "kind": "Others",
    "name": "Velg API Test 1796527081",
    "sub_category": null,
    "size": null,
    "ring": null,
    "item_code": null,
    "brand": "API Test Brand 1796527081",
    "capital_price": 300000.00,
    "store_capital": 350000.00,
    "standard_price": 450000.00,
    "store_billing": 400000.00,
    "image": null,
    "notes": null,
    "keterangan": null,
    "status": "Aktif",
    "created_at": "2026-12-06T03:18:01.503568+00:00",
    "updated_at": "2026-12-06T03:18:01.503568+00:00",
    "goods_type": null,
    "gt_y_set": 0,
    "tire_details": null,
    "wheel_details": {
      "product_id": "28c3d941-b918-407c-b58a-4776c67df24d",
      "brand": "API Test Brand 1796527081",
      "wheel_type": null,
      "wide": null,
      "hole": null,
      "et": null,
      "colour": null,
      "nobes": null,
      "item_code": null
    },
    "stocks": []
  }
}

```

## 84. GET /api/v1/inventory-stocks?limit=20

- Status: 200
- Waktu: 2ms
- Name: inventory-stocks-list

```json
{
  "data": [
    {
      "id": "7d657b36-b479-4f88-86e7-e94304bd3000",
      "tenant_id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
      "store_id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee",
      "product_id": "094a4600-0d82-41e0-9606-a12cd460fa5a",
      "qty": 10,
      "min_stock": 0,
      "sold": 0,
      "created_at": "2026-12-06T03:18:01.48563+00:00",
      "updated_at": "2026-12-06T03:18:01.48563+00:00"
    }
  ],
  "limit": 20,
  "offset": 0,
  "total": 1
}

```

## 85. POST /api/v1/inventory-stocks

- Status: 201
- Waktu: 3ms
- Name: inventory-stocks-create

```json
{
  "data": {
    "id": "7884c177-b1b6-4a78-9123-1f9a84c11d13",
    "tenant_id": null,
    "store_id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee",
    "product_id": "28c3d941-b918-407c-b58a-4776c67df24d",
    "qty": 3,
    "min_stock": 1,
    "sold": 0,
    "created_at": "2026-12-06T03:18:01.510625+00:00",
    "updated_at": "2026-12-06T03:18:01.510625+00:00"
  }
}

```

## 86. GET /api/v1/inventory-stocks/7884c177-b1b6-4a78-9123-1f9a84c11d13

- Status: 200
- Waktu: 1ms
- Name: inventory-stocks-get

```json
{
  "data": {
    "id": "7884c177-b1b6-4a78-9123-1f9a84c11d13",
    "tenant_id": null,
    "store_id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee",
    "product_id": "28c3d941-b918-407c-b58a-4776c67df24d",
    "qty": 3,
    "min_stock": 1,
    "sold": 0,
    "created_at": "2026-12-06T03:18:01.510625+00:00",
    "updated_at": "2026-12-06T03:18:01.510625+00:00"
  }
}

```

## 87. PUT /api/v1/inventory-stocks/7884c177-b1b6-4a78-9123-1f9a84c11d13

- Status: 200
- Waktu: 3ms
- Name: inventory-stocks-update

```json
{
  "data": {
    "id": "7884c177-b1b6-4a78-9123-1f9a84c11d13",
    "tenant_id": null,
    "store_id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee",
    "product_id": "28c3d941-b918-407c-b58a-4776c67df24d",
    "qty": 4,
    "min_stock": 1,
    "sold": 0,
    "created_at": "2026-12-06T03:18:01.510625+00:00",
    "updated_at": "2026-12-06T03:18:01.51498+00:00"
  }
}

```

## 88. GET /api/v1/stock-movements?limit=20

- Status: 200
- Waktu: 2ms
- Name: stock-movements-list

```json
{
  "data": [],
  "limit": 20,
  "offset": 0,
  "total": 0
}

```

## 89. POST /api/v1/stock-movements

- Status: 201
- Waktu: 4ms
- Name: stock-movements-create

```json
{
  "data": {
    "id": "b44977e3-f881-49e6-bc92-b1b68c90d82e",
    "tenant_id": null,
    "store_id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee",
    "product_id": "094a4600-0d82-41e0-9606-a12cd460fa5a",
    "type": "Penyesuaian",
    "qty": 1,
    "qty_before": 10,
    "qty_after": 11,
    "reference": "APITEST",
    "user_id": null,
    "notes": null,
    "created_at": "2026-12-06T03:18:01.520284+00:00"
  }
}

```

## 90. GET /api/v1/stock-movements/b44977e3-f881-49e6-bc92-b1b68c90d82e

- Status: 200
- Waktu: 1ms
- Name: stock-movements-get

```json
{
  "data": {
    "id": "b44977e3-f881-49e6-bc92-b1b68c90d82e",
    "tenant_id": null,
    "store_id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee",
    "product_id": "094a4600-0d82-41e0-9606-a12cd460fa5a",
    "type": "Penyesuaian",
    "qty": 1,
    "qty_before": 10,
    "qty_after": 11,
    "reference": "APITEST",
    "user_id": null,
    "notes": null,
    "created_at": "2026-12-06T03:18:01.520284+00:00"
  }
}

```

## 91. PUT /api/v1/stock-movements/b44977e3-f881-49e6-bc92-b1b68c90d82e

- Status: 200
- Waktu: 3ms
- Name: stock-movements-update

```json
{
  "data": {
    "id": "b44977e3-f881-49e6-bc92-b1b68c90d82e",
    "tenant_id": null,
    "store_id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee",
    "product_id": "094a4600-0d82-41e0-9606-a12cd460fa5a",
    "type": "Penyesuaian",
    "qty": 1,
    "qty_before": 10,
    "qty_after": 11,
    "reference": "APITEST",
    "user_id": null,
    "notes": "API test movement",
    "created_at": "2026-12-06T03:18:01.520284+00:00"
  }
}

```

## 92. GET /api/v1/document-sequences?limit=20

- Status: 200
- Waktu: 2ms
- Name: document-sequences-list

```json
{
  "data": [],
  "limit": 20,
  "offset": 0,
  "total": 0
}

```

## 93. POST /api/v1/document-sequences

- Status: 201
- Waktu: 3ms
- Name: document-sequences-create

```json
{
  "data": {
    "id": "22ad9a24-ec84-4b06-a5b1-d3375648a4a6",
    "tenant_id": null,
    "doc_type": "apitest",
    "period": "202602",
    "last_number": 1,
    "created_at": "2026-12-06T03:18:01.531369+00:00",
    "updated_at": "2026-12-06T03:18:01.531369+00:00"
  }
}

```

## 94. GET /api/v1/document-sequences/22ad9a24-ec84-4b06-a5b1-d3375648a4a6

- Status: 200
- Waktu: 1ms
- Name: document-sequences-get

```json
{
  "data": {
    "id": "22ad9a24-ec84-4b06-a5b1-d3375648a4a6",
    "tenant_id": null,
    "doc_type": "apitest",
    "period": "202602",
    "last_number": 1,
    "created_at": "2026-12-06T03:18:01.531369+00:00",
    "updated_at": "2026-12-06T03:18:01.531369+00:00"
  }
}

```

## 95. PUT /api/v1/document-sequences/22ad9a24-ec84-4b06-a5b1-d3375648a4a6

- Status: 200
- Waktu: 3ms
- Name: document-sequences-update

```json
{
  "data": {
    "id": "22ad9a24-ec84-4b06-a5b1-d3375648a4a6",
    "tenant_id": null,
    "doc_type": "apitest",
    "period": "202602",
    "last_number": 2,
    "created_at": "2026-12-06T03:18:01.531369+00:00",
    "updated_at": "2026-12-06T03:18:01.536082+00:00"
  }
}

```

## 96. POST /api/v1/library-cars

- Status: 201
- Waktu: 5ms
- Name: library-car-create

```json
{
  "id": "6f53cfcb-06d3-45bb-b395-eeb24ce899f9"
}

```

## 97. GET /api/v1/library-cars

- Status: 200
- Waktu: 2ms
- Name: library-cars-list

```json
{
  "data": [
    {
      "id": "6f53cfcb-06d3-45bb-b395-eeb24ce899f9",
      "tenant_id": null,
      "brand": "Toyota",
      "model": "Avanza 1796527081",
      "pcd": null,
      "cb": null,
      "et": null,
      "created_at": "2026-12-06T03:18:01.539442+00:00",
      "updated_at": "2026-12-06T03:18:01.539442+00:00",
      "sizes": [
        {
          "id": "cf84417c-d8b5-407d-a609-0e2bb012644b",
          "car_id": "6f53cfcb-06d3-45bb-b395-eeb24ce899f9",
          "kind": "tire",
          "size": "185/65 R15",
          "created_at": "2026-12-06T03:18:01.539442+00:00"
        },
        {
          "id": "8db035c9-fceb-4748-8f45-48efa1c4563d",
          "car_id": "6f53cfcb-06d3-45bb-b395-eeb24ce899f9",
          "kind": "wheel",
          "size": "15",
          "created_at": "2026-12-06T03:18:01.539442+00:00"
        }
      ]
    }
  ]
}

```

## 98. GET /api/v1/library-cars/6f53cfcb-06d3-45bb-b395-eeb24ce899f9

- Status: 200
- Waktu: 2ms
- Name: library-car-get

```json
{
  "data": {
    "id": "6f53cfcb-06d3-45bb-b395-eeb24ce899f9",
    "tenant_id": null,
    "brand": "Toyota",
    "model": "Avanza 1796527081",
    "pcd": null,
    "cb": null,
    "et": null,
    "created_at": "2026-12-06T03:18:01.539442+00:00",
    "updated_at": "2026-12-06T03:18:01.539442+00:00",
    "sizes": [
      {
        "id": "cf84417c-d8b5-407d-a609-0e2bb012644b",
        "car_id": "6f53cfcb-06d3-45bb-b395-eeb24ce899f9",
        "kind": "tire",
        "size": "185/65 R15",
        "created_at": "2026-12-06T03:18:01.539442+00:00"
      },
      {
        "id": "8db035c9-fceb-4748-8f45-48efa1c4563d",
        "car_id": "6f53cfcb-06d3-45bb-b395-eeb24ce899f9",
        "kind": "wheel",
        "size": "15",
        "created_at": "2026-12-06T03:18:01.539442+00:00"
      }
    ]
  }
}

```

## 99. PUT /api/v1/library-cars/6f53cfcb-06d3-45bb-b395-eeb24ce899f9

- Status: 200
- Waktu: 2ms
- Name: library-car-update

```json
{
  "ok": true
}

```

## 100. POST /api/v1/transactions/purchase-orders

- Status: 201
- Waktu: 8ms
- Name: po-create

```json
{
  "id": "e83d2de3-4e75-49d0-8424-98bed5a92903",
  "number": "PO-20261206-0001"
}

```

## 101. GET /api/v1/transactions/purchase-orders?limit=20

- Status: 200
- Waktu: 2ms
- Name: po-list

```json
{
  "data": [
    {
      "id": "e83d2de3-4e75-49d0-8424-98bed5a92903",
      "tenant_id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
      "section_id": "7bd87987-c49b-42c9-adc3-ff704ce02f48",
      "number": "PO-20261206-0001",
      "category": "Ban",
      "channel": "Distributor",
      "po_date": "2026-12-06",
      "deliver_to": null,
      "invoice_number": null,
      "status": "Draft",
      "receipt_status": "Menunggu",
      "raw_price_after_disc": 0.00,
      "shipping_fee_percent": 0.00,
      "additional_discount": 0.00,
      "cashback_percent": 0.00,
      "subtotal": 2500000.00,
      "grand_total": 2500000.00,
      "received": false,
      "notes": null,
      "created_at": "2026-12-06T03:18:01.550318+00:00",
      "updated_at": "2026-12-06T03:18:01.550318+00:00",
      "bon_number": null,
      "manual_up": 0.00,
      "payment_tipe": null,
      "stock_owner": null,
      "bulan": null,
      "lunas": null,
      "shipping_fee": 0.00,
      "total_price": 2500000.00,
      "arrival_date": null,
      "payment_date": null,
      "invoice_date": null
    }
  ]
}

```

## 102. GET /api/v1/transactions/purchase-orders/e83d2de3-4e75-49d0-8424-98bed5a92903

- Status: 200
- Waktu: 2ms
- Name: po-get

```json
{
  "data": {
    "id": "e83d2de3-4e75-49d0-8424-98bed5a92903",
    "tenant_id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
    "section_id": "7bd87987-c49b-42c9-adc3-ff704ce02f48",
    "number": "PO-20261206-0001",
    "category": "Ban",
    "channel": "Distributor",
    "po_date": "2026-12-06",
    "deliver_to": null,
    "invoice_number": null,
    "status": "Draft",
    "receipt_status": "Menunggu",
    "raw_price_after_disc": 0.00,
    "shipping_fee_percent": 0.00,
    "additional_discount": 0.00,
    "cashback_percent": 0.00,
    "subtotal": 2500000.00,
    "grand_total": 2500000.00,
    "received": false,
    "notes": null,
    "created_at": "2026-12-06T03:18:01.550318+00:00",
    "updated_at": "2026-12-06T03:18:01.550318+00:00",
    "bon_number": null,
    "manual_up": 0.00,
    "payment_tipe": null,
    "stock_owner": null,
    "bulan": null,
    "lunas": null,
    "shipping_fee": 0.00,
    "total_price": 2500000.00,
    "arrival_date": null,
    "payment_date": null,
    "invoice_date": null,
    "section": {
      "id": "7bd87987-c49b-42c9-adc3-ff704ce02f48",
      "store_id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee",
      "supplier_id": "77249d38-2594-44ab-afda-261dcc1ce09d",
      "payment_id": null,
      "created_by": "a653c426-ea42-495c-ab41-7dd4c2df675a",
      "created_at": "2026-12-06T03:18:01.550318+00:00"
    },
    "items": [
      {
        "id": "45817a6a-7091-49db-ab96-20c85aa10cce",
        "purchase_order_id": "e83d2de3-4e75-49d0-8424-98bed5a92903",
        "product_id": "094a4600-0d82-41e0-9606-a12cd460fa5a",
        "name": "Ban API Test",
        "qty": 5,
        "price": 500000.00,
        "discount": 0.00,
        "total_price": 2500000.00,
        "item_code": null,
        "brand": null,
        "product_type": null,
        "ring": null,
        "wide": null,
        "hole": null,
        "et": null,
        "item_label": null,
        "standard_price": 0.00,
        "discount_percent": 0.00,
        "disc_type_cash": 0.00,
        "dealer_price": 0.00,
        "dprice": 0.00,
        "raw_price": 0.00,
        "raw_case": 0.00,
        "ssw_disc": 0.00,
        "ssw_disc2": 0.00,
        "raw_price_after_disc": 0.00,
        "shipping_fee": 0.00,
        "ship_fee_per_set": 0.00,
        "sub_total_modal_tp": 0.00,
        "modal_per_set": 0.00,
        "payment_cash": 0.00,
        "up": 0.00,
        "modal_toko": 0.00,
        "notes": null
      }
    ]
  }
}

```

## 103. POST /api/v1/transactions/receipts

- Status: 201
- Waktu: 9ms
- Name: receipt-create

```json
{
  "id": "57dae13a-85b1-4628-a56d-1758979e6424",
  "number": "RC-20261206-0001"
}

```

## 104. GET /api/v1/transactions/receipts?limit=20

- Status: 200
- Waktu: 1ms
- Name: receipt-list

```json
{
  "data": [
    {
      "id": "57dae13a-85b1-4628-a56d-1758979e6424",
      "tenant_id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
      "section_id": "cbb891fa-025e-45f7-909e-dd68dd25f825",
      "number": "RC-20261206-0001",
      "po_number": "PO-20261206-0001",
      "receipt_date": "2026-12-06",
      "status": "Completed",
      "shipping_fee": 0.00,
      "notes": null,
      "sent_to_distribusi": false,
      "created_at": "2026-12-06T03:18:01.561311+00:00",
      "updated_at": "2026-12-06T03:18:01.561311+00:00",
      "manual_up": 0.00,
      "address": null
    }
  ]
}

```

## 105. GET /api/v1/transactions/receipts/57dae13a-85b1-4628-a56d-1758979e6424

- Status: 200
- Waktu: 2ms
- Name: receipt-get

```json
{
  "data": {
    "id": "57dae13a-85b1-4628-a56d-1758979e6424",
    "tenant_id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
    "section_id": "cbb891fa-025e-45f7-909e-dd68dd25f825",
    "number": "RC-20261206-0001",
    "po_number": "PO-20261206-0001",
    "receipt_date": "2026-12-06",
    "status": "Completed",
    "shipping_fee": 0.00,
    "notes": null,
    "sent_to_distribusi": false,
    "created_at": "2026-12-06T03:18:01.561311+00:00",
    "updated_at": "2026-12-06T03:18:01.561311+00:00",
    "manual_up": 0.00,
    "address": null,
    "section": {
      "id": "cbb891fa-025e-45f7-909e-dd68dd25f825",
      "store_id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee",
      "supplier_id": "77249d38-2594-44ab-afda-261dcc1ce09d",
      "purchase_order_id": "e83d2de3-4e75-49d0-8424-98bed5a92903",
      "received_by": "a653c426-ea42-495c-ab41-7dd4c2df675a",
      "created_at": "2026-12-06T03:18:01.561311+00:00"
    },
    "items": [
      {
        "id": "2c45c2a4-6fe0-4f94-932e-2e057a20ec0d",
        "receipt_id": "57dae13a-85b1-4628-a56d-1758979e6424",
        "product_id": "094a4600-0d82-41e0-9606-a12cd460fa5a",
        "name": "Ban API Test",
        "qty": 5,
        "price": 500000.00
      }
    ]
  }
}

```

## 106. POST /api/v1/transactions/sellouts

- Status: 201
- Waktu: 9ms
- Name: sellout-create

```json
{
  "id": "86555fc0-bfdb-423d-819c-0af2c4ee73c2",
  "number": "SL-20261206-0001"
}

```

## 107. GET /api/v1/transactions/sellouts?limit=20

- Status: 200
- Waktu: 2ms
- Name: sellout-list

```json
{
  "data": [
    {
      "id": "86555fc0-bfdb-423d-819c-0af2c4ee73c2",
      "tenant_id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
      "section_id": "650a4d4e-aae4-466d-a8cc-27ec11f745ff",
      "number": "SL-20261206-0001",
      "sellout_date": "2026-12-06",
      "sellout_time": null,
      "description": null,
      "car_text": null,
      "license_plate": null,
      "subtotal": 700000.00,
      "discount_amount": 0.00,
      "total": 750000.00,
      "status": "Siap Invoice",
      "mechanic_status": "Menunggu",
      "mechanic_started_at": null,
      "mechanic_finished_at": null,
      "notes": null,
      "created_at": "2026-12-06T03:18:01.573498+00:00",
      "updated_at": "2026-12-06T03:18:01.573498+00:00"
    }
  ]
}

```

## 108. GET /api/v1/transactions/sellouts/86555fc0-bfdb-423d-819c-0af2c4ee73c2

- Status: 200
- Waktu: 2ms
- Name: sellout-get

```json
{
  "data": {
    "id": "86555fc0-bfdb-423d-819c-0af2c4ee73c2",
    "tenant_id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
    "section_id": "650a4d4e-aae4-466d-a8cc-27ec11f745ff",
    "number": "SL-20261206-0001",
    "sellout_date": "2026-12-06",
    "sellout_time": null,
    "description": null,
    "car_text": null,
    "license_plate": null,
    "subtotal": 700000.00,
    "discount_amount": 0.00,
    "total": 750000.00,
    "status": "Siap Invoice",
    "mechanic_status": "Menunggu",
    "mechanic_started_at": null,
    "mechanic_finished_at": null,
    "notes": null,
    "created_at": "2026-12-06T03:18:01.573498+00:00",
    "updated_at": "2026-12-06T03:18:01.573498+00:00",
    "section": {
      "id": "650a4d4e-aae4-466d-a8cc-27ec11f745ff",
      "store_id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee",
      "customer_id": "2fbdf32d-a43f-42a1-91b1-a1cb8f8d6aa4",
      "payment_id": null,
      "discount_id": null,
      "mechanic_id": null,
      "vehicle_id": null,
      "community_id": "a308cb5c-8420-40ee-ba47-3a24d45489c7",
      "created_by": "a653c426-ea42-495c-ab41-7dd4c2df675a",
      "created_at": "2026-12-06T03:18:01.573498+00:00"
    },
    "items": [
      {
        "id": "1059dece-7b50-438b-b040-e65ef72b2897",
        "sellout_id": "86555fc0-bfdb-423d-819c-0af2c4ee73c2",
        "product_id": "094a4600-0d82-41e0-9606-a12cd460fa5a",
        "name": "Ban API Test",
        "qty": 1,
        "price": 700000.00,
        "discount": 0.00,
        "subtotal": 700000.00
      }
    ],
    "services": [
      {
        "id": "3188e7f8-050c-4dec-a6c8-6f32d276803c",
        "sellout_id": "86555fc0-bfdb-423d-819c-0af2c4ee73c2",
        "service_id": "14a5922c-8702-4beb-9237-353c3e920414",
        "name": "Jasa API Test",
        "qty": 1,
        "price": 50000.00,
        "subtotal": 50000.00
      }
    ]
  }
}

```

## 109. POST /api/v1/transactions/movements

- Status: 201
- Waktu: 8ms
- Name: movement-create

```json
{
  "id": "0691ea59-0c20-489a-840a-783ae379f4f4",
  "number": "MV-20261206-0001"
}

```

## 110. GET /api/v1/transactions/movements?limit=20

- Status: 200
- Waktu: 1ms
- Name: movement-list

```json
{
  "data": [
    {
      "id": "0691ea59-0c20-489a-840a-783ae379f4f4",
      "tenant_id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
      "section_id": "5663213f-9ffd-4db9-8ff5-7d0f0998983e",
      "number": "MV-20261206-0001",
      "movement_date": "2026-12-06",
      "notes": "API test movement",
      "created_at": "2026-12-06T03:18:01.586742+00:00",
      "updated_at": "2026-12-06T03:18:01.586742+00:00"
    }
  ]
}

```

## 111. POST /api/v1/transactions/trades

- Status: 201
- Waktu: 5ms
- Name: trade-create

```json
{
  "id": "14812136-81d1-44d8-b284-7f7bb9bffcc5",
  "number": "TR-20261206-0001"
}

```

## 112. GET /api/v1/transactions/trades?limit=20

- Status: 200
- Waktu: 1ms
- Name: trade-list

```json
{
  "data": [
    {
      "id": "14812136-81d1-44d8-b284-7f7bb9bffcc5",
      "tenant_id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
      "section_id": "7ffec78f-4092-459e-8750-c71bbe1ec547",
      "bon_number": "TR-20261206-0001",
      "trade_date": "2026-12-06",
      "product": "Trade In API Test",
      "price": 1000000.00,
      "notes": null,
      "status": "Available",
      "created_at": "2026-12-06T03:18:01.595805+00:00",
      "updated_at": "2026-12-06T03:18:01.595805+00:00"
    }
  ]
}

```

## 113. GET /api/v1/transactions?limit=20

- Status: 200
- Waktu: 2ms
- Name: transactions-list

```json
{
  "data": [
    {
      "type": "purchase_order",
      "id": "e83d2de3-4e75-49d0-8424-98bed5a92903",
      "number": "PO-20261206-0001",
      "date": "2026-12-06",
      "amount": 2500000.00,
      "status": "Draft",
      "created_at": "2026-12-06T03:18:01.550318+00:00"
    },
    {
      "type": "sellout",
      "id": "86555fc0-bfdb-423d-819c-0af2c4ee73c2",
      "number": "SL-20261206-0001",
      "date": "2026-12-06",
      "amount": 750000.00,
      "status": "Siap Invoice",
      "created_at": "2026-12-06T03:18:01.573498+00:00"
    },
    {
      "type": "movement",
      "id": "0691ea59-0c20-489a-840a-783ae379f4f4",
      "number": "MV-20261206-0001",
      "date": "2026-12-06",
      "amount": 0,
      "status": "Selesai",
      "created_at": "2026-12-06T03:18:01.586742+00:00"
    },
    {
      "type": "trade",
      "id": "14812136-81d1-44d8-b284-7f7bb9bffcc5",
      "number": "TR-20261206-0001",
      "date": "2026-12-06",
      "amount": 1000000.00,
      "status": "Available",
      "created_at": "2026-12-06T03:18:01.595805+00:00"
    }
  ]
}

```

## 114. POST /api/v1/daily-spends

- Status: 201
- Waktu: 5ms
- Name: daily-spend-create

```json
{
  "id": "abba4612-0387-4dec-9d3b-2126b58b1c67",
  "number": "DS-20261206-0001"
}

```

## 115. GET /api/v1/daily-spends

- Status: 200
- Waktu: 2ms
- Name: daily-spend-list

```json
{
  "data": [
    {
      "id": "abba4612-0387-4dec-9d3b-2126b58b1c67",
      "tenant_id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
      "section_id": "93b88578-5948-406b-b5d3-cdb19f97ba99",
      "number": "DS-20261206-0001",
      "spend_date": "2026-12-06",
      "description": "API Test Spend",
      "amount": 15000.00,
      "spooring": 0.00,
      "salary": 0.00,
      "salary_period": null,
      "salary_period_type": null,
      "total": 15000.00,
      "status": "Pending",
      "proof": null,
      "created_at": "2026-12-06T03:18:01.604397+00:00",
      "updated_at": "2026-12-06T03:18:01.604397+00:00",
      "category": "Operasional",
      "employee_name": null,
      "store_id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee",
      "category_id": "9352cf4e-6e24-4661-b599-463d3fbedf73",
      "employee_id": null,
      "category_name": "API Test Spend Category 1796527081 Updated",
      "store_name": "API Test Store Updated"
    }
  ]
}

```

## 116. PUT /api/v1/daily-spends/abba4612-0387-4dec-9d3b-2126b58b1c67

- Status: 200
- Waktu: 2ms
- Name: daily-spend-update

```json
{
  "ok": true
}

```

## 117. POST /api/v1/finance-store-days

- Status: 201
- Waktu: 5ms
- Name: finance-day-create

```json
{
  "id": "d680b615-4b9f-428b-a28e-a2f287d065ae",
  "number": "FD-20261206-0001"
}

```

## 118. GET /api/v1/finance-store-days

- Status: 200
- Waktu: 2ms
- Name: finance-day-list

```json
{
  "data": [
    {
      "id": "d680b615-4b9f-428b-a28e-a2f287d065ae",
      "tenant_id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
      "section_id": "1ac0685f-178b-47d9-bfa5-49c73f15afa2",
      "number": "FD-20261206-0001",
      "day_date": "2026-12-06",
      "payments": 1000.00,
      "purchases": 2000000.00,
      "sales": 750000.00,
      "spends": 20000.00,
      "adjustments": 0.00,
      "remainder": -1269000.00,
      "details": null,
      "status": "Open",
      "closed_at": null,
      "closed_by": null,
      "created_at": "2026-12-06T03:18:01.614386+00:00",
      "updated_at": "2026-12-06T03:18:01.614386+00:00",
      "closed_by_name": null,
      "store_id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee",
      "store_name": "API Test Store Updated"
    }
  ]
}

```

## 119. GET /api/v1/finance-store-days/d680b615-4b9f-428b-a28e-a2f287d065ae

- Status: 200
- Waktu: 2ms
- Name: finance-day-get

```json
{
  "data": {
    "id": "d680b615-4b9f-428b-a28e-a2f287d065ae",
    "tenant_id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
    "section_id": "1ac0685f-178b-47d9-bfa5-49c73f15afa2",
    "number": "FD-20261206-0001",
    "day_date": "2026-12-06",
    "payments": 1000.00,
    "purchases": 2000000.00,
    "sales": 750000.00,
    "spends": 20000.00,
    "adjustments": 0.00,
    "remainder": -1269000.00,
    "details": null,
    "status": "Open",
    "closed_at": null,
    "closed_by": null,
    "created_at": "2026-12-06T03:18:01.614386+00:00",
    "updated_at": "2026-12-06T03:18:01.614386+00:00",
    "closed_by_name": null,
    "store_id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee",
    "store_name": "API Test Store Updated",
    "entries": []
  }
}

```

## 120. PUT /api/v1/finance-store-days/d680b615-4b9f-428b-a28e-a2f287d065ae

- Status: 200
- Waktu: 2ms
- Name: finance-day-update

```json
{
  "ok": true
}

```

## 121. POST /api/v1/finance-store-days/d680b615-4b9f-428b-a28e-a2f287d065ae/close

- Status: 200
- Waktu: 3ms
- Name: finance-day-close

```json
{
  "data": {
    "id": "d680b615-4b9f-428b-a28e-a2f287d065ae",
    "tenant_id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
    "section_id": "1ac0685f-178b-47d9-bfa5-49c73f15afa2",
    "number": "FD-20261206-0001",
    "day_date": "2026-12-06",
    "payments": 1000.00,
    "purchases": 2000000.00,
    "sales": 750000.00,
    "spends": 20000.00,
    "adjustments": 50000.00,
    "remainder": -1199000.00,
    "details": null,
    "status": "Closed",
    "closed_at": "2026-12-06T03:18:01.625886+00:00",
    "closed_by": "a653c426-ea42-495c-ab41-7dd4c2df675a",
    "created_at": "2026-12-06T03:18:01.614386+00:00",
    "updated_at": "2026-12-06T03:18:01.625886+00:00",
    "closed_by_name": "API Test Admin"
  }
}

```

## 122. POST /api/v1/invoices

- Status: 201
- Waktu: 5ms
- Name: invoice-create

```json
{
  "id": "3e5dfe59-f1d4-444b-bdf5-a9ab36198716",
  "number": "INV-20261206-0001"
}

```

## 123. GET /api/v1/invoices

- Status: 200
- Waktu: 2ms
- Name: invoice-list

```json
{
  "data": [
    {
      "id": "3e5dfe59-f1d4-444b-bdf5-a9ab36198716",
      "tenant_id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
      "sellout_id": "86555fc0-bfdb-423d-819c-0af2c4ee73c2",
      "number": "INV-20261206-0001",
      "invoice_date": "2026-12-06",
      "due_date": null,
      "subtotal": 700000.00,
      "discount": 0.00,
      "total": 700000.00,
      "paid_amount": 0.00,
      "status": "Proses",
      "notes": null,
      "created_by": "a653c426-ea42-495c-ab41-7dd4c2df675a",
      "created_at": "2026-12-06T03:18:01.627897+00:00",
      "updated_at": "2026-12-06T03:18:01.627897+00:00",
      "lines": [
        {
          "id": "b4f7535b-03fd-41da-a79f-71376cc7f504",
          "invoice_id": "3e5dfe59-f1d4-444b-bdf5-a9ab36198716",
          "product_id": "094a4600-0d82-41e0-9606-a12cd460fa5a",
          "service_id": null,
          "description": "Ban API Test",
          "qty": 1,
          "price": 700000.00,
          "subtotal": 700000.00
        }
      ]
    }
  ]
}

```

## 124. GET /api/v1/invoices/3e5dfe59-f1d4-444b-bdf5-a9ab36198716

- Status: 200
- Waktu: 2ms
- Name: invoice-get

```json
{
  "data": {
    "id": "3e5dfe59-f1d4-444b-bdf5-a9ab36198716",
    "tenant_id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
    "sellout_id": "86555fc0-bfdb-423d-819c-0af2c4ee73c2",
    "number": "INV-20261206-0001",
    "invoice_date": "2026-12-06",
    "due_date": null,
    "subtotal": 700000.00,
    "discount": 0.00,
    "total": 700000.00,
    "paid_amount": 0.00,
    "status": "Proses",
    "notes": null,
    "created_by": "a653c426-ea42-495c-ab41-7dd4c2df675a",
    "created_at": "2026-12-06T03:18:01.627897+00:00",
    "updated_at": "2026-12-06T03:18:01.627897+00:00",
    "lines": [
      {
        "id": "b4f7535b-03fd-41da-a79f-71376cc7f504",
        "invoice_id": "3e5dfe59-f1d4-444b-bdf5-a9ab36198716",
        "product_id": "094a4600-0d82-41e0-9606-a12cd460fa5a",
        "service_id": null,
        "description": "Ban API Test",
        "qty": 1,
        "price": 700000.00,
        "subtotal": 700000.00
      }
    ]
  }
}

```

## 125. PUT /api/v1/invoices/3e5dfe59-f1d4-444b-bdf5-a9ab36198716

- Status: 200
- Waktu: 2ms
- Name: invoice-update

```json
{
  "ok": true
}

```

## 126. POST /api/v1/daily-ops/unlock/request

SKIP: butuh SMTP/Redis; unlock token dibuat langsung untuk menguji CRUD

## 127. POST /api/v1/daily-ops/unlock/verify

SKIP: butuh OTP email/Redis

## 128. GET /api/v1/daily-ops/activities

- Status: 200
- Waktu: 2ms
- Name: daily-ops-list

```json
{
  "data": []
}

```

## 129. POST /api/v1/daily-ops/activities

- Status: 201
- Waktu: 4ms
- Name: daily-ops-create

```json
{
  "data": {
    "id": "bea767a0-381e-49e2-a975-f7e7b6a89708",
    "tenant_id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
    "section_id": "ded453ca-c50a-49e6-b29d-8f863e8fe2b1",
    "activity_date": "2026-12-06",
    "activity_time": "10:18:00",
    "title": "API Test Daily Ops",
    "subtitle": "Test",
    "status": "Pending",
    "created_at": "2026-12-06T03:18:01.641165+00:00",
    "updated_at": "2026-12-06T03:18:01.641165+00:00"
  }
}

```

## 130. PUT /api/v1/daily-ops/activities/bea767a0-381e-49e2-a975-f7e7b6a89708

- Status: 200
- Waktu: 2ms
- Name: daily-ops-update

```json
{
  "data": {
    "id": "bea767a0-381e-49e2-a975-f7e7b6a89708",
    "tenant_id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
    "section_id": "ded453ca-c50a-49e6-b29d-8f863e8fe2b1",
    "activity_date": "2026-12-06",
    "activity_time": "10:18:00",
    "title": "API Test Daily Ops",
    "subtitle": "Test",
    "status": "Selesai",
    "created_at": "2026-12-06T03:18:01.641165+00:00",
    "updated_at": "2026-12-06T03:18:01.645322+00:00"
  }
}

```

## 131. DELETE /api/v1/daily-ops/activities/bea767a0-381e-49e2-a975-f7e7b6a89708

- Status: 200
- Waktu: 2ms
- Name: daily-ops-delete

```json
{
  "ok": true
}

```

## 132. GET /api/v1/reports/summary

- Status: 200
- Waktu: 2ms
- Name: report-summary

```json
{
  "data": {
    "products": 2,
    "customers": 1,
    "stores": 1,
    "sellout_total": 750000.00,
    "purchase_total": 2500000.00,
    "spend_total": 20000.00
  },
  "report": "summary"
}

```

## 133. GET /api/v1/reports/sellout

- Status: 200
- Waktu: 2ms
- Name: report-sellout

```json
{
  "data": [
    {
      "id": "86555fc0-bfdb-423d-819c-0af2c4ee73c2",
      "number": "SL-20261206-0001",
      "date": "2026-12-06",
      "total": 750000.00,
      "status": "Siap Invoice",
      "items": [
        {
          "id": "1059dece-7b50-438b-b040-e65ef72b2897",
          "sellout_id": "86555fc0-bfdb-423d-819c-0af2c4ee73c2",
          "product_id": "094a4600-0d82-41e0-9606-a12cd460fa5a",
          "name": "Ban API Test",
          "qty": 1,
          "price": 700000.00,
          "discount": 0.00,
          "subtotal": 700000.00
        }
      ]
    }
  ],
  "report": "sellout"
}

```

## 134. GET /api/v1/reports/profit

- Status: 200
- Waktu: 2ms
- Name: report-profit

```json
{
  "data": [
    {
      "id": "86555fc0-bfdb-423d-819c-0af2c4ee73c2",
      "number": "SL-20261206-0001",
      "date": "2026-12-06",
      "revenue": 700000.00,
      "cost": 550000.00,
      "profit": 150000.00
    }
  ],
  "report": "profit"
}

```

## 135. GET /api/v1/reports/trade-sellout

- Status: 200
- Waktu: 2ms
- Name: report-trade-sellout

```json
{
  "data": [
    {
      "id": "14812136-81d1-44d8-b284-7f7bb9bffcc5",
      "number": "TR-20261206-0001",
      "date": "2026-12-06",
      "product": "Trade In API Test",
      "price": 1000000.00,
      "status": "Available",
      "sellout_amount": 0
    }
  ],
  "report": "trade-sellout"
}

```

## 136. GET /api/v1/reports/daily-spend

- Status: 200
- Waktu: 2ms
- Name: report-daily-spend

```json
{
  "data": [
    {
      "id": "abba4612-0387-4dec-9d3b-2126b58b1c67",
      "tenant_id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
      "section_id": "93b88578-5948-406b-b5d3-cdb19f97ba99",
      "number": "DS-20261206-0001",
      "spend_date": "2026-12-06",
      "description": "API Test Spend",
      "amount": 20000.00,
      "spooring": 0.00,
      "salary": 0.00,
      "salary_period": null,
      "salary_period_type": null,
      "total": 20000.00,
      "status": "Pending",
      "proof": null,
      "created_at": "2026-12-06T03:18:01.604397+00:00",
      "updated_at": "2026-12-06T03:18:01.612464+00:00",
      "category": "Operasional",
      "employee_name": null,
      "store_id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee",
      "category_name": "API Test Spend Category 1796527081 Updated"
    }
  ],
  "report": "daily-spend"
}

```

## 137. GET /api/v1/reports/stock

- Status: 200
- Waktu: 2ms
- Name: report-stock

```json
{
  "data": [
    {
      "id": "7d657b36-b479-4f88-86e7-e94304bd3000",
      "tenant_id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
      "store_id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee",
      "product_id": "094a4600-0d82-41e0-9606-a12cd460fa5a",
      "qty": 14,
      "min_stock": 0,
      "sold": 1,
      "created_at": "2026-12-06T03:18:01.48563+00:00",
      "updated_at": "2026-12-06T03:18:01.586742+00:00",
      "product_name": "Ban API Test 1796527081 Updated",
      "sku": null,
      "kind": "Ban",
      "store_name": "API Test Store Updated"
    },
    {
      "id": "7884c177-b1b6-4a78-9123-1f9a84c11d13",
      "tenant_id": null,
      "store_id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee",
      "product_id": "28c3d941-b918-407c-b58a-4776c67df24d",
      "qty": 4,
      "min_stock": 1,
      "sold": 0,
      "created_at": "2026-12-06T03:18:01.510625+00:00",
      "updated_at": "2026-12-06T03:18:01.51498+00:00",
      "product_name": "Velg API Test 1796527081",
      "sku": null,
      "kind": "Others",
      "store_name": "API Test Store Updated"
    }
  ],
  "report": "stock"
}

```

## 138. GET /api/v1/reports/finance

- Status: 200
- Waktu: 1ms
- Name: report-finance

```json
{
  "data": [
    {
      "id": "d680b615-4b9f-428b-a28e-a2f287d065ae",
      "tenant_id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
      "section_id": "1ac0685f-178b-47d9-bfa5-49c73f15afa2",
      "number": "FD-20261206-0001",
      "day_date": "2026-12-06",
      "payments": 1000.00,
      "purchases": 2000000.00,
      "sales": 750000.00,
      "spends": 20000.00,
      "adjustments": 50000.00,
      "remainder": -1199000.00,
      "details": null,
      "status": "Closed",
      "closed_at": "2026-12-06T03:18:01.625886+00:00",
      "closed_by": "a653c426-ea42-495c-ab41-7dd4c2df675a",
      "created_at": "2026-12-06T03:18:01.614386+00:00",
      "updated_at": "2026-12-06T03:18:01.625886+00:00",
      "closed_by_name": "API Test Admin",
      "store_id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee"
    }
  ],
  "report": "finance"
}

```

## 139. GET /api/v1/audit-logs?limit=20

- Status: 200
- Waktu: 2ms
- Name: audit-logs-list

```json
{
  "data": [
    {
      "id": "b49c11cb-1dce-4deb-87f7-8d51733b44f9",
      "tenant_id": null,
      "user_id": "a653c426-ea42-495c-ab41-7dd4c2df675a",
      "action": "update",
      "entity": "document-sequences",
      "entity_id": "22ad9a24-ec84-4b06-a5b1-d3375648a4a6",
      "before_data": null,
      "after_data": {
        "id": "22ad9a24-ec84-4b06-a5b1-d3375648a4a6",
        "period": "202602",
        "doc_type": "apitest",
        "tenant_id": null,
        "created_at": "2026-12-06T03:18:01.531369+00:00",
        "updated_at": "2026-12-06T03:18:01.536082+00:00",
        "last_number": 2
      },
      "ip_address": null,
      "created_at": "2026-12-06T03:18:01.537362+00:00",
      "message": "Memperbarui document-sequences"
    },
    {
      "id": "1541a502-7c32-4f9c-a159-376388e2369f",
      "tenant_id": null,
      "user_id": "a653c426-ea42-495c-ab41-7dd4c2df675a",
      "action": "create",
      "entity": "document-sequences",
      "entity_id": null,
      "before_data": null,
      "after_data": {
        "id": "22ad9a24-ec84-4b06-a5b1-d3375648a4a6",
        "period": "202602",
        "doc_type": "apitest",
        "tenant_id": null,
        "created_at": "2026-12-06T03:18:01.531369+00:00",
        "updated_at": "2026-12-06T03:18:01.531369+00:00",
        "last_number": 1
      },
      "ip_address": null,
      "created_at": "2026-12-06T03:18:01.532625+00:00",
      "message": "Membuat document-sequences"
    },
    {
      "id": "a40f7ae4-5ac9-420a-93d8-2eae7a89a878",
      "tenant_id": null,
      "user_id": "a653c426-ea42-495c-ab41-7dd4c2df675a",
      "action": "update",
      "entity": "stock-movements",
      "entity_id": "b44977e3-f881-49e6-bc92-b1b68c90d82e",
      "before_data": null,
      "after_data": {
        "id": "b44977e3-f881-49e6-bc92-b1b68c90d82e",
        "qty": 1,
        "type": "Penyesuaian",
        "notes": "API test movement",
        "user_id": null,
        "store_id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee",
        "qty_after": 11,
        "reference": "APITEST",
        "tenant_id": null,
        "created_at": "2026-12-06T03:18:01.520284+00:00",
        "product_id": "094a4600-0d82-41e0-9606-a12cd460fa5a",
        "qty_before": 10
      },
      "ip_address": null,
      "created_at": "2026-12-06T03:18:01.526747+00:00",
      "message": "Memperbarui stock-movements"
    },
    {
      "id": "9cc6837a-2566-4b74-b0d1-1f582c70bb56",
      "tenant_id": null,
      "user_id": "a653c426-ea42-495c-ab41-7dd4c2df675a",
      "action": "create",
      "entity": "stock-movements",
      "entity_id": null,
      "before_data": null,
      "after_data": {
        "id": "b44977e3-f881-49e6-bc92-b1b68c90d82e",
        "qty": 1,
        "type": "Penyesuaian",
        "notes": null,
        "user_id": null,
        "store_id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee",
        "qty_after": 11,
        "reference": "APITEST",
        "tenant_id": null,
        "created_at": "2026-12-06T03:18:01.520284+00:00",
        "product_id": "094a4600-0d82-41e0-9606-a12cd460fa5a",
        "qty_before": 10
      },
      "ip_address": null,
      "created_at": "2026-12-06T03:18:01.522042+00:00",
      "message": "Membuat stock-movements"
    },
    {
      "id": "68814d6f-de14-4fb6-863d-55a540fbe9ba",
      "tenant_id": null,
      "user_id": "a653c426-ea42-495c-ab41-7dd4c2df675a",
      "action": "update",
      "entity": "inventory-stocks",
      "entity_id": "7884c177-b1b6-4a78-9123-1f9a84c11d13",
      "before_data": null,
      "after_data": {
        "id": "7884c177-b1b6-4a78-9123-1f9a84c11d13",
        "qty": 4,
        "sold": 0,
        "store_id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee",
        "min_stock": 1,
        "tenant_id": null,
        "created_at": "2026-12-06T03:18:01.510625+00:00",
        "product_id": "28c3d941-b918-407c-b58a-4776c67df24d",
        "updated_at": "2026-12-06T03:18:01.51498+00:00"
      },
      "ip_address": null,
      "created_at": "2026-12-06T03:18:01.516196+00:00",
      "message": "Memperbarui inventory-stocks"
    },
    {
      "id": "05e8354a-47ad-4a68-b5b0-232caee292e0",
      "tenant_id": null,
      "user_id": "a653c426-ea42-495c-ab41-7dd4c2df675a",
      "action": "create",
      "entity": "inventory-stocks",
      "entity_id": null,
      "before_data": null,
      "after_data": {
        "id": "7884c177-b1b6-4a78-9123-1f9a84c11d13",
        "qty": 3,
        "sold": 0,
        "store_id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee",
        "min_stock": 1,
        "tenant_id": null,
        "created_at": "2026-12-06T03:18:01.510625+00:00",
        "product_id": "28c3d941-b918-407c-b58a-4776c67df24d",
        "updated_at": "2026-12-06T03:18:01.510625+00:00"
      },
      "ip_address": null,
      "created_at": "2026-12-06T03:18:01.511999+00:00",
      "message": "Membuat inventory-stocks"
    },
    {
      "id": "1bb69b9f-ed84-4b8d-9654-102175f65c8d",
      "tenant_id": null,
      "user_id": "a653c426-ea42-495c-ab41-7dd4c2df675a",
      "action": "create",
      "entity": "products",
      "entity_id": "28c3d941-b918-407c-b58a-4776c67df24d",
      "before_data": null,
      "after_data": {
        "id": "28c3d941-b918-407c-b58a-4776c67df24d",
        "sku": null,
        "kind": "Others",
        "name": "Velg API Test 1796527081",
        "ring": null,
        "size": null,
        "brand": "API Test Brand 1796527081",
        "image": null,
        "notes": null,
        "status": "Aktif",
        "stocks": [],
        "gt_y_set": 0,
        "item_code": null,
        "tenant_id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
        "created_at": "2026-12-06T03:18:01.503568+00:00",
        "goods_type": null,
        "keterangan": null,
        "updated_at": "2026-12-06T03:18:01.503568+00:00",
        "category_id": "fe75e5fe-a0e4-4126-97de-093d0bc5bc62",
        "supplier_id": "77249d38-2594-44ab-afda-261dcc1ce09d",
        "sub_category": null,
        "tire_details": null,
        "capital_price": 300000.00,
        "store_billing": 400000.00,
        "store_capital": 350000.00,
        "wheel_details": {
          "et": null,
          "hole": null,
          "wide": null,
          "brand": "API Test Brand 1796527081",
          "nobes": null,
          "colour": null,
          "item_code": null,
          "product_id": "28c3d941-b918-407c-b58a-4776c67df24d",
          "wheel_type": null
        },
        "standard_price": 450000.00
      },
      "ip_address": null,
      "created_at": "2026-12-06T03:18:01.506867+00:00",
      "message": "Membuat produk Velg API Test 1796527081"
    },
    {
      "id": "1d723a68-a35f-4675-b6f3-a2fec293bdc2",
      "tenant_id": null,
      "user_id": "a653c426-ea42-495c-ab41-7dd4c2df675a",
      "action": "create",
      "entity": "products",
      "entity_id": "094a4600-0d82-41e0-9606-a12cd460fa5a",
      "before_data": null,
      "after_data": {
        "id": "094a4600-0d82-41e0-9606-a12cd460fa5a",
        "sku": null,
        "kind": "Ban",
        "name": "Ban API Test 1796527081",
        "ring": "15",
        "size": null,
        "brand": "API Test Brand 1796527081",
        "image": null,
        "notes": null,
        "status": "Aktif",
        "stocks": [
          {
            "id": "7d657b36-b479-4f88-86e7-e94304bd3000",
            "qty": 10,
            "sold": 0,
            "store_id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee",
            "min_stock": 0,
            "tenant_id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
            "created_at": "2026-12-06T03:18:01.48563+00:00",
            "product_id": "094a4600-0d82-41e0-9606-a12cd460fa5a",
            "updated_at": "2026-12-06T03:18:01.48563+00:00"
          }
        ],
        "gt_y_set": 0,
        "item_code": null,
        "tenant_id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
        "created_at": "2026-12-06T03:18:01.48563+00:00",
        "goods_type": null,
        "keterangan": null,
        "updated_at": "2026-12-06T03:18:01.48563+00:00",
        "category_id": "fe75e5fe-a0e4-4126-97de-093d0bc5bc62",
        "supplier_id": "77249d38-2594-44ab-afda-261dcc1ce09d",
        "sub_category": null,
        "tire_details": {
          "tire_type": "Tubeless",
          "product_id": "094a4600-0d82-41e0-9606-a12cd460fa5a",
          "tire_brand": "API Test Brand 1796527081",
          "tread_size": "195",
          "height_size": "65",
          "store_billing": 650000.00
        },
        "capital_price": 500000.00,
        "store_billing": 650000.00,
        "store_capital": 550000.00,
        "wheel_details": null,
        "standard_price": 700000.00
      },
      "ip_address": null,
      "created_at": "2026-12-06T03:18:01.492345+00:00",
      "message": "Membuat produk Ban API Test 1796527081"
    },
    {
      "id": "538a3fdc-85b8-47e2-82ea-f156b6701e4a",
      "tenant_id": null,
      "user_id": "a653c426-ea42-495c-ab41-7dd4c2df675a",
      "action": "update",
      "entity": "product-rings",
      "entity_id": "777057a8-7ccf-4e51-94ff-705575949f77",
      "before_data": null,
      "after_data": {
        "id": "777057a8-7ccf-4e51-94ff-705575949f77",
        "size": "11",
        "tenant_id": null,
        "created_at": "2026-12-06T03:18:01.476103+00:00",
        "sort_order": 2,
        "updated_at": "2026-12-06T03:18:01.480567+00:00"
      },
      "ip_address": null,
      "created_at": "2026-12-06T03:18:01.482073+00:00",
      "message": "Memperbarui product-rings"
    },
    {
      "id": "eee4bfb7-c418-433e-a51c-e4121bd8e344",
      "tenant_id": null,
      "user_id": "a653c426-ea42-495c-ab41-7dd4c2df675a",
      "action": "create",
      "entity": "product-rings",
      "entity_id": null,
      "before_data": null,
      "after_data": {
        "id": "777057a8-7ccf-4e51-94ff-705575949f77",
        "size": "11",
        "tenant_id": null,
        "created_at": "2026-12-06T03:18:01.476103+00:00",
        "sort_order": 1,
        "updated_at": "2026-12-06T03:18:01.476103+00:00"
      },
      "ip_address": null,
      "created_at": "2026-12-06T03:18:01.477417+00:00",
      "message": "Membuat product-rings"
    },
    {
      "id": "cad303ae-333c-418a-96b0-06bb885d6a29",
      "tenant_id": null,
      "user_id": "a653c426-ea42-495c-ab41-7dd4c2df675a",
      "action": "update",
      "entity": "product-brand-types",
      "entity_id": "052e3f21-96ce-489a-ac31-0c9d4c96db40",
      "before_data": null,
      "after_data": {
        "id": "052e3f21-96ce-489a-ac31-0c9d4c96db40",
        "name": "API Test Brand Type 1796527081",
        "brand_id": "6a0fd786-02fe-4405-beb9-52c465c4c794",
        "created_at": "2026-12-06T03:18:01.464231+00:00",
        "sort_order": 2,
        "updated_at": "2026-12-06T03:18:01.470106+00:00"
      },
      "ip_address": null,
      "created_at": "2026-12-06T03:18:01.471348+00:00",
      "message": "Memperbarui product-brand-types"
    },
    {
      "id": "35b96a98-b30d-4236-ac1b-74710d16ee40",
      "tenant_id": null,
      "user_id": "a653c426-ea42-495c-ab41-7dd4c2df675a",
      "action": "create",
      "entity": "product-brand-types",
      "entity_id": null,
      "before_data": null,
      "after_data": {
        "id": "052e3f21-96ce-489a-ac31-0c9d4c96db40",
        "name": "API Test Brand Type 1796527081",
        "brand_id": "6a0fd786-02fe-4405-beb9-52c465c4c794",
        "created_at": "2026-12-06T03:18:01.464231+00:00",
        "sort_order": 1,
        "updated_at": "2026-12-06T03:18:01.464231+00:00"
      },
      "ip_address": null,
      "created_at": "2026-12-06T03:18:01.466118+00:00",
      "message": "Membuat product-brand-types"
    },
    {
      "id": "fcdf72d7-65fd-48b9-992e-58e98aabd8ac",
      "tenant_id": null,
      "user_id": "a653c426-ea42-495c-ab41-7dd4c2df675a",
      "action": "update",
      "entity": "product-brands",
      "entity_id": "6a0fd786-02fe-4405-beb9-52c465c4c794",
      "before_data": null,
      "after_data": {
        "id": "6a0fd786-02fe-4405-beb9-52c465c4c794",
        "kind": "Ban",
        "name": "API Test Brand 1796527081",
        "tenant_id": null,
        "created_at": "2026-12-06T03:18:01.453579+00:00",
        "sort_order": 2,
        "updated_at": "2026-12-06T03:18:01.45852+00:00"
      },
      "ip_address": null,
      "created_at": "2026-12-06T03:18:01.460062+00:00",
      "message": "Memperbarui product-brands"
    },
    {
      "id": "da3797ab-2b6f-429f-8498-bb70216f99ef",
      "tenant_id": null,
      "user_id": "a653c426-ea42-495c-ab41-7dd4c2df675a",
      "action": "create",
      "entity": "product-brands",
      "entity_id": null,
      "before_data": null,
      "after_data": {
        "id": "6a0fd786-02fe-4405-beb9-52c465c4c794",
        "kind": "Ban",
        "name": "API Test Brand 1796527081",
        "tenant_id": null,
        "created_at": "2026-12-06T03:18:01.453579+00:00",
        "sort_order": 1,
        "updated_at": "2026-12-06T03:18:01.453579+00:00"
      },
      "ip_address": null,
      "created_at": "2026-12-06T03:18:01.454988+00:00",
      "message": "Membuat product-brands"
    },
    {
      "id": "14d9bb21-9108-42b0-bb3b-769632682bb7",
      "tenant_id": null,
      "user_id": "a653c426-ea42-495c-ab41-7dd4c2df675a",
      "action": "update",
      "entity": "product-categories",
      "entity_id": "fe75e5fe-a0e4-4126-97de-093d0bc5bc62",
      "before_data": null,
      "after_data": {
        "id": "fe75e5fe-a0e4-4126-97de-093d0bc5bc62",
        "kind": "Ban",
        "name": "API Test Category 1796527081",
        "slug": "api-test-category-1796527081",
        "parent_id": null,
        "tenant_id": null,
        "created_at": "2026-12-06T03:18:01.442313+00:00",
        "sort_order": 2,
        "updated_at": "2026-12-06T03:18:01.44693+00:00"
      },
      "ip_address": null,
      "created_at": "2026-12-06T03:18:01.448585+00:00",
      "message": "Memperbarui product-categories"
    },
    {
      "id": "cca2a678-e433-4607-9724-a97d54ce222d",
      "tenant_id": null,
      "user_id": "a653c426-ea42-495c-ab41-7dd4c2df675a",
      "action": "create",
      "entity": "product-categories",
      "entity_id": null,
      "before_data": null,
      "after_data": {
        "id": "fe75e5fe-a0e4-4126-97de-093d0bc5bc62",
        "kind": "Ban",
        "name": "API Test Category 1796527081",
        "slug": "api-test-category-1796527081",
        "parent_id": null,
        "tenant_id": null,
        "created_at": "2026-12-06T03:18:01.442313+00:00",
        "sort_order": 1,
        "updated_at": "2026-12-06T03:18:01.442313+00:00"
      },
      "ip_address": null,
      "created_at": "2026-12-06T03:18:01.443643+00:00",
      "message": "Membuat product-categories"
    },
    {
      "id": "098f8da7-a1bc-4d85-9c41-5e22922b92f6",
      "tenant_id": null,
      "user_id": "a653c426-ea42-495c-ab41-7dd4c2df675a",
      "action": "update",
      "entity": "spend-categories",
      "entity_id": "9352cf4e-6e24-4661-b599-463d3fbedf73",
      "before_data": null,
      "after_data": {
        "id": "9352cf4e-6e24-4661-b599-463d3fbedf73",
        "name": "API Test Spend Category 1796527081 Updated",
        "tenant_id": null,
        "created_at": "2026-12-06T03:18:01.430738+00:00"
      },
      "ip_address": null,
      "created_at": "2026-12-06T03:18:01.437807+00:00",
      "message": "Memperbarui spend-categories"
    },
    {
      "id": "3fb8ae1f-12d8-4db6-935d-ad6808c99522",
      "tenant_id": null,
      "user_id": "a653c426-ea42-495c-ab41-7dd4c2df675a",
      "action": "create",
      "entity": "spend-categories",
      "entity_id": null,
      "before_data": null,
      "after_data": {
        "id": "9352cf4e-6e24-4661-b599-463d3fbedf73",
        "name": "API Test Spend Category 1796527081",
        "tenant_id": null,
        "created_at": "2026-12-06T03:18:01.430738+00:00"
      },
      "ip_address": null,
      "created_at": "2026-12-06T03:18:01.432175+00:00",
      "message": "Membuat spend-categories"
    },
    {
      "id": "4539f39d-162f-4757-a23e-b861834a8215",
      "tenant_id": null,
      "user_id": "a653c426-ea42-495c-ab41-7dd4c2df675a",
      "action": "update",
      "entity": "discounts",
      "entity_id": "f281c465-f4b5-40c1-b88b-33781c164a8f",
      "before_data": null,
      "after_data": {
        "id": "f281c465-f4b5-40c1-b88b-33781c164a8f",
        "code": "APT1796527081",
        "status": "Aktif",
        "max_cut": 0.00,
        "to_date": null,
        "store_id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee",
        "from_date": null,
        "tenant_id": null,
        "created_at": "2026-12-06T03:18:01.420027+00:00",
        "updated_at": "2026-12-06T03:18:01.425581+00:00",
        "used_count": 0,
        "usage_limit": 0,
        "discount_type": "Discount",
        "discount_percent": 15.00
      },
      "ip_address": null,
      "created_at": "2026-12-06T03:18:01.42691+00:00",
      "message": "Memperbarui discounts"
    },
    {
      "id": "fea09a86-b4fe-49cf-aaa1-fb5941419523",
      "tenant_id": null,
      "user_id": "a653c426-ea42-495c-ab41-7dd4c2df675a",
      "action": "create",
      "entity": "discounts",
      "entity_id": null,
      "before_data": null,
      "after_data": {
        "id": "f281c465-f4b5-40c1-b88b-33781c164a8f",
        "code": "APT1796527081",
        "status": "Aktif",
        "max_cut": 0.00,
        "to_date": null,
        "store_id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee",
        "from_date": null,
        "tenant_id": null,
        "created_at": "2026-12-06T03:18:01.420027+00:00",
        "updated_at": "2026-12-06T03:18:01.420027+00:00",
        "used_count": 0,
        "usage_limit": 0,
        "discount_type": "Discount",
        "discount_percent": 10.00
      },
      "ip_address": null,
      "created_at": "2026-12-06T03:18:01.421834+00:00",
      "message": "Membuat discounts"
    }
  ],
  "limit": 20,
  "offset": 0,
  "total": 37
}

```

## 140. POST /api/v1/audit-logs

- Status: 405
- Waktu: 0s
- Name: audit-logs-create

```json
{
  "code": "read_only",
  "error": "Resource ini hanya bisa dibaca."
}

```

## 141. GET /api/v1/audit-logs/b49c11cb-1dce-4deb-87f7-8d51733b44f9

- Status: 200
- Waktu: 1ms
- Name: audit-logs-get

```json
{
  "data": {
    "id": "b49c11cb-1dce-4deb-87f7-8d51733b44f9",
    "tenant_id": null,
    "user_id": "a653c426-ea42-495c-ab41-7dd4c2df675a",
    "action": "update",
    "entity": "document-sequences",
    "entity_id": "22ad9a24-ec84-4b06-a5b1-d3375648a4a6",
    "before_data": null,
    "after_data": {
      "id": "22ad9a24-ec84-4b06-a5b1-d3375648a4a6",
      "period": "202602",
      "doc_type": "apitest",
      "tenant_id": null,
      "created_at": "2026-12-06T03:18:01.531369+00:00",
      "updated_at": "2026-12-06T03:18:01.536082+00:00",
      "last_number": 2
    },
    "ip_address": null,
    "created_at": "2026-12-06T03:18:01.537362+00:00",
    "message": "Memperbarui document-sequences"
  }
}

```

## 142. PUT /api/v1/audit-logs/b49c11cb-1dce-4deb-87f7-8d51733b44f9

- Status: 405
- Waktu: 0s
- Name: audit-logs-update

```json
{
  "code": "read_only",
  "error": "Resource ini hanya bisa dibaca."
}

```

## 143. DELETE /api/v1/audit-logs/b49c11cb-1dce-4deb-87f7-8d51733b44f9

- Status: 405
- Waktu: 0s
- Name: audit-logs-delete

```json
{
  "code": "read_only",
  "error": "Resource ini hanya bisa dibaca."
}

```

## 144. GET /api/v1/branch-databases?limit=20

- Status: 200
- Waktu: 2ms
- Name: branch-databases-list

```json
{
  "data": [
    {
      "id": "3a6e8007-cc7d-4456-9400-5447be332b26",
      "tenant_id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
      "store_id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee",
      "database_name": "wheelskopi_apitest_branch_apt1796527081",
      "database_mode": "database",
      "status": "failed",
      "last_error": "PROVISION_DATABASE_URL belum diisi untuk mode database",
      "provisioned_at": null,
      "last_synced_at": null,
      "created_at": "2026-12-06T03:18:01.18572+00:00",
      "updated_at": "2026-12-06T03:18:01.197154+00:00"
    }
  ],
  "limit": 20,
  "offset": 0,
  "total": 1
}

```

## 145. POST /api/v1/branch-databases

- Status: 405
- Waktu: 0s
- Name: branch-databases-create

```json
{
  "code": "read_only",
  "error": "Resource ini hanya bisa dibaca."
}

```

## 146. GET /api/v1/branch-databases/3a6e8007-cc7d-4456-9400-5447be332b26

- Status: 200
- Waktu: 1ms
- Name: branch-databases-get

```json
{
  "data": {
    "id": "3a6e8007-cc7d-4456-9400-5447be332b26",
    "tenant_id": "fb79b806-6b02-48c7-b35f-07cdc4edce25",
    "store_id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee",
    "database_name": "wheelskopi_apitest_branch_apt1796527081",
    "database_mode": "database",
    "status": "failed",
    "last_error": "PROVISION_DATABASE_URL belum diisi untuk mode database",
    "provisioned_at": null,
    "last_synced_at": null,
    "created_at": "2026-12-06T03:18:01.18572+00:00",
    "updated_at": "2026-12-06T03:18:01.197154+00:00"
  }
}

```

## 147. PUT /api/v1/branch-databases/3a6e8007-cc7d-4456-9400-5447be332b26

- Status: 405
- Waktu: 0s
- Name: branch-databases-update

```json
{
  "code": "read_only",
  "error": "Resource ini hanya bisa dibaca."
}

```

## 148. DELETE /api/v1/branch-databases/3a6e8007-cc7d-4456-9400-5447be332b26

- Status: 405
- Waktu: 0s
- Name: branch-databases-delete

```json
{
  "code": "read_only",
  "error": "Resource ini hanya bisa dibaca."
}

```

## 149. POST /api/v1/media/upload

SKIP: butuh file multipart dan Cloudinary eksternal

## 150. DELETE /api/v1/stock-movements/b44977e3-f881-49e6-bc92-b1b68c90d82e

- Status: 200
- Waktu: 3ms
- Name: stock-movements-delete

```json
{
  "data": {
    "id": "b44977e3-f881-49e6-bc92-b1b68c90d82e",
    "tenant_id": null,
    "store_id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee",
    "product_id": "094a4600-0d82-41e0-9606-a12cd460fa5a",
    "type": "Penyesuaian",
    "qty": 1,
    "qty_before": 10,
    "qty_after": 11,
    "reference": "APITEST",
    "user_id": null,
    "notes": "API test movement",
    "created_at": "2026-12-06T03:18:01.520284+00:00"
  },
  "ok": true
}

```

## 151. DELETE /api/v1/inventory-stocks/7884c177-b1b6-4a78-9123-1f9a84c11d13

- Status: 200
- Waktu: 3ms
- Name: inventory-stocks-delete

```json
{
  "data": {
    "id": "7884c177-b1b6-4a78-9123-1f9a84c11d13",
    "tenant_id": null,
    "store_id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee",
    "product_id": "28c3d941-b918-407c-b58a-4776c67df24d",
    "qty": 4,
    "min_stock": 1,
    "sold": 0,
    "created_at": "2026-12-06T03:18:01.510625+00:00",
    "updated_at": "2026-12-06T03:18:01.51498+00:00"
  },
  "ok": true
}

```

## 152. DELETE /api/v1/document-sequences/22ad9a24-ec84-4b06-a5b1-d3375648a4a6

- Status: 200
- Waktu: 3ms
- Name: document-sequences-delete

```json
{
  "data": {
    "id": "22ad9a24-ec84-4b06-a5b1-d3375648a4a6",
    "tenant_id": null,
    "doc_type": "apitest",
    "period": "202602",
    "last_number": 2,
    "created_at": "2026-12-06T03:18:01.531369+00:00",
    "updated_at": "2026-12-06T03:18:01.536082+00:00"
  },
  "ok": true
}

```

## 153. DELETE /api/v1/discounts/f281c465-f4b5-40c1-b88b-33781c164a8f

- Status: 200
- Waktu: 4ms
- Name: discounts-delete

```json
{
  "data": {
    "id": "f281c465-f4b5-40c1-b88b-33781c164a8f",
    "tenant_id": null,
    "store_id": "29b2d856-0e79-46e0-9c8e-a020f1be03ee",
    "code": "APT1796527081",
    "discount_type": "Discount",
    "discount_percent": 15.00,
    "max_cut": 0.00,
    "usage_limit": 0,
    "used_count": 0,
    "from_date": null,
    "to_date": null,
    "status": "Aktif",
    "created_at": "2026-12-06T03:18:01.420027+00:00",
    "updated_at": "2026-12-06T03:18:01.425581+00:00"
  },
  "ok": true
}

```

## 154. DELETE /api/v1/customers/2fbdf32d-a43f-42a1-91b1-a1cb8f8d6aa4

- Status: 200
- Waktu: 3ms
- Name: customers-delete

```json
{
  "data": {
    "id": "2fbdf32d-a43f-42a1-91b1-a1cb8f8d6aa4",
    "tenant_id": null,
    "customer_type_id": "3b00e148-9a6c-467c-b225-427c43dd2549",
    "community_id": "a308cb5c-8420-40ee-ba47-3a24d45489c7",
    "name": "API Test Customer 1796527081",
    "phone": "081255566666",
    "email": null,
    "address": null,
    "city": null,
    "status": "Aktif",
    "created_at": "2026-12-06T03:18:01.408263+00:00",
    "updated_at": "2026-12-06T03:18:01.413468+00:00"
  },
  "ok": true
}

```

## 155. DELETE /api/v1/customer-types/3b00e148-9a6c-467c-b225-427c43dd2549

- Status: 200
- Waktu: 3ms
- Name: customer-types-delete

```json
{
  "data": {
    "id": "3b00e148-9a6c-467c-b225-427c43dd2549",
    "tenant_id": null,
    "name": "API Test Customer Type 1796527081 Updated",
    "created_at": "2026-12-06T03:18:01.397017+00:00"
  },
  "ok": true
}

```

## 156. DELETE /api/v1/communities/a308cb5c-8420-40ee-ba47-3a24d45489c7

- Status: 200
- Waktu: 3ms
- Name: communities-delete

```json
{
  "data": {
    "id": "a308cb5c-8420-40ee-ba47-3a24d45489c7",
    "tenant_id": null,
    "name": "API Test Community 1796527081",
    "leader": "Tester Updated",
    "status": "Aktif",
    "created_at": "2026-12-06T03:18:01.387286+00:00",
    "updated_at": "2026-12-06T03:18:01.391802+00:00"
  },
  "ok": true
}

```

## 157. DELETE /api/v1/suppliers/77249d38-2594-44ab-afda-261dcc1ce09d

- Status: 200
- Waktu: 4ms
- Name: suppliers-delete

```json
{
  "data": {
    "id": "77249d38-2594-44ab-afda-261dcc1ce09d",
    "tenant_id": null,
    "type": "Badan Usaha",
    "name": "API Test Supplier 1796527081",
    "contact_person": "Tester",
    "email": null,
    "primary_phone": null,
    "phone": null,
    "document_file": null,
    "status": "Aktif",
    "created_at": "2026-12-06T03:18:01.353641+00:00",
    "updated_at": "2026-12-06T03:18:01.358823+00:00"
  },
  "ok": true
}

```

## 158. DELETE /api/v1/payments/c65a306a-0083-45a3-8578-614b8411d011

- Status: 200
- Waktu: 3ms
- Name: payments-delete

```json
{
  "data": {
    "id": "c65a306a-0083-45a3-8578-614b8411d011",
    "tenant_id": null,
    "name": "API Test Payment 1796527081",
    "status": "Aktif",
    "created_at": "2026-12-06T03:18:01.364778+00:00",
    "updated_at": "2026-12-06T03:18:01.369403+00:00"
  },
  "ok": true
}

```

## 159. DELETE /api/v1/services/14a5922c-8702-4beb-9237-353c3e920414

- Status: 200
- Waktu: 3ms
- Name: services-delete

```json
{
  "data": {
    "id": "14a5922c-8702-4beb-9237-353c3e920414",
    "tenant_id": null,
    "name": "API Test Service 1796527081",
    "service_value": 60000.00,
    "status": "Aktif",
    "created_at": "2026-12-06T03:18:01.37502+00:00",
    "updated_at": "2026-12-06T03:18:01.379972+00:00"
  },
  "ok": true
}

```

## 160. DELETE /api/v1/spend-categories/9352cf4e-6e24-4661-b599-463d3fbedf73

- Status: 200
- Waktu: 3ms
- Name: spend-categories-delete

```json
{
  "data": {
    "id": "9352cf4e-6e24-4661-b599-463d3fbedf73",
    "tenant_id": null,
    "name": "API Test Spend Category 1796527081 Updated",
    "created_at": "2026-12-06T03:18:01.430738+00:00"
  },
  "ok": true
}

```

## 161. DELETE /api/v1/product-brand-types/052e3f21-96ce-489a-ac31-0c9d4c96db40

- Status: 200
- Waktu: 3ms
- Name: product-brand-types-delete

```json
{
  "data": {
    "id": "052e3f21-96ce-489a-ac31-0c9d4c96db40",
    "brand_id": "6a0fd786-02fe-4405-beb9-52c465c4c794",
    "name": "API Test Brand Type 1796527081",
    "sort_order": 2,
    "created_at": "2026-12-06T03:18:01.464231+00:00",
    "updated_at": "2026-12-06T03:18:01.470106+00:00"
  },
  "ok": true
}

```

## 162. DELETE /api/v1/product-brands/6a0fd786-02fe-4405-beb9-52c465c4c794

- Status: 200
- Waktu: 3ms
- Name: product-brands-delete

```json
{
  "data": {
    "id": "6a0fd786-02fe-4405-beb9-52c465c4c794",
    "tenant_id": null,
    "kind": "Ban",
    "name": "API Test Brand 1796527081",
    "sort_order": 2,
    "created_at": "2026-12-06T03:18:01.453579+00:00",
    "updated_at": "2026-12-06T03:18:01.45852+00:00"
  },
  "ok": true
}

```

## 163. DELETE /api/v1/product-categories/fe75e5fe-a0e4-4126-97de-093d0bc5bc62

- Status: 200
- Waktu: 3ms
- Name: product-categories-delete

```json
{
  "data": {
    "id": "fe75e5fe-a0e4-4126-97de-093d0bc5bc62",
    "tenant_id": null,
    "parent_id": null,
    "name": "API Test Category 1796527081",
    "slug": "api-test-category-1796527081",
    "kind": "Ban",
    "created_at": "2026-12-06T03:18:01.442313+00:00",
    "updated_at": "2026-12-06T03:18:01.44693+00:00",
    "sort_order": 2
  },
  "ok": true
}

```

## 164. DELETE /api/v1/product-rings/777057a8-7ccf-4e51-94ff-705575949f77

- Status: 200
- Waktu: 3ms
- Name: product-rings-delete

```json
{
  "data": {
    "id": "777057a8-7ccf-4e51-94ff-705575949f77",
    "tenant_id": null,
    "size": "11",
    "sort_order": 2,
    "created_at": "2026-12-06T03:18:01.476103+00:00",
    "updated_at": "2026-12-06T03:18:01.480567+00:00"
  },
  "ok": true
}

```

## 165. DELETE /api/v1/products/28c3d941-b918-407c-b58a-4776c67df24d

- Status: 200
- Waktu: 3ms
- Name: product-delete

```json
{
  "ok": true
}

```

## 166. DELETE /api/v1/products/094a4600-0d82-41e0-9606-a12cd460fa5a

- Status: 200
- Waktu: 2ms
- Name: product-delete-2

```json
{
  "ok": true
}

```

## 167. DELETE /api/v1/library-cars/6f53cfcb-06d3-45bb-b395-eeb24ce899f9

- Status: 200
- Waktu: 2ms
- Name: library-car-delete

```json
{
  "ok": true
}

```

## 168. DELETE /api/v1/daily-spends/abba4612-0387-4dec-9d3b-2126b58b1c67

- Status: 200
- Waktu: 2ms
- Name: daily-spend-delete

```json
{
  "ok": true
}

```

## 169. DELETE /api/v1/users/20e0bd06-f558-41b4-a699-f487572a2a1e

- Status: 200
- Waktu: 5ms
- Name: user-delete

```json
{
  "ok": true
}

```

## 170. DELETE /api/v1/roles/a12d942c-1142-4532-b8ff-022d2c6e33f4

- Status: 200
- Waktu: 2ms
- Name: role-delete

```json
{
  "ok": true
}

```

## 171. DELETE /api/v1/stores/29b2d856-0e79-46e0-9c8e-a020f1be03ee

- Status: 200
- Waktu: 3ms
- Name: store-delete

```json
{
  "message": "toko berhasil dihapus",
  "ok": "true"
}

```

## 172. GET /api/v1/transactions/movements/0691ea59-0c20-489a-840a-783ae379f4f4

- Status: 404
- Waktu: 0s
- Name: movement-get-tidak-ada-route

```json
404 page not found

```

## 173. GET /api/v1/transactions/trades/14812136-81d1-44d8-b284-7f7bb9bffcc5

- Status: 404
- Waktu: 0s
- Name: trade-get-tidak-ada-route

```json
404 page not found

```

## 174. DELETE /api/v1/invoices/3e5dfe59-f1d4-444b-bdf5-a9ab36198716

- Status: 405
- Waktu: 1ms
- Name: invoice-delete-tidak-ada-route

```json

```

