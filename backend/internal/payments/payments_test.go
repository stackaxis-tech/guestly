package payments

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"
)

// Razorpay's documented scheme: hex HMAC-SHA256 of "order_id|payment_id" keyed with the key secret.
// Vector computed independently: printf 'order_IEIaMR65cu6nz3|pay_IH4NVgf4Dreq1l' | openssl dgst -sha256 -hmac 'secret'
const vectorSig = "1bbe1b726ea4f3495bff5f537ff166b64edf40e7d3a20ea822a65d8fb075ca81"

func TestSignMatchesKnownVector(t *testing.T) {
	if got := sign("secret", "order_IEIaMR65cu6nz3|pay_IH4NVgf4Dreq1l"); got != vectorSig {
		t.Fatalf("sign = %s, want %s", got, vectorSig)
	}
}

func TestRazorpayVerifyReturn(t *testing.T) {
	rp := Razorpay{KeySecret: "secret"}
	good := url.Values{
		"razorpay_order_id":   {"order_IEIaMR65cu6nz3"},
		"razorpay_payment_id": {"pay_IH4NVgf4Dreq1l"},
		"razorpay_signature":  {vectorSig},
	}
	res, err := rp.VerifyReturn(good)
	if err != nil || !res.Paid || res.PaymentID != "pay_IH4NVgf4Dreq1l" || res.ProviderOrderID != "order_IEIaMR65cu6nz3" {
		t.Fatalf("good return: %+v %v", res, err)
	}

	for name, mutate := range map[string]func(url.Values){
		"tampered payment": func(v url.Values) { v.Set("razorpay_payment_id", "pay_other") },
		"tampered order":   func(v url.Values) { v.Set("razorpay_order_id", "order_other") },
		"missing sig":      func(v url.Values) { v.Del("razorpay_signature") },
		"wrong sig":        func(v url.Values) { v.Set("razorpay_signature", sign("other", "x")) },
	} {
		v := url.Values{}
		for k, vs := range good {
			v[k] = append([]string(nil), vs...)
		}
		mutate(v)
		if res, err := rp.VerifyReturn(v); err == nil || res.Paid {
			t.Errorf("%s: accepted (%+v)", name, res)
		}
	}
}

func TestRazorpayVerifyReturnFailure(t *testing.T) {
	res, err := Razorpay{KeySecret: "secret"}.VerifyReturn(url.Values{
		"error[code]":        {"BAD_REQUEST_ERROR"},
		"error[description]": {"Payment failed"},
		"error[metadata]":    {`{"payment_id":"pay_1","order_id":"order_1"}`},
	})
	if err != nil || res.Paid || res.Failure != "Payment failed" || res.ProviderOrderID != "order_1" {
		t.Fatalf("failure return: %+v %v", res, err)
	}
}

func TestRazorpayVerifyWebhook(t *testing.T) {
	rp := Razorpay{WebhookSecret: "whsec"}
	body := []byte(`{"event":"payment.captured","payload":{"payment":{"entity":{"id":"pay_9","order_id":"order_9","amount":1199900,"status":"captured"}}}}`)
	h := http.Header{}
	h.Set("X-Razorpay-Signature", sign("whsec", string(body)))
	res, err := rp.VerifyWebhook(body, h)
	if err != nil || !res.Paid || res.Amount != 1199900 || res.ProviderOrderID != "order_9" || res.PaymentID != "pay_9" {
		t.Fatalf("webhook: %+v %v", res, err)
	}

	tampered := []byte(`{"event":"payment.captured","payload":{"payment":{"entity":{"id":"pay_9","order_id":"order_9","amount":100,"status":"captured"}}}}`)
	if _, err := rp.VerifyWebhook(tampered, h); err == nil {
		t.Error("tampered webhook body accepted")
	}
	if _, err := (Razorpay{}).VerifyWebhook(body, h); err == nil {
		t.Error("webhook accepted with no secret configured")
	}

	other := []byte(`{"event":"refund.created","payload":{}}`)
	h.Set("X-Razorpay-Signature", sign("whsec", string(other)))
	if res, err := rp.VerifyWebhook(other, h); err != nil || res.ProviderOrderID != "" {
		t.Errorf("ignored event: %+v %v", res, err)
	}
}

func TestRazorpayCreateOrder(t *testing.T) {
	var got map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		user, pass, _ := r.BasicAuth()
		if r.URL.Path != "/orders" || user != "rzp_test_key" || pass != "secret" {
			http.Error(w, "bad", http.StatusUnauthorized)
			return
		}
		_ = json.NewDecoder(r.Body).Decode(&got)
		_, _ = w.Write([]byte(`{"id":"order_abc","status":"created"}`))
	}))
	defer srv.Close()

	rp := Razorpay{KeyID: "rzp_test_key", KeySecret: "secret", BaseURL: srv.URL}
	c, err := rp.CreateOrder(context.Background(), Order{ID: "o1", Amount: 1199900, Receipt: "0123456789012345678901234567890123456789-too-long"})
	if err != nil || c.ProviderOrderID != "order_abc" {
		t.Fatalf("create: %+v %v", c, err)
	}
	if got["amount"].(float64) != 1199900 || got["currency"] != "INR" || len(got["receipt"].(string)) != 40 {
		t.Errorf("request body: %v", got)
	}

	if _, err := (Razorpay{KeyID: "x", KeySecret: "y", BaseURL: srv.URL}).CreateOrder(context.Background(), Order{Amount: 1}); err == nil {
		t.Error("expected an error on bad credentials")
	}
}

func TestTestGatewaySig(t *testing.T) {
	tg := Test{Secret: "s"}
	if !tg.SigOK("o1", tg.Sig("o1")) || tg.SigOK("o2", tg.Sig("o1")) || tg.SigOK("o1", "") {
		t.Fatal("test gateway signature check is wrong")
	}
}
