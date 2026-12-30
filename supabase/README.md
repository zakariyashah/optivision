# Supabase Setup for OPTIVISION

1. Point `DATABASE_URL` in `.env` to your Supabase PostgreSQL instance (`sslmode=require`).
2. Run `cd backend && alembic upgrade head` to create all normalized ERP tables, foreign keys, constraints, and indexes.
3. Run `supabase/migrations/001_optivision_supabase_schema.sql` in the Supabase SQL Editor to configure the private `optivision-private` Storage bucket, Row Level Security (RLS), and Realtime publications.
