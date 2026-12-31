-- Realtime channel authorization for user-bound web and mobile topics.
-- This migration is intentionally additive. It is not applied to production by this task.
DO $$
BEGIN
  IF to_regclass('realtime.messages') IS NOT NULL THEN
    DROP POLICY IF EXISTS realtime_web_user_channel_select ON realtime.messages;
    CREATE POLICY realtime_web_user_channel_select
      ON realtime.messages
      FOR SELECT TO authenticated
      USING (
        realtime.topic() ~ '^web:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:[A-Za-z0-9_-]{1,80}:[A-Za-z0-9_-]{1,40}:[0-9]+$'
        AND split_part(realtime.topic(), ':', 2) = (SELECT auth.uid())::text
      );

    DROP POLICY IF EXISTS realtime_mobile_badges_select ON realtime.messages;
    CREATE POLICY realtime_mobile_badges_select
      ON realtime.messages
      FOR SELECT TO authenticated
      USING (
        realtime.topic() ~ '^mobile-badges:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        AND split_part(realtime.topic(), ':', 2) = (SELECT auth.uid())::text
      );

    DROP POLICY IF EXISTS realtime_mobile_chat_select ON realtime.messages;
    CREATE POLICY realtime_mobile_chat_select
      ON realtime.messages
      FOR SELECT TO authenticated
      USING (
        realtime.topic() ~ '^mobile-chat:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        AND public._is_inquiry_participant(
          substring(realtime.topic() FROM 13)::uuid,
          (SELECT auth.uid())
        )
      );

    DROP POLICY IF EXISTS realtime_mobile_order_select ON realtime.messages;
    CREATE POLICY realtime_mobile_order_select
      ON realtime.messages
      FOR SELECT TO authenticated
      USING (
        realtime.topic() ~ '^mobile-order:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        AND public.is_order_owner(
          substring(realtime.topic() FROM 14)::uuid,
          (SELECT auth.uid())
        )
      );
  END IF;
EXCEPTION
  WHEN insufficient_privilege THEN
    RAISE NOTICE 'Lewati policy private user channels karena role migrasi tidak memiliki ownership schema realtime.';
END $$;
