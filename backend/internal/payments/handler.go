package payments

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/guestly/backend/internal/auth"
	"github.com/guestly/backend/internal/billing"
	"github.com/guestly/backend/internal/httpx"
	"github.com/guestly/backend/internal/property"
)

// Handler serves a hotel's own plan payments. Provider is nil when online payment is off.
type Handler struct {
	DB           *pgxpool.Pool
	Provider     Provider
	AppURL       string // the web app, for receipt links and the return after checkout
	PublicAPIURL string // this API as the outside world reaches it, for Razorpay's callback_url
}

// Methods the gateway offers, said the way a hotel owner would.
var methods = map[string]string{
	"test":     "Test mode: no money moves.",
	"razorpay": "UPI, cards and netbanking, through Razorpay.",
}

// Info tells the plan screen whether it can offer "Renew" and for how much.
func (h *Handler) Info(w http.ResponseWriter, r *http.Request) error {
	out := map[string]any{"online": false, "provider": "", "methods": "", "amount": 0, "months": 0}
	var amount int64
	var months int
	err := h.DB.QueryRow(r.Context(), `SELECT amount, period_months FROM subscriptions WHERE property_id = $1`,
		property.ID(r.Context())).Scan(&amount, &months)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	out["amount"], out["months"] = amount, months
	if h.Provider != nil && amount > 0 {
		out["online"], out["provider"], out["methods"] = true, h.Provider.Name(), methods[h.Provider.Name()]
	}
	httpx.JSON(w, http.StatusOK, out)
	return nil
}

// Checkout is what the app needs to send the person to the gateway.
type Checkout struct {
	OrderID  string `json:"orderId"`
	Provider string `json:"provider"`
	// Test gateway: an in-app path to open.
	CheckoutPath string `json:"checkoutPath,omitempty"`
	// Razorpay: the options for Standard Checkout.
	Razorpay *RazorpayOptions `json:"razorpay,omitempty"`
}

type RazorpayOptions struct {
	Key         string            `json:"key"`
	OrderID     string            `json:"order_id"`
	Amount      int64             `json:"amount"`
	Currency    string            `json:"currency"`
	Name        string            `json:"name"`
	Description string            `json:"description"`
	CallbackURL string            `json:"callback_url"`
	Redirect    bool              `json:"redirect"`
	Prefill     map[string]string `json:"prefill"`
}

var errOff = &httpx.Error{Status: http.StatusServiceUnavailable, Code: "payments_off",
	Message: "Online payment isn't set up yet. Contact Gustlog to renew."}

