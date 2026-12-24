# Moving off Supabase

Runbook for moving the portal's database onto the Coolify server and its files
to Cloudflare R2. Supabase does nothing else for the portal: sign-in is
NextAuth, and live updates are the portal's own.

Files and the database move separately, files first. Either can go back on its
own, and nothing is deleted from Supabase until the last step.

| Step | The portal | To go back |
|---|---|---|
| 1. Get ready | Stays up | Nothing to undo |
| 2. Rehearse | Stays up | Nothing to undo |
| 3. Move the files | Stays up | Set `STORAGE_PROVIDER` back |
| 4. Move the database | Down while it copies | Put the old `DATABASE_URL` back, until it reopens |
| 5. Rewrite file addresses | Stays up | Run the same script in reverse |
| 6. Close Supabase | Stays up | None: do this last |

The scripts are in `web/scripts/move-off-supabase/`. Run them on the server, so
volunteers' details never leave it. Put connection strings and keys in a file
only you can read (`umask 077`), not on the command line, and delete it and the
database copy afterwards.

## What lives where

| Supabase bucket | Holds | On R2 |
|---|---|---|
| `resource-hub` | Resources, announcement images, van photos | `S3_BUCKET`, in `resource-hub/` |
| `profile-photos` | Volunteers' photos | `S3_BUCKET`, in `profile-photos/` |
| `van-odometer` | Odometer photos | `S3_BUCKET`, in `van-odometer/` |
| `year-in-review` (private) | Everybody Eats, Served videos | `S3_PRIVATE_BUCKET`, in `year-in-review/` |

File names stay the same, so only the start of each saved address changes. The
portal recognises both addresses, whichever storage is in use.

The database is plain Postgres with one extension, `pg_trgm` (people search).

## 1. Get ready

**The server**

- Free some disk first. You need room for the database twice over, plus the
  local backups. `docker system df` shows what old images hold.
- Check memory with a video rendering, which is the portal's heaviest moment.

**Postgres** (Coolify → New → PostgreSQL)

- Use the same major version as Supabase (`select version();`), so a copy can
  still go back. Change the image from the default to the plain one, such as
  `postgres:17`, not `-alpine`: Alpine sorts names differently.
- Put it on the same destination network as the portal. Leave "Make it publicly
  available" off, and don't set a time zone: it must stay on UTC, like Supabase.

**Backups**, before there is anything to lose

- Make a private R2 bucket just for backups, with its own key, and add it in
  Coolify as S3 storage.
- Schedule the database's backup every 6 hours (`0 */6 * * *`) to that bucket,
  keeping 14 days there and 2 on the server.
- A backup only counts once it has been restored: step 2 does that.

**R2**

- Make two buckets with the Oceania location hint: one public, one private.
- Connect a custom domain to the public one. Its zone has to be in the same
  Cloudflare account as the bucket. Leave `r2.dev` off for both, and never
  connect a domain to the private one.
- Make an API token with Object Read & Write on those two buckets only.

**GitHub**

- Add the variable `NEXT_PUBLIC_STORAGE_URL` with the public bucket's domain,
  then run the Docker Image workflow. It's built into the app, so the switch
  won't work without a new image. On its own it changes nothing.

## 2. Rehearse

Everything here uses copies. The portal keeps using Supabase.

**The database.** In a new folder on the server, with the scripts copied in and
a `move.env` holding `SOURCE_DATABASE_URL` and `TARGET_DATABASE_URL`:

```bash
docker run --rm --network coolify --env-file move.env \
  -v "$PWD:/move" -w /move postgres:17 bash copy-database.sh
```

- The source is Supabase's **session** pooler on port 5432, without
  `?pgbouncer=true`, which these tools don't understand.
- The target is Coolify's internal address for the new database.
- Use the image for whichever server is newer. An older `pg_dump` refuses.
- The script reads Supabase and never writes to it. It stops if the target has
  tables, unless `REPLACE_TARGET=yes`, and it compares every table's row count.
- Note how long it took. That, plus a few minutes, is the downtime in step 4.

**The files.** Copy the way step 3 does, then open a few on the new domain.

**The portal.** Start a second Coolify app from the same image, on a staging
address, with the new `DATABASE_URL`, the R2 settings and
`RUN_MIGRATIONS_ON_START=true`. Real people are in that copy, so make sure it
can't contact them before it starts:

