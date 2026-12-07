-- +goose NO TRANSACTION
-- +goose Up
ALTER TYPE plan_kind ADD VALUE IF NOT EXISTS 'half_yearly';

-- +goose Down
-- Postgres enum values cannot be removed in-place without recreating the type.