// CreateOrder starts a payment for the property's plan. The amount comes from the plan, never from the request.
func (h *Handler) CreateOrder(w http.ResponseWriter, r *http.Request) error {
	if h.Provider == nil {
		return errOff
	}
	ctx := r.Context()
	pid := property.ID(ctx)
	user := auth.FromContext(ctx)

	var orgID, propName, plan string
	var amount int64
	var months int
	err := h.DB.QueryRow(ctx, `
		SELECT p.organization_id, p.name, s.plan, s.amount, s.period_months
		FROM properties p JOIN subscriptions s ON s.property_id = p.id WHERE p.id = $1`, pid).
		Scan(&orgID, &propName, &plan, &amount, &months)
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.Conflict("This property has no plan yet. Contact Gustlog.")
	}
	if err != nil {
		return err
	}
	if amount <= 0 {
		return httpx.Conflict("Your plan has no price set yet. Contact Gustlog to renew.")
	}

	// Pressing Renew twice shouldn't make two orders: reuse a recent unpaid one for the same amount.
	var id, providerOrderID string
	err = h.DB.QueryRow(ctx, `
		SELECT id, provider_order_id FROM payment_orders
		WHERE property_id = $1 AND provider = $2 AND status = 'created' AND amount = $3 AND months = $4
			AND provider_order_id <> '' AND created_at > now() - interval '30 minutes'
		ORDER BY created_at DESC LIMIT 1`, pid, h.Provider.Name(), amount, months).Scan(&id, &providerOrderID)
	if errors.Is(err, pgx.ErrNoRows) {
		if err := h.DB.QueryRow(ctx, `
			INSERT INTO payment_orders (organization_id, property_id, provider, amount, months, created_by)
			VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`, orgID, pid, h.Provider.Name(), amount, months, user.UserID).Scan(&id); err != nil {
			return err
		}
		created, err := h.Provider.CreateOrder(ctx, Order{ID: id, Amount: amount, Receipt: id,
			Notes: map[string]string{"property": propName, "property_id": pid, "gustlog_order": id}})
		if err != nil {
			slog.Error("payment gateway: create order", "provider", h.Provider.Name(), "err", err)
			_, _ = h.DB.Exec(ctx, `UPDATE payment_orders SET status = 'failed', failure_reason = 'Gateway unreachable' WHERE id = $1`, id)
			return &httpx.Error{Status: http.StatusBadGateway, Code: "gateway_error",
				Message: "We couldn't reach the payment gateway. Try again in a minute."}
		}
		providerOrderID = created.ProviderOrderID
		if _, err := h.DB.Exec(ctx, `UPDATE payment_orders SET provider_order_id = $2 WHERE id = $1`, id, providerOrderID); err != nil {
			return err
		}
	} else if err != nil {
		return err
	}

	out := Checkout{OrderID: id, Provider: h.Provider.Name()}
	switch p := h.Provider.(type) {
	case Test:
		out.CheckoutPath = "/billing/pay/" + id + "?sig=" + p.Sig(id)
	case Razorpay:
		var name, email, phone string
		_ = h.DB.QueryRow(ctx, `SELECT name, email, coalesce(phone, '') FROM users WHERE id::text = $1`, user.UserID).Scan(&name, &email, &phone)
		out.Razorpay = &RazorpayOptions{Key: p.KeyID, OrderID: providerOrderID, Amount: amount, Currency: "INR",
			Name: "Gustlog", Description: planLabel(plan, months) + " for " + propName,
			CallbackURL: strings.TrimRight(h.PublicAPIURL, "/") + "/public/payments/razorpay/callback", Redirect: true,
			Prefill: map[string]string{"name": name, "email": email, "contact": phone}}
	}
	httpx.JSON(w, http.StatusCreated, out)
	return nil
}

func planLabel(plan string, months int) string {
	switch {
	case plan == "annual" || months == 12:
		return "Annual plan"
	case plan == "monthly" || months == 1:
		return "Monthly plan"
	}
	return "Gustlog plan"
}

// OrderView is one payment attempt, for the result page.
type OrderView struct {
	ID            string     `json:"id"`
	Status        string     `json:"status"` // created | paid | failed | expired
	Provider      string     `json:"provider"`
	Amount        int64      `json:"amount"`
	Months        int        `json:"months"`
	PropertyName  string     `json:"propertyName"`
	Plan          string     `json:"plan"`
	FailureReason string     `json:"failureReason"`
	CreatedAt     time.Time  `json:"createdAt"`
	PaidAt        *time.Time `json:"paidAt"`
	ReceiptNo     string     `json:"receiptNo,omitempty"`
	ReceiptURL    string     `json:"receiptUrl,omitempty"`
	PeriodTo      *time.Time `json:"periodTo,omitempty"`
}

func (h *Handler) GetOrder(w http.ResponseWriter, r *http.Request) error {
	v, err := h.order(r.Context(), property.ID(r.Context()), chi.URLParam(r, "orderID"))
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusOK, v)
	return nil
}

func (h *Handler) order(ctx context.Context, propertyID, id string) (*OrderView, error) {
	var v OrderView
	var receiptNo, token *string
	err := h.DB.QueryRow(ctx, `
		SELECT o.id, o.status, o.provider, o.amount, o.months, p.name, s.plan, o.failure_reason, o.created_at, o.paid_at,
			cp.receipt_no, cp.public_token, cp.period_to
		FROM payment_orders o
		JOIN properties p ON p.id = o.property_id
		LEFT JOIN subscriptions s ON s.property_id = o.property_id
		LEFT JOIN client_payments cp ON cp.id = o.client_payment_id
		WHERE o.id::text = $1 AND o.property_id::text = $2`, id, propertyID).
		Scan(&v.ID, &v.Status, &v.Provider, &v.Amount, &v.Months, &v.PropertyName, &v.Plan, &v.FailureReason,
			&v.CreatedAt, &v.PaidAt, &receiptNo, &token, &v.PeriodTo)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, httpx.NotFound("Payment not found.")
	}
	if err != nil {
		return nil, err
	}
	if receiptNo != nil {
		v.ReceiptNo = *receiptNo
	}
	if token != nil {
		v.ReceiptURL = h.receiptURL(*token)
	}
	return &v, nil
}

