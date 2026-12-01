-- Retain all failed runs and the last seven days of successful application jobs.
-- This job only removes successful operational logs, never user content.
select cron.schedule('job_run-details-cleanup','0 3 * * *',$cleanup$
delete from cron.job_run_details r using cron.job j
where r.jobid=j.jobid
and j.jobname in ('vatra-post-media-cleanup','vatra-publish-scheduled-feed','job_run-details-cleanup')
and r.status='succeeded' and r.end_time<now()-interval '7 days';
$cleanup$);
