package payments

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"time"
)

// Razorpay talks to Razorpay's REST API directly (no SDK).
//
// Flow: CreateOrder makes a Razorpay order; the app opens Razorpay Standard Checkout with redirect: true and
// callback_url pointing at /public/payments/razorpay/callback; Razorpay posts the result there and
// VerifyReturn checks it. The webhook (order.paid / payment.captured) confirms the same payment again in case
// the person closed the browser before the redirect. Finalize records it once either way.
type Razorpay struct {
	KeyID         string
	KeySecret     string
	WebhookSecret string
	BaseURL       string // default https://api.razorpay.com/v1; tests point it at a fake server
	Client        *http.Client
}

func (Razorpay) Name() string { return "razorpay" }

func (r Razorpay) base() string {
	if r.BaseURL != "" {
		return r.BaseURL
	}
	return "https://api.razorpay.com/v1"
}

func (r Razorpay) client() *http.Client {
	if r.Client != nil {
		return r.Client
	}
	return &http.Client{Timeout: 15 * time.Second}
}

func (r Razorpay) CreateOrder(ctx context.Context, o Order) (Created, error) {
	receipt := o.Receipt
	if len(receipt) > 40 { // Razorpay's limit
		receipt = receipt[:40]
	}
	body, _ := json.Marshal(map[string]any{
		"amount": o.Amount, "currency": "INR", "receipt": receipt, "notes": o.Notes,
	})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, r.base()+"/orders", bytes.NewReader(body))
	if err != nil {
		return Created{}, err
	}
	req.SetBasicAuth(r.KeyID, r.KeySecret)
	req.Header.Set("Content-Type", "application/json")
	res, err := r.client().Do(req)
	if err != nil {
		return Created{}, fmt.Errorf("razorpay: create order: %w", err)
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(res.Body, 1<<16))
	if res.StatusCode != http.StatusOK {
		return Created{}, fmt.Errorf("razorpay: create order: %s: %s", res.Status, raw)
	}
	var out struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal(raw, &out); err != nil || out.ID == "" {
		return Created{}, fmt.Errorf("razorpay: create order: unexpected answer: %s", raw)
	}
	return Created{ProviderOrderID: out.ID}, nil
}

var ErrBadSignature = errors.New("payment signature doesn't match")

// VerifyReturn checks what Razorpay Checkout posts to callback_url.
//
// Success: razorpay_payment_id, razorpay_order_id, razorpay_signature, where the signature is
// HMAC_SHA256(order_id + "|" + payment_id, key_secret).
// Failure: error[code], error[description] and error[metadata] (JSON with order_id and payment_id). A failure
// is unsigned, so the caller only uses it to show the person what happened; it never blocks a later success.
func (r Razorpay) VerifyReturn(f url.Values) (Result, error) {
	if desc := f.Get("error[description]"); desc != "" || f.Get("error[code]") != "" {
		var meta struct {
			OrderID   string `json:"order_id"`
			PaymentID string `json:"payment_id"`
		}
		_ = json.Unmarshal([]byte(f.Get("error[metadata]")), &meta)
		if desc == "" {
			desc = "The payment didn't go through."
		}
		return Result{ProviderOrderID: meta.OrderID, PaymentID: meta.PaymentID, Failure: desc}, nil
	}
	orderID, paymentID := f.Get("razorpay_order_id"), f.Get("razorpay_payment_id")
	if orderID == "" || paymentID == "" || !signatureOK(r.KeySecret, orderID+"|"+paymentID, f.Get("razorpay_signature")) {
		return Result{ProviderOrderID: orderID}, ErrBadSignature
	}
	return Result{ProviderOrderID: orderID, PaymentID: paymentID, Paid: true}, nil
}

// VerifyWebhook checks X-Razorpay-Signature (HMAC_SHA256 of the raw body with the webhook secret) and reads the
// payment out of order.paid, payment.captured and payment.failed. Other events return an empty Result.
func (r Razorpay) VerifyWebhook(body []byte, h http.Header) (Result, error) {
	if r.WebhookSecret == "" || !signatureOK(r.WebhookSecret, string(body), h.Get("X-Razorpay-Signature")) {
		return Result{}, ErrBadSignature
	}
	var ev struct {
		Event   string `json:"event"`
		Payload struct {
			Payment struct {
				Entity struct {
					ID               string `json:"id"`
					OrderID          string `json:"order_id"`
					Amount           int64  `json:"amount"`
					Status           string `json:"status"`
					ErrorDescription string `json:"error_description"`
				} `json:"entity"`
			} `json:"payment"`
		} `json:"payload"`
	}
	if err := json.Unmarshal(body, &ev); err != nil {
		return Result{}, err
	}
	p := ev.Payload.Payment.Entity
	switch ev.Event {
	case "order.paid", "payment.captured":
		return Result{ProviderOrderID: p.OrderID, PaymentID: p.ID, Amount: p.Amount, Paid: true}, nil
	case "payment.failed":
		desc := p.ErrorDescription
		if desc == "" {
			desc = "The payment didn't go through."
		}
		return Result{ProviderOrderID: p.OrderID, PaymentID: p.ID, Failure: desc}, nil
	}
	return Result{}, nil
}
