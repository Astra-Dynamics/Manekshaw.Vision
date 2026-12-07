# Security Verification Suite & Post-Migration Health Checks

**Target Environment**: Supabase PostgreSQL Database (`004_lock_down_privileges.sql`)  
**Maintained by**: Team Astra Dynamics  
**Objective**: Non-destructive, copy-paste verification checks to validate function execution privileges, profile RLS isolation, and role immutability.

---

## 1. Audit Current Administrator Accounts
Execute this query in the **Supabase Dashboard → SQL Editor** to review all profiles with administrative status and confirm no unauthorized self-promotions occurred prior to migration 004:

```sql
SELECT 
  id, 
  email, 
  full_name, 
  role, 
  created_at, 
  updated_at 
FROM public.profiles 
WHERE role = 'admin'
ORDER BY created_at ASC;
```

*Expected Result*: Only verified project administrators appear in this result set. If an unexpected user is listed, downgrade their role using:
```sql
UPDATE public.profiles SET role = 'individual' WHERE id = '<UNAUTHORIZED_USER_ID>';
```

---

## 2. Check Execution Privileges on `prune_old_intel`
Verify that `EXECUTE` privileges on both signatures of `public.prune_old_intel` have been completely revoked from `PUBLIC`, `anon`, and `authenticated`, leaving only `service_role` authorized:

```sql
SELECT
  p.proname AS function_name,
  pg_get_function_identity_arguments(p.oid) AS arguments,
  has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can_execute,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can_execute,
  has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_role_can_execute
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' 
  AND p.proname = 'prune_old_intel'
ORDER BY arguments;
```

*Expected Output Table*:

| function_name | arguments | anon_can_execute | authenticated_can_execute | service_role_can_execute |
| :--- | :--- | :---: | :---: | :---: |
| `prune_old_intel` | `""` *(zero arguments)* | `false` | `false` | `true` |
| `prune_old_intel` | `retention_days integer` | `false` | `false` | `true` |

---

## 3. PostgREST RPC Permission Test (Anonymous Role)
Run this curl command against your project endpoint using the public anonymous key and a harmless retention period (`retention_days = 36500`, 100 years, non-destructive):

```bash
curl -i -X POST "https://<YOUR_SUPABASE_PROJECT_REF>.supabase.co/rest/v1/rpc/prune_old_intel" \
  -H "apikey: <YOUR_SUPABASE_ANON_KEY>" \
  -H "Content-Type: application/json" \
  -d '{"retention_days": 36500}'
```

*Expected Output*:
* HTTP Status: **`401 Unauthorized`** or **`403 Forbidden`**
* JSON Response:
  ```json
  {
    "code": "42501",
    "details": null,
    "hint": null,
    "message": "permission denied for function prune_old_intel"
  }
  ```

---

## 4. Test Anonymous Isolation on `public.profiles`
Confirm that anonymous visitors querying the PostgREST `/rest/v1/profiles` endpoint cannot read user records, emails, or roles:

```bash
curl -i -s "https://<YOUR_SUPABASE_PROJECT_REF>.supabase.co/rest/v1/profiles?select=id,email,role" \
  -H "apikey: <YOUR_SUPABASE_ANON_KEY>"
```

*Expected Output*:
* HTTP Status: **`200 OK`** (with RLS active) or **`401 Unauthorized`** (table grant revoked)
* JSON Response Body:
  ```json
  []
  ```
  *(Zero records exposed. Empty array confirms complete anonymous read isolation).*

---

## 5. Test Role Immutability on User Profile Insert
Test that authenticated users cannot self-elevate to `role = 'admin'` when creating their profile.

### Option A: SQL Transaction Simulation (Safe Dry-Run)
Run this test block in the **Supabase Dashboard → SQL Editor**. It creates a mock user context inside a rolling transaction and rolls back automatically:

```sql
BEGIN;

-- 1. Simulate an authenticated user session
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claim.sub" = '11111111-1111-1111-1111-111111111111';

-- 2. Attempt unauthorized self-elevation to admin (MUST FAIL)
DO $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name, role)
  VALUES ('11111111-1111-1111-1111-111111111111', 'operator@example.com', 'Test Operator', 'admin');
  RAISE EXCEPTION 'VULNERABILITY DETECTED: Profile insert allowed role=admin!';
EXCEPTION
  WHEN check_violation OR insufficient_privilege THEN
    RAISE NOTICE 'SUCCESS: Self-elevation to admin on insert was blocked by RLS.';
END $$;

-- 3. Attempt legitimate insert with role='individual' (MUST SUCCEED)
INSERT INTO public.profiles (id, email, full_name, role)
VALUES ('11111111-1111-1111-1111-111111111111', 'operator@example.com', 'Test Operator', 'individual');

-- 4. Verify user can only select their own profile row
DO $$
DECLARE
  v_count INTEGER;
BEGIN
  SELECT count(*) INTO v_count FROM public.profiles;
  IF v_count = 1 THEN
    RAISE NOTICE 'SUCCESS: Authenticated user can only view their own profile.';
  ELSE
    RAISE EXCEPTION 'VULNERABILITY DETECTED: Authenticated user viewed % rows!', v_count;
  END IF;
END $$;

ROLLBACK;
```

*Expected Notice in Query Results*:
```
NOTICE: SUCCESS: Self-elevation to admin on insert was blocked by RLS.
NOTICE: SUCCESS: Authenticated user can only view their own profile.
Query returned successfully (Transaction rolled back).
```

### Option B: PostgREST API Test (With Authenticated User JWT)
```bash
curl -i -X POST "https://<YOUR_SUPABASE_PROJECT_REF>.supabase.co/rest/v1/profiles" \
  -H "apikey: <YOUR_SUPABASE_ANON_KEY>" \
  -H "Authorization: Bearer <USER_BEARER_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"id": "<USER_ID>", "email": "operator@example.com", "role": "admin"}'
```

*Expected Output*:
* HTTP Status: **`400 Bad Request`** or **`403 Forbidden`**
* Error Details: `"new row violates row-level security policy for table \"profiles\""`

---

## 6. Verify `public.is_admin()` Function
Test that the security helper works for checking administrative privileges:

```sql
SELECT
  p.proname AS function_name,
  has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can_execute,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can_execute,
  has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_role_can_execute
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' 
  AND p.proname = 'is_admin';
```

*Expected Output*:
* `anon_can_execute`: `false`
* `authenticated_can_execute`: `true`
* `service_role_can_execute`: `true`
