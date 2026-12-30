# rwanda-past-papers
Scholarships, Jobs, Past Papers and Educational Opportunities in Rwanda and abroad.

## Admin session revocation

Before deploying code that uses immediate logout revocation, apply the additive
D1 migration once:

```sh
npx wrangler d1 execute rpp-database --remote --file=migrations/0001_admin_sessions.sql
```

The migration creates only the `admin_sessions` table and its expiry index.
It does not alter existing tables or records. Successful logins register a
random session nonce; logout deletes that nonce, and protected requests reject
sessions whose nonce is no longer present.
