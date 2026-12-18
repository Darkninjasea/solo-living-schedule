# Seeders

Intentionally empty in Phase 1.

The specification forbids showing fabricated statistics as real data, so nothing here inserts sample
records into a real database. The owner account is created through the app's first-run setup.

Later phases may add **reference data** seeders, such as the built-in expense categories, payment
methods (Cash, GCash, Maya, …) and a starter food database. Each one must be idempotent (safe to run
twice) and must never create user activity such as transactions, logs or readings.