- Empty the phones table in the copy: `delete from "PushToken";`. Push
  notifications need no key, so this is what stops them.
- Set `CAMPAIGN_MONITOR_API_KEY` to a made-up value. Left out,
  parts of the portal won't load; a wrong one makes every email fail.
- Use a different `CRON_SECRET`, add no scheduled tasks, and leave out
  `STRIPE_SECRET_KEY`.

Try signing in with a password, a shift signup, people search, a photo upload, a
resource upload and a Served video. Files it adds or deletes are only the copies
on R2, and step 3 copies them again.

**The backup.** Run one from Coolify, then restore the copy from R2 into a
throwaway database and check a few row counts.

Then delete the staging app and the throwaway database.

## 3. Move the files

No downtime. Uploads made part-way through are caught by the second copy.

1. Pause any Served batch at `/admin/year-in-review`.
2. Make an access key in Supabase → Storage → S3 Configuration, fill in the
   settings listed at the top of `copy-files.sh`, and run:

   ```bash
   ./copy-files.sh copy && ./copy-files.sh check
   ```

3. In Coolify, set the five `S3_*` settings and `STORAGE_PROVIDER=r2`, then
   redeploy.
4. Copy and check again.
5. Upload a profile photo and a resource, watch a Served video, and open some
   older photos. Older ones still load from Supabase until step 5.

**To go back:** set `STORAGE_PROVIDER=supabase` and redeploy. The same image works
both ways, because both storage addresses are built into it. Photos uploaded
meanwhile keep loading from R2, so leave the bucket there. Videos made meanwhile
are rendered again when someone asks.

## 4. Move the database

Pick a quiet time, away from a service. The portal and the app are down
throughout.

1. Take a fresh copy the easy way too: Supabase → Database → Backups should
   show one from today.
2. Stop the portal in Coolify. This also stops its scheduled tasks.
3. Run `copy-database.sh` as in the rehearsal, with `REPLACE_TARGET=yes`. Go on
   only if it ends with "Everything matches".
4. In Coolify, set `DATABASE_URL` to the internal address, remove `DIRECT_URL`
   and set `RUN_MIGRATIONS_ON_START=true`.
5. In GitHub, delete the `PROD_DIRECT_URL` secret. Otherwise the next merge
   migrates the old database instead.
6. Start the portal. The log should say "No pending migrations to apply".
7. Sign in, sign up for a shift and cancel it, and open the admin dashboard.
8. Run a backup and see it arrive in R2.

From now on the container brings the database up to date as it starts, before it
answers its health check. It has about three minutes for that. A migration that
needs longer gets the new container stopped, so give that one a longer
`--start-period` in the `Dockerfile` first.

**To go back before step 6:** put `DATABASE_URL`, `DIRECT_URL` and
`PROD_DIRECT_URL` back, take `RUN_MIGRATIONS_ON_START` out and start the portal.
Nothing is lost.

**After step 6**, new signups exist only in the new database. Going back then
means stopping the portal and copying it to Supabase the other way, by hand,
because `copy-database.sh` refuses to write to Supabase. Fixing the problem
where it is will nearly always be quicker.

## 5. Rewrite the saved file addresses

Give steps 3 and 4 a few quiet days first. Run a backup, then count what would
change:

```bash
psql "$DATABASE_URL" -v old=https://<project>.supabase.co \
  -v new=https://<files domain> -f rewrite-file-urls.sql
```

Add `-v apply=yes` to change it, then count again: every "Rows" should be 0. It
looks through every text and JSON column, so announcements and saved snapshots
are covered. "Rows with other Supabase addresses" are ones it doesn't recognise,
and need a look before step 6.

Served videos store the photo address they were made with, so people with an
uploaded photo get theirs rendered again the next time it's opened.

**To go back:** swap `old` and `new` and add `-v reverse=yes -v apply=yes`.

## 6. Close Supabase

After two good weeks:

1. Run `./copy-files.sh check` once more, and count addresses once more.
2. Reset the database password and make the three public buckets private, then
   wait a few days. If anything still depends on Supabase, this is when it
   shows, and both can be undone. (Projects on a paid plan can't be paused.)
3. Keep one last database backup somewhere separate, then delete the project
   and cancel the plan.
4. Remove the Supabase settings from Coolify and GitHub, and the Supabase half
   of `object-store.server.ts`, `supabase.ts` and these scripts from the code.
