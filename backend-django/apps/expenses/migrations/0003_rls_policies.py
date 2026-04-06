"""
RLS (Row Level Security) Policies for Pangcah Accounting System.

This migration enables RLS on all application tables and creates
security policies for member, elder, and admin access patterns.

WARNING: This migration uses raw SQL and is PostgreSQL-specific.
         It is NOT reversible — to undo, you must manually DROP each policy.
"""
from django.db import migrations


FORWARD_SQL = """
-- ============================================================
-- 1. Enable RLS on application tables
-- ============================================================
ALTER TABLE expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE expense_splits ENABLE ROW LEVEL SECURITY;
ALTER TABLE events ENABLE ROW LEVEL SECURITY;
ALTER TABLE activity_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE activity_logs ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners
ALTER TABLE expenses FORCE ROW LEVEL SECURITY;
ALTER TABLE expense_splits FORCE ROW LEVEL SECURITY;
ALTER TABLE events FORCE ROW LEVEL SECURITY;
ALTER TABLE activity_participants FORCE ROW LEVEL SECURITY;
ALTER TABLE activity_logs FORCE ROW LEVEL SECURITY;

-- ============================================================
-- 2. Helper functions
-- ============================================================
CREATE OR REPLACE FUNCTION pangcah_current_user_id()
RETURNS INTEGER AS $$
  SELECT COALESCE(
    current_setting('pangcah.current_user_id', true)::integer,
    0
  );
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION pangcah_current_user_role()
RETURNS TEXT AS $$
  SELECT COALESCE(
    current_setting('pangcah.current_user_role', true),
    'USER'
  );
$$ LANGUAGE sql STABLE;

-- ============================================================
-- 3. Expense policies
-- ============================================================
CREATE POLICY member_own_expenses_only ON expenses
  FOR SELECT
  USING (
    user_id = pangcah_current_user_id()
    OR event_id IN (
      SELECT activity_id FROM activity_participants
      WHERE user_id = pangcah_current_user_id() AND is_active = true
    )
    OR pangcah_current_user_role() = 'ADMIN'
  );

CREATE POLICY member_insert_own_expenses ON expenses
  FOR INSERT
  WITH CHECK (
    user_id = pangcah_current_user_id()
    OR pangcah_current_user_role() = 'ADMIN'
  );

CREATE POLICY member_update_own_expenses ON expenses
  FOR UPDATE
  USING (
    (
      user_id = pangcah_current_user_id()
      AND (
        event_id IS NULL
        OR event_id NOT IN (SELECT id FROM events WHERE is_locked = true)
      )
    )
    OR pangcah_current_user_role() = 'ADMIN'
  );

-- ============================================================
-- 4. Expense Split policies
-- ============================================================
CREATE POLICY member_view_splits ON expense_splits
  FOR SELECT
  USING (
    participant_id = pangcah_current_user_id()
    OR expense_id IN (
      SELECT id FROM expenses WHERE user_id = pangcah_current_user_id()
    )
    OR pangcah_current_user_role() = 'ADMIN'
  );

-- ============================================================
-- 5. Admin full access
-- ============================================================
CREATE POLICY admin_full_access_expenses ON expenses
  FOR ALL USING (pangcah_current_user_role() = 'ADMIN')
  WITH CHECK (pangcah_current_user_role() = 'ADMIN');

CREATE POLICY admin_full_access_events ON events
  FOR ALL USING (pangcah_current_user_role() = 'ADMIN')
  WITH CHECK (pangcah_current_user_role() = 'ADMIN');

CREATE POLICY admin_full_access_splits ON expense_splits
  FOR ALL USING (pangcah_current_user_role() = 'ADMIN')
  WITH CHECK (pangcah_current_user_role() = 'ADMIN');

CREATE POLICY admin_full_access_participants ON activity_participants
  FOR ALL USING (pangcah_current_user_role() = 'ADMIN')
  WITH CHECK (pangcah_current_user_role() = 'ADMIN');

CREATE POLICY admin_full_access_logs ON activity_logs
  FOR ALL USING (pangcah_current_user_role() = 'ADMIN')
  WITH CHECK (pangcah_current_user_role() = 'ADMIN');

-- ============================================================
-- 6. Event policies
-- ============================================================
CREATE POLICY event_participant_view ON events
  FOR SELECT
  USING (
    id IN (
      SELECT activity_id FROM activity_participants
      WHERE user_id = pangcah_current_user_id() AND is_active = true
    )
    OR created_by_id = pangcah_current_user_id()
    OR pangcah_current_user_role() = 'ADMIN'
  );

CREATE POLICY event_manager_modify ON events
  FOR UPDATE
  USING (
    id IN (
      SELECT event_id FROM events_event_managers
      WHERE user_id = pangcah_current_user_id()
    )
    OR pangcah_current_user_role() = 'ADMIN'
  );

-- ============================================================
-- 7. Activity Log policies (read-only for participants)
-- ============================================================
CREATE POLICY logs_participant_view ON activity_logs
  FOR SELECT
  USING (
    activity_id IN (
      SELECT activity_id FROM activity_participants
      WHERE user_id = pangcah_current_user_id() AND is_active = true
    )
    OR pangcah_current_user_role() = 'ADMIN'
  );
"""

REVERSE_SQL = """
-- Drop all policies
DROP POLICY IF EXISTS member_own_expenses_only ON expenses;
DROP POLICY IF EXISTS member_insert_own_expenses ON expenses;
DROP POLICY IF EXISTS member_update_own_expenses ON expenses;
DROP POLICY IF EXISTS member_view_splits ON expense_splits;
DROP POLICY IF EXISTS admin_full_access_expenses ON expenses;
DROP POLICY IF EXISTS admin_full_access_events ON events;
DROP POLICY IF EXISTS admin_full_access_splits ON expense_splits;
DROP POLICY IF EXISTS admin_full_access_participants ON activity_participants;
DROP POLICY IF EXISTS admin_full_access_logs ON activity_logs;
DROP POLICY IF EXISTS event_participant_view ON events;
DROP POLICY IF EXISTS event_manager_modify ON events;
DROP POLICY IF EXISTS logs_participant_view ON activity_logs;

-- Disable RLS
ALTER TABLE expenses DISABLE ROW LEVEL SECURITY;
ALTER TABLE expense_splits DISABLE ROW LEVEL SECURITY;
ALTER TABLE events DISABLE ROW LEVEL SECURITY;
ALTER TABLE activity_participants DISABLE ROW LEVEL SECURITY;
ALTER TABLE activity_logs DISABLE ROW LEVEL SECURITY;

-- Drop helper functions
DROP FUNCTION IF EXISTS pangcah_current_user_id();
DROP FUNCTION IF EXISTS pangcah_current_user_role();
"""


class Migration(migrations.Migration):

    dependencies = [
        ('expenses', '0002_expensesplit'),
    ]

    operations = [
        migrations.RunSQL(
            sql=FORWARD_SQL,
            reverse_sql=REVERSE_SQL,
        ),
    ]
