# Space marketplace verification

Listings require an authenticated publisher, explicit terms, price/minor currency (no default currency for a paid listing), cap on distinct buyers and cap on transmitted copies. Existing public non-market snapshots keep their historical access. Free recipients receive their own private library record, editable separately from the unmodified snapshot. Deleting the source offer does not take that snapshot away. Source terms and public publishing nicknames travel through the lineage; they do not certify legal identity or an earlier, off-platform date of creation. Buyer account IDs are never published.

An acquisition cannot inflate distribution rights: each onward transfer spends the seller's remaining quantity. Across all descendant listings the original simultaneously entitled holder limit and total copy limit remain enforced. The seller keeps access to their own private history. Published listing count is not a count of sales. Advisory matching uses up to 16 recently acquired, same-kind, still-public projects; no infringement verdict is inferred from a match or from an alleged off-platform leak. Reports and appeals are private to authorized moderators. Files/links in evidence are not fetched. A free project's republication still carries its origin.

A paid listing is a price preview, **not an active checkout**. No real payment, money transfer, platform fee, payment callback or paid delivery is implemented; do not activate or advertise paid sales based on passing these tests. A later authorized payment integration needs an agreed commission/currency, verified provider event, reconciliation and refund handling.

## Run on a disposable PostgreSQL instance only

Install the repository dependencies. Start a throwaway PostgreSQL cluster on local loopback (for example with `initdb` and `pg_ctl` or via a local test container), create a fresh database named `space_market_qa` with a disposable DB owner able to create roles, and supply **only** the local `SPACE_MARKET_QA_URL`. The test refuses non-local addresses, a different database name, and a pre-existing Space schema. The three public application roles are created inside that isolated cluster. Never supply production credentials.

    SPACE_MARKET_QA_URL=postgres://spaceqa@127.0.0.1:35437/space_market_qa pnpm exec tsx --test tests/space-market-postgres.test.ts
    pnpm exec tsx --test tests/space-server.test.ts

Run from `artifacts/igseek`. Without the local URL the integration test is explicitly skipped (not integration coverage). Native PostgreSQL has been exercised against concurrent requests from separate pool clients; stubs are used only for Firebase ID verification, not SQL. Also run `tests/space-similarity.test.ts` separately. No production data is used.
