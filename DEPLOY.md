# Deploying to Render

1. Push this folder to a GitHub repository.
2. In Render choose **New > Blueprint** and pick the repository. `render.yaml` and the `Dockerfile` do the rest (the image installs `git`, which the analysis needs).
3. When asked, set `PUBLIC_URL` to your Render address, for example `https://code-archaeologist.onrender.com` (no trailing slash).
4. Optional but recommended: set `GITHUB_API_TOKEN` to a fine-grained token with no permissions. It lifts the GitHub API limit for repository details from 60 to 5,000 requests an hour.

## Turning on "GitHub account" sign-in

1. GitHub > Settings > Developer settings > OAuth Apps > **New OAuth App**.
2. Homepage URL: your `PUBLIC_URL`. Authorization callback URL: `PUBLIC_URL/api/auth/github/callback`.
3. Copy the client id and generate a secret, then set `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` in Render and redeploy.

Public sign-in asks only for `read:user`. Private repositories are opt-in and request the broader `repo` scope, because GitHub offers no read-only code scope for OAuth apps. For a production service, a GitHub App with read-only "Contents" permission is the safer design.

## Free tier notes

The free instance sleeps when idle, has limited memory, and has no persistent disk. Reports and sessions live in memory for two hours and clear on restart, and repositories are cloned to a temporary folder and deleted straight after analysis. Large repositories may be slow or hit memory limits; `MAX_REPO_KB` rejects anything over about 400 MB.
