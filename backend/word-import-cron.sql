create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule(jobid)
from cron.job
where jobname = 'lexi-word-import-worker';

select cron.schedule(
  'lexi-word-import-worker',
  '* * * * *',
  $$
  select net.http_post(
    url := 'https://nsbnptuhyltjidjibdvv.supabase.co/functions/v1/word-import-worker',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-lexi-worker-token', (select secret from private.word_import_worker_secret where singleton)
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  ) as request_id;
  $$
);
