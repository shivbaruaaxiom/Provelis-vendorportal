Provelis Vendor Portal
Overview

Part of the Provelis Compass portal layer (formerly branded "Axiom"). The Vendor Portal is a vendor governance and financial control platform designed to manage vendor invoicing, communication, and payment workflows with enterprise-grade accuracy, security, and auditability.

This system replaces fragmented email-based processes with a structured, rule-driven platform integrated with QuickBooks and internal financial workflows.

Core Capabilities
1. Vendor Authentication & Access Control
Secure vendor login with strict data isolation
Role-based access for vendors and Axiom internal users
Server-side enforcement of vendor scoping (no client-side filtering)
2. Ticketing & Communication System (MVP Complete)
Structured Vendor ↔ Axiom communication (no email dependency)
Ticket lifecycle management:
NEW → OPEN → WAITING → RESOLVED → CLOSED
Internal notes (Axiom-only visibility)
Linked context:
invoices
purchase orders
Full audit trail of all interactions

Outcome:
A controlled, auditable communication layer tied directly to financial operations.

3. QuickBooks Integration (Invoice Status – Production Ready)
Architecture
Sync-first model:
QuickBooks Bills + BillPayments → local database
Backend projection → API → frontend
No direct UI-time QuickBooks calls
Features
Real-time vendor invoice status visibility
Supported statuses:
paid
pending
unknown
Strict fail-closed data handling:
unmapped vendors ignored
cross-vendor data blocked
no implicit assumptions
Security
Server-side vendor scoping enforced
No cross-vendor data exposure
Payment linkage cannot expand access scope

Outcome:
Accurate, secure, and test-validated financial visibility for vendors.

4. Backend Architecture
Technology
Backend: FastAPI (Python)
Frontend: Next.js (App Router)
Database: PostgreSQL
Integration: QuickBooks (sandbox → production)
Design Principles
Service-layer architecture for integrations
Backend-driven business logic (no frontend inference)
Strong typing and validation (Pydantic)
Fail-closed error handling for financial integrity
5. Data Model (Key Entities)
qb_bills – QuickBooks vendor bills
qb_bill_payments – payment records
qb_bill_payment_links – bill-to-payment mapping
tickets – vendor communication cases
ticket_messages – threaded conversation logs
6. Testing & Reliability
Automated test coverage for:
vendor isolation
status mapping
QuickBooks sync logic
payment linkage rules
authentication boundaries
Current Status
Completed
Vendor authentication
Axiom admin authentication
Ticketing system (end-to-end)
QuickBooks bill + payment sync
Vendor invoice status API
Backend service-layer refactor
Security enforcement (RLS + server-side scoping)
In Progress
Invoice submission workflow (vendor → portal)
PO / weekly billing alignment
Validation and matching engine
Business rules engine (SOW, rate logic)
Payment release logic (net-45, partial vs full pay)
QuickBooks writeback (vendor bill creation)
Planned Enhancements
Phase 2 – Financial Automation
Structured invoice submission against PO lines
Automated validation and exception detection
Invoice → ticket auto-generation
Vendor performance metrics
Phase 3 – Payment Control
Client-payment-driven release gating
Partial vs full payment policies
Margin tracking per assignment
Phase 4 – Enterprise Scaling
SLA tracking for tickets
Notifications (email / Slack)
Multi-entity / multi-realm QuickBooks support
Design Philosophy

This system is intentionally built with:

Correctness over convenience
Fail-closed behavior over permissive inference
Backend authority over frontend logic
Auditability as a first-class requirement
Strategic Positioning

The Vendor Portal is not just a UI layer.

It is:

A Vendor Governance Platform
A Financial Control System
A Compliance Engine
A foundation for Axiom’s RPO-scale operations
Getting Started

(Update this section with actual setup instructions once environment variables and deployment workflows are finalized.)

Repository Structure
/backend     → FastAPI services and business logic
/frontend    → Next.js application
/db          → database schema and migrations
/docs        → architecture and planning documents
Summary

The Axiom Vendor Portal is a production-capable governance system with foundational components complete and core financial automation in progress.

It is designed to scale from current vendor operations to enterprise RPO-level vendor management and financial control.
