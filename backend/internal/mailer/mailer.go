package mailer

import (
	"context"
	"errors"
	"fmt"
	"html"
	"time"

	"github.com/wneessen/go-mail"

	"wheelskopi-backend/internal/config"
)

// ErrNotConfigured dikembalikan bila kredensial SMTP belum diisi.
var ErrNotConfigured = errors.New("SMTP belum dikonfigurasi (isi MAIL_* di .env)")

// Service mengirim email transaksional lewat SMTP.
type Service struct {
	cfg    config.SMTPConfig
	client *mail.Client
}

// New membuat client SMTP. Koneksi baru dibuka saat mengirim email.
func New(cfg config.SMTPConfig) (*Service, error) {
	if !cfg.Enabled() {
		return nil, ErrNotConfigured
	}

	options := []mail.Option{
		mail.WithPort(cfg.Port),
		mail.WithTimeout(15 * time.Second),
		mail.WithTLSPolicy(mail.TLSOpportunistic),
	}

	// Relay lokal seperti Mailpit biasanya tanpa autentikasi.
	if cfg.Username != "" {
		options = append(options,
			mail.WithSMTPAuth(mail.SMTPAuthPlain),
			mail.WithUsername(cfg.Username),
			mail.WithPassword(cfg.Password),
		)
	}

	// Port 465 memakai TLS implisit; port lain memakai STARTTLS.
	if cfg.Port == 465 {
		options = append(options, mail.WithSSL(), mail.WithTLSPolicy(mail.TLSMandatory))
	}

	client, err := mail.NewClient(cfg.Host, options...)

	if err != nil {
		return nil, err
	}

	return &Service{cfg: cfg, client: client}, nil
}

// Send mengirim email HTML + fallback plain text.
func (s *Service) Send(ctx context.Context, to, subject, htmlBody, textBody string) error {
	message := mail.NewMsg()

	if s.cfg.FromName != "" {
		if err := message.FromFormat(s.cfg.FromName, s.cfg.From); err != nil {
			return err
		}
	} else if err := message.From(s.cfg.From); err != nil {
		return err
	}

	if err := message.To(to); err != nil {
		return err
	}

	message.Subject(subject)
	message.SetBodyString(mail.TypeTextPlain, textBody)
	message.AddAlternativeString(mail.TypeTextHTML, htmlBody)

	return s.client.DialAndSendWithContext(ctx, message)
}

// SendOTP mengirim kode OTP ke alamat email tujuan.
func (s *Service) SendOTP(ctx context.Context, to, code string, ttl time.Duration) error {
	subject := "Kode OTP WheelsKopi"
	safeCode := html.EscapeString(code)
	safeTTL := html.EscapeString(ttl.String())

	text := fmt.Sprintf(
		"Kode OTP WheelsKopi Anda: %s\nBerlaku %s. Jangan bagikan kode ini kepada siapa pun.",
		code,
		ttl,
	)

	body := fmt.Sprintf(`<!doctype html>
<html lang="id">
  <body style="margin:0;background:#f5f5f4;font-family:Arial,Helvetica,sans-serif;padding:24px;">
    <table role="presentation" width="100%%" cellpadding="0" cellspacing="0" style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e7e5e4;">
      <tr>
        <td style="background:#d51f2b;padding:20px 24px;color:#ffffff;font-size:18px;font-weight:bold;">
          WheelsKopi
        </td>
      </tr>
      <tr>
        <td style="padding:24px;color:#1c1917;">
          <p style="margin:0 0 8px;font-size:14px;color:#57534e;">Kode verifikasi Anda</p>
          <p style="margin:0 0 16px;font-size:34px;font-weight:bold;letter-spacing:8px;color:#d51f2b;">%s</p>
          <p style="margin:0 0 8px;font-size:14px;line-height:22px;color:#57534e;">
            Kode ini berlaku selama <strong>%s</strong>. Jangan bagikan kode ini kepada siapa pun,
            termasuk staf WheelsKopi.
          </p>
          <p style="margin:16px 0 0;font-size:12px;line-height:20px;color:#a8a29e;">
            Jika Anda tidak meminta kode ini, abaikan email ini.
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`, safeCode, safeTTL)

	return s.Send(ctx, to, subject, body, text)
}

// Endpoint mengembalikan alamat SMTP untuk ditampilkan di banner.
func (s *Service) Endpoint() string {
	return fmt.Sprintf("%s:%d", s.cfg.Host, s.cfg.Port)
}

// From mengembalikan alamat pengirim.
func (s *Service) From() string {
	return s.cfg.From
}
