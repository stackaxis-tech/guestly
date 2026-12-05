package billing

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/guestly/backend/internal/httpx"
)

// Received is money a client paid Gustlog for a property's plan: recorded by an admin, or paid online.
type Received struct {
	Amount     int64
	Mode       string // upi | bank | cash | other | online
	Reference  string // UTR, cheque no., or the gateway's payment id
	PaidOn     time.Time
	Months     int // 0 = the subscription's own period
	Notes      string
	RecordedBy *string // platform admin id; nil for online payments
}

// Recorded is the stored payment: its receipt and the period it paid for.
type Recorded struct {
	ID          string
	ReceiptNo   string
	PublicToken string
	PeriodFrom  time.Time
	PeriodTo    time.Time
	CreatedAt   time.Time
}

// RecordPayment stores a payment, issues the next gapless receipt number, and extends the property's plan.
// It is the one path for money received, whoever records it. Run it inside the caller's transaction.
func RecordPayment(ctx context.Context, tx pgx.Tx, orgID, propertyID string, in Received) (*Recorded, error) {
	var sub Subscription
	err := tx.QueryRow(ctx, `
		SELECT id, plan, amount, period_months, is_trial, starts_on, ends_on, grace_days
		FROM subscriptions WHERE property_id = $1 FOR UPDATE`, propertyID).
		Scan(&sub.ID, &sub.Plan, &sub.Amount, &sub.PeriodMonths, &sub.IsTrial, &sub.StartsOn, &sub.EndsOn, &sub.GraceDays)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, httpx.Conflict("This property has no plan yet. Set up its plan first.")
	}
	if err != nil {
		return nil, err
	}

	if in.Reference != "" {
		var dup bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM client_payments WHERE mode = $1 AND lower(reference) = lower($2) AND voided_at IS NULL)`,
			in.Mode, in.Reference).Scan(&dup); err != nil {
			return nil, err
		}
		if dup {
			return nil, httpx.Invalid(map[string]string{"reference": "A payment with this reference is already recorded."})
		}
	}

	months := in.Months
	if months == 0 {
		months = sub.PeriodMonths
	}
	from, to := sub.ExtendFrom(in.PaidOn, months)

	fy := FinancialYear(in.PaidOn)
	var n int
	if err := tx.QueryRow(ctx, `
		INSERT INTO receipt_counters (financial_year, last_no) VALUES ($1, 1)
		ON CONFLICT (financial_year) DO UPDATE SET last_no = receipt_counters.last_no + 1
		RETURNING last_no`, fy).Scan(&n); err != nil {
		return nil, err
	}

	out := Recorded{ReceiptNo: ReceiptNo(fy, n), PeriodFrom: from, PeriodTo: to}
	if err := tx.QueryRow(ctx, `
		INSERT INTO client_payments (organization_id, property_id, amount, mode, reference, paid_on, receipt_no,
			period_from, period_to, notes, recorded_by, prev_ends_on, prev_is_trial)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id, created_at, public_token`,
		orgID, propertyID, in.Amount, in.Mode, in.Reference, in.PaidOn, out.ReceiptNo, from, to, in.Notes,
		in.RecordedBy, sub.EndsOn, sub.IsTrial).Scan(&out.ID, &out.CreatedAt, &out.PublicToken); err != nil {
		return nil, err
	}
	if _, err := tx.Exec(ctx, `UPDATE subscriptions SET ends_on = $2, is_trial = false, updated_at = now() WHERE id = $1`,
		sub.ID, to); err != nil {
		return nil, err
	}
	return &out, nil
}
