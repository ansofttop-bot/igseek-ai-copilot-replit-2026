---
name: data-analysis
description: Evidence-led descriptive statistics, growth rates, comparable tables, correlation checks and reproducible analysis.
source: IGseek core skill (MIT)
license: MIT
---

# Data Analysis

- Establish the observation unit, geography, date range, definition, source and units for every series. Distinguish registrations from sales, BEV from PHEV, and EU from broader Europe. Compare identical periods and scopes; never silently merge conflicting definitions.
- Keep an auditable data table with source URL, date, exact original value and unit. Mark missing values NA rather than interpreting them as zero. Check totals, duplicates, coverage and revised releases. State which values were independently verified versus reported by a single source.
- Calculate growth as (current/prior - 1) × 100, percentage-point differences as current share minus prior share, and CAGR as (end/start)^(1/periods) - 1; where denominators are zero or missing, return NA. Distinguish unweighted average rates from aggregate weighted growth. Include the denominator, period, units, and precision.
- Check correlations only for aligned numeric observations with at least three complete, finite pairs and variation in both series. Report sample size, measure (Pearson or justified alternative), missing-data treatment, and limitations; correlation is not causation. Avoid certainty from small or biased samples.
- Use actual deterministic calculation or an isolated terminal for nontrivial numeric work if available; check tool receipts, sample counts, units, and output. Do not invent a statistic, source, table, filename, or success when a tool fails. If a number cannot be computed reliably, state why and retain the evidence collected.
- For a requested analytical package, make the CSV well formed, use locale-neutral numeric fields and a source column, and check exported spreadsheet/archive files before delivery. Do not save raw private data or notify external services without the user's request; a final notification is not a substitute for verified artifacts.
