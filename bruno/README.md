# API requests (Bruno)

One request per endpoint, grouped by router, imported from the app's OpenAPI schema. Open this folder in [Bruno](https://www.usebruno.com), or run it with the CLI from this folder.

**Login:** sign in on the site as a club admin and copy the `access_token` cookie. Paste it into the secret variable `access_token` (Bruno never writes secret values to these files), or pass it to the CLI.

**Local**, everything that works without Google and Supabase. Needs a club, and one registered student who is not a member of it:

```bash
npx @usebruno/cli run -r --env local --exclude-tags google,supabase --env-var access_token=<cookie>
```

It fills the rest of the ids in as it goes, so run it whole and in order. It changes your local data: it overwrites the logged-in user's student profile and the club's Instagram handle, creates and deletes an event, and logs you out at the end. `supabase` requests upload to whatever bucket `backend/.env` names.

**Production**, public reads only, no login:

```bash
npx @usebruno/cli run -r --env prod --tags public
```

A script in `opencollection.yml` blocks every request that changes data unless `baseUrl` is localhost.

**New endpoint:** import into a temporary folder and copy the new file here. Importing over this folder would lose the ids, bodies and checks.

```bash
npx @usebruno/cli import openapi --source http://localhost:8000/openapi.json --output /tmp/wavc-bruno --collection-name WAVC
```