func (h *Handler) receiptURL(token string) string {
	return strings.TrimRight(h.AppURL, "/") + "/p/" + token
}

// PaymentView is a line in the property's payment history.
type PaymentView struct {
	ID         string    `json:"id"`
	Amount     int64     `json:"amount"`
	Mode       string    `json:"mode"`
	PaidOn     time.Time `json:"paidOn"`
	ReceiptNo  string    `json:"receiptNo"`
	PeriodFrom time.Time `json:"periodFrom"`
	PeriodTo   time.Time `json:"periodTo"`
	Voided     bool      `json:"voided"`
	ReceiptURL string    `json:"receiptUrl"`
}

// ListPayments is the property's own payment history, newest first.
func (h *Handler) ListPayments(w http.ResponseWriter, r *http.Request) error {
	rows, err := h.DB.Query(r.Context(), `
		SELECT id, amount, mode, paid_on, receipt_no, period_from, period_to, voided_at IS NOT NULL, public_token
		FROM client_payments WHERE property_id = $1
		ORDER BY paid_on DESC, created_at DESC LIMIT 50`, property.ID(r.Context()))
	if err != nil {
		return err
	}
	out, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (PaymentView, error) {
		var p PaymentView
		var token string
		err := row.Scan(&p.ID, &p.Amount, &p.Mode, &p.PaidOn, &p.ReceiptNo, &p.PeriodFrom, &p.PeriodTo, &p.Voided, &token)
		p.ReceiptURL = h.receiptURL(token)
		return p, err
	})
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusOK, out)
	return nil
}

