// Package payments lets a hotel pay for its Gustlog plan online.
//
// A Provider is one payment gateway. Razorpay is the real one; Test is a stand-in that behaves like a
// gateway (create an order, send the person to a checkout page, confirm the result) without moving money,
// so the whole flow can be built and tried before any credentials exist. Another gateway (Cashfree,
// PhonePe PG) is one more file implementing Provider.
//
// Whatever the gateway, a confirmed payment goes through Finalize, which records it with
// billing.RecordPayment: the same receipt numbering and plan extension as a payment an admin records.
package payments

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"net/url"
)

// Order is what Gustlog asks a gateway to collect.
type Order struct {
	ID      string // our payment_orders.id
	Amount  int64  // paise
	Receipt string // our reference, shown in the gateway's dashboard
	Notes   map[string]string
}

// Created is the gateway's answer to a new order.
type Created struct {
	ProviderOrderID string
}

// Result is a payment outcome the gateway has vouched for (its signature checked).
type Result struct {
	ProviderOrderID string
	PaymentID       string
	Amount          int64 // paise; 0 when the gateway didn't say
	Paid            bool
	Failure         string // why it failed, in words a person can read
}

// Provider is one payment gateway.
type Provider interface {
	Name() string // "test" | "razorpay"
	CreateOrder(ctx context.Context, o Order) (Created, error)
	// VerifyReturn checks the browser's return from the gateway's checkout (a form POST).
	VerifyReturn(form url.Values) (Result, error)
	// VerifyWebhook checks a server-to-server notification from the gateway.
	VerifyWebhook(body []byte, h http.Header) (Result, error)
}

// sign is hex HMAC-SHA256 of msg, the scheme Razorpay uses for every signature.
func sign(secret, msg string) string {
	m := hmac.New(sha256.New, []byte(secret))
	m.Write([]byte(msg))
	return hex.EncodeToString(m.Sum(nil))
}

// signatureOK compares in constant time.
func signatureOK(secret, msg, got string) bool {
	return got != "" && hmac.Equal([]byte(sign(secret, msg)), []byte(got))
}
