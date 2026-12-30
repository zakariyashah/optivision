# Test Report (`docs/TEST_REPORT.md`)

- **Backend Unit & E2E (`pytest -v`)**: **7 passed**, 1 skipped (`test_supabase_postgres_live_roundtrip_rollback` skipped under `conftest.py` SQLite isolation).
  - `test_owner_login_and_rbac_enforcement`: PASSED
  - `test_automations_backup_and_all_15_reports`: PASSED
  - `test_decimal_gst_intra_vs_inter_state`: PASSED
  - `test_duplicate_payment_prevention_and_invoice_cancellation`: PASSED
  - `test_prevent_negative_stock_and_duplicate_grn`: PASSED
  - `test_complete_19_step_optical_store_e2e_workflow`: PASSED
  - `test_prescription_validation_versioning_and_pdf`: PASSED
- **Live Supabase PostgreSQL Roundtrip**: `INSERT` + `SELECT` + `ROLLBACK` on `public.customers` in `avewyjvdicedsttjdquy` → **PASSED** (`LIVE_SUPABASE_ROUNDTRIP: Test Verification`).
- **Frontend Build (`npm run build`)**: `tsc --noEmit && vite build` → **PASSED**.
- **Frontend Tests (`npm test`)**: `vitest run` → **4 passed (4)**.