// TestComplete finishes a payment on the test gateway: "success" records it, "failure" marks it declined.
func (h *Handler) TestComplete(w http.ResponseWriter, r *http.Request) error {
	t, ok := h.Provider.(Test)
	if !ok {
		return httpx.NotFound("Test payments are off.")
	}
	var in struct {
		Outcome string `json:"outcome"`
		Sig     string `json:"sig"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		return err
	}
	ctx := r.Context()
	id := chi.URLParam(r, "orderID")
	if !t.SigOK(id, in.Sig) {
		return httpx.Forbidden("This payment link isn't valid. Start the payment again.")
	}
	var providerOrderID string
	var amount int64
	if err := h.DB.QueryRow(ctx, `SELECT provider_order_id, amount FROM payment_orders WHERE id::text = $1 AND property_id::text = $2 AND provider = 'test'`,
		id, property.ID(ctx)).Scan(&providerOrderID, &amount); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return httpx.NotFound("Payment not found.")
		}
		return err
	}
	res := Result{ProviderOrderID: providerOrderID, PaymentID: t.PaymentID(), Amount: amount, Paid: in.Outcome == "success"}
	if !res.Paid {
		res.Failure = "The test payment was declined."
	}
	if _, err := h.Apply(ctx, "test", res); err != nil {
		return err
	}
	v, err := h.order(ctx, property.ID(ctx), id)
	if err != nil {
		return err
	}
	httpx.JSON(w, http.StatusOK, v)
	return nil
}

// RazorpayCallback is where Razorpay Checkout sends the browser after paying (redirect: true). It checks the
// signature, records the payment, and sends the person back to the app's result page.
func (h *Handler) RazorpayCallback(w http.ResponseWriter, r *http.Request) error {
	back := strings.TrimRight(h.AppURL, "/") + "/billing/result"
	rp, ok := h.Provider.(Razorpay)
	if !ok || r.ParseForm() != nil {
		http.Redirect(w, r, back+"?error=unavailable", http.StatusSeeOther)
		return nil
	}
	res, err := rp.VerifyReturn(r.PostForm)
	id, _ := h.Apply(r.Context(), "razorpay", res) // a bad signature applies nothing but still finds the order
	q := url.Values{}
	if id != "" {
		q.Set("order", id)
	}
	if err != nil {
		slog.Warn("razorpay callback: signature check failed", "order", res.ProviderOrderID)
		q.Set("error", "verify")
	}
	http.Redirect(w, r, back+"?"+q.Encode(), http.StatusSeeOther)
	return nil
}

// RazorpayWebhook receives Razorpay's server-to-server events. It answers 200 for anything it has handled or
// chooses to ignore, so Razorpay doesn't retry, and 400 for a bad signature.
func (h *Handler) RazorpayWebhook(w http.ResponseWriter, r *http.Request) error {
	rp, ok := h.Provider.(Razorpay)
	if !ok {
		return httpx.NotFound("Online payment is off.")
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, 1<<20))
	if err != nil {
		return httpx.BadRequest("Couldn't read the body.")
	}
	res, err := rp.VerifyWebhook(body, r.Header)
	if err != nil {
		return httpx.BadRequest("Signature doesn't match.")
	}
	if res.ProviderOrderID != "" {
		if _, err := h.Apply(r.Context(), "razorpay", res); err != nil {
			return err
		}
	}
	w.WriteHeader(http.StatusOK)
	return nil
}

// Apply records a gateway result against its order and returns our order id ("" if no order matches).
//
// It is idempotent: the browser return and the webhook can both report the same payment, and only the
// first records money. A failure never overrides a payment already recorded, and a later success still
// counts after an earlier failure (people retry on the same order).
func (h *Handler) Apply(ctx context.Context, provider string, res Result) (string, error) {
	if res.ProviderOrderID == "" {
		return "", nil
	}
	tx, err := h.DB.Begin(ctx)
	if err != nil {
		return "", err
	}
	defer tx.Rollback(ctx)

	var id, orgID, propertyID, status string
	var amount int64
	var months int
	err = tx.QueryRow(ctx, `
		SELECT id, organization_id, property_id, status, amount, months FROM payment_orders
		WHERE provider = $1 AND provider_order_id = $2 FOR UPDATE`, provider, res.ProviderOrderID).
		Scan(&id, &orgID, &propertyID, &status, &amount, &months)
	if errors.Is(err, pgx.ErrNoRows) {
		slog.Warn("payment result for an unknown order", "provider", provider, "order", res.ProviderOrderID)
		return "", nil
	}
	if err != nil {
		return "", err
	}
	if status == "paid" || (!res.Paid && res.Failure == "") {
		return id, nil
	}
	if !res.Paid {
		_, err := tx.Exec(ctx, `UPDATE payment_orders SET status = 'failed', failure_reason = $2 WHERE id = $1`, id, res.Failure)
		if err != nil {
			return id, err
		}
		return id, tx.Commit(ctx)
	}
	if res.Amount != 0 && res.Amount != amount {
		slog.Error("payment amount doesn't match the order", "order", id, "want", amount, "got", res.Amount)
		_, _ = tx.Exec(ctx, `UPDATE payment_orders SET status = 'failed', failure_reason = 'Amount mismatch: contact Gustlog' WHERE id = $1`, id)
		return id, tx.Commit(ctx)
	}

	today := property.Today()
	note := "Paid online (Razorpay)."
	if provider == "test" {
		note = "Test payment: no money moved."
	}
	rec, err := billing.RecordPayment(ctx, tx, orgID, propertyID, billing.Received{
		Amount: amount, Mode: "online", Reference: res.PaymentID, Months: months, Notes: note,
		PaidOn: time.Date(today.Year(), today.Month(), today.Day(), 0, 0, 0, 0, time.UTC),
	})
	if err != nil {
		return id, err
	}
	if _, err := tx.Exec(ctx, `
		UPDATE payment_orders SET status = 'paid', provider_payment_id = $2, client_payment_id = $3, paid_at = now(), failure_reason = ''
		WHERE id = $1`, id, res.PaymentID, rec.ID); err != nil {
		return id, err
	}
	if err := tx.Commit(ctx); err != nil {
		return id, err
	}
	slog.Info("plan paid online", "provider", provider, "order", id, "property", propertyID, "receipt", rec.ReceiptNo,
		"until", rec.PeriodTo.Format("2006-01-02"))
	return id, nil
}
