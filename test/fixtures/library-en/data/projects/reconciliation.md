---
type: project
name: Reconciliation rewrite
experience: acme
role: Tech lead
start: 2022-02
end: 2022-11
tech: [Go, Kafka]
tags: [payments]
visibility: public-ok
updated: 2026-01-10
---

# Reconciliation rewrite

## Summary
<!-- One sentence: what the project is and what problem it solves. -->
Rebuilt daily payment reconciliation on a Kafka pipeline.

## Background and problem
<!-- private: client name -->
The client was Example Bank.
<!-- /private -->
Nightly batch jobs kept missing their window.

> [!mentor] M-20260111-02 · question · pending · Alex
> Reason: how long did the old batch take?

## Results

### Result: Faster close {#r-close}
Reconciliation finished hours earlier.
