# ElectroMart GST Compliance Runbook (Phase 132)

This runbook documents the canonical GST pricing snapshot, invoice reconciliation,
tax invoice numbering and Indian GST compliance workflow for ElectroMart
Retail Pvt. Ltd. (`electromart.in`). All amounts are in Indian Rupees (INR, `₹`)
and stored as integer paise inside the frozen snapshot.

## 1. Canonical Pricing Snapshot (`schemaVersion`, `taxPolicyVersion`, `snapshotHash`)

Every new order freezes a deterministic pricing snapshot at order creation
using the pure engine in `backend/src/lib/orderPricingSnapshot.js`:

- `schemaVersion`: snapshot schema identifier (`132.1`).
- `taxPolicyVersion`: GST rate and classification policy version (`GST-IN-2026.1`).
- `currency`: `INR`.
- Per line: `hsnCode` / SAC (protection plans use SAC `998714`), HSN/GST rate,
  gross value, coupon allocation, post-tax discount allocation, taxable value,
  CGST/SGST/IGST split and line total in paise.
- Explicit discount classification: product coupon, shipping-only coupon,
  loyalty points, ElectroMart Coins and exchange bonus.
- Shipping (`basePaise`, `expressFeePaise`, `couponDiscountPaise`, `netPaise`),
  protection plan totals and grand total in paise.
- `snapshotHash`: SHA-256 over the canonical JSON of the snapshot (excluding
  `snapshotHash` itself). Any tampering fails hash verification with
  `409 INVOICE_SNAPSHOT_HASH_MISMATCH`.

Accounting invariant enforced in paise for every snapshot:

```
sum(line.taxableValuePaise) + shipping.netPaise + totals.gstPaise === totals.grandTotalPaise
```

Product coupons reduce the GST base proportionally across item lines. Shipping
coupons reduce only net shipping and never reduce taxable value or GST. Loyalty,
ElectroMart Coins and exchange discounts are post-tax discounts and are
allocated proportionally across line taxable values without reducing GST.
Intra-state supply (seller state Delhi, place of supply Delhi) splits each
line's GST into CGST (`ceil(tax/2)`) and SGST (`tax - CGST`); inter-state
supply charges IGST.

The legacy deterministic fallback path stays available for historical orders
without a frozen snapshot. It preserves the original pinned legacy invoice
figures and emits explicit `reconciliation` metadata (`source:
"legacy_fallback"`, drift flag and mismatches). Backfill is deterministic and
dry-run by default (`planPricingSnapshotBackfill` / `backfillPricingSnapshots`).

## 2. Invoice Numbering Series

- GST tax invoices use the immutable series `INV-<orderId>`.
- Original invoices expose `invoiceNumber`, `id`, `issuedAt` and due date (Net
  7 days) and are reproducible from the frozen snapshot at any time.
- Cancellations/refunds never rewrite or delete the original invoice number or
  frozen snapshot.

## 3. HSN Summary

- Mobile/smartphone lines: HSN `8517` (or catalog HSN when present).
- Laptop/computer/tablet lines: HSN `8471`.
- Catalog lines use their resolved `hsnCode` (e.g. `84713010`, `85076000`,
  `85287200`).
- Protection plans use SAC `998714` and are reported as an explicit invoice line
  and `protectionPlans` snapshot block.

## 4. Place of Supply

Place of supply is resolved from explicit `placeOfSupply`, buyer billing/shipping
address state or the seller state fallback (Delhi, state code `07`). The
snapshot stores `placeOfSupply`, `placeOfSupplyCode`, `sellerState` and
`taxType` (`CGST_SGST` for intra-state, `IGST` for inter-state).

## 5. Buyer GSTIN Validation

B2B buyer GSTINs are normalized to upper case and validated against the 15-character
Indian GSTIN format (`^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$`). The
snapshot records `buyerGstin` and `buyerGstinValid`; invoices print `URP` when
the buyer is unregistered.

## 6. GSTR-1 and GSTR-3B Exports

- **GSTR-1:** outward supply details are derived from frozen snapshots (invoice
  number, invoice date, place of supply, buyer GSTIN, HSN summary, taxable
  value, CGST/SGST/IGST and grand total). Credit notes from refunds report
  against the original invoice number and snapshot hash.
- **GSTR-3B:** summary tax liability is read from the snapshot totals
  (`cgstPaise`, `sgstPaise`, `igstPaise`, `gstPaise`) and reconciled against
  declared order fields; drift is flagged as `reconciliation.driftDetected` and
  can be rejected with `409 INVOICE_DRIFT_DETECTED` (`rejectDrift`).

## 7. Credit Notes

- `buildGstCreditNote` and `ensureRefundCreditNote` create immutable GST credit
  notes (`CN-<orderId>-<caseId|refundId|FULL>`) referencing
  `originalInvoiceNumber`, `originalSnapshotHash`, `schemaVersion` and
  `taxPolicyVersion`.
- Full credit notes mirror snapshot taxable value, shipping and GST splits;
  partial credit notes allocate refund amount across taxable value and GST
  (`taxableValuePaise + gstPaise === totalPaise`) with matching CGST/SGST/IGST.
- Credit notes are idempotent by `caseId` / `refundId` (`settlementId`) and are
  stored in both `db.creditNotes` and `order.creditNotes` without mutating the
  original invoice or snapshot.

## 8. 8-year retention

GST invoices, credit notes, frozen pricing snapshots and reconciliation records
(including `schemaVersion`, `taxPolicyVersion` and `snapshotHash`) must be
retained for at least **8-year retention** (8 years from the end of the
financial year of the transaction), covering backups and audit exports. Never
purge or rewrite frozen snapshots during retention.

## 9. Verification

Run the focused contract and full release gates before deployment:

```bash
node --test backend/tests/phase132-gst-invoice-reconciliation.test.js
node scratch/run_all_tests.js
npm --prefix backend run test:unit
npm --prefix backend run security:audit
node scratch/test-brand-safety-and-legal-compliance.js
```
