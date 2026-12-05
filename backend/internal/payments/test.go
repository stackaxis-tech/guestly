package payments

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"net/http"
	"net/url"
)

// Test is a gateway that moves no money. Its checkout is a page inside Gustlog (/billing/pay/:orderId) with
// "Pay" and "Simulate a failed payment". It must never run in production: server.New refuses it there.
type Test struct {
	Secret string // signs checkout links, so a payment can't be completed by guessing an order id
}

func (Test) Name() string { return "test" }

func (t Test) CreateOrder(_ context.Context, o Order) (Created, error) {
	return Created{ProviderOrderID: "test_" + o.ID}, nil
}

// Sig is the token carried in the test checkout link and sent back to complete it.
func (t Test) Sig(orderID string) string { return sign(t.Secret, "test-checkout|"+orderID) }

func (t Test) SigOK(orderID, got string) bool {
	return signatureOK(t.Secret, "test-checkout|"+orderID, got)
}

// PaymentID makes a gateway-style payment id for a test payment.
func (Test) PaymentID() string {
	b := make([]byte, 7)
	_, _ = rand.Read(b)
	return "test_pay_" + hex.EncodeToString(b)
}

var errNotUsed = errors.New("the test gateway completes payments through its own page")

func (Test) VerifyReturn(url.Values) (Result, error)           { return Result{}, errNotUsed }
func (Test) VerifyWebhook([]byte, http.Header) (Result, error) { return Result{}, errNotUsed }
