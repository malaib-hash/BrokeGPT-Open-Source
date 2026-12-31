# BrokeGPT

**Personal finance OS — deterministic, manual, private by design.** [Español](README.es.md)

BrokeGPT helps you see what is available to spend, after card liabilities, obligations and reimbursements. It includes Today, Caps, Adjustments, Accounts, Budget and Simulate. The compact retro interface works on desktop and mobile. No bank connection, database subscription, Google Sheets, or AI at runtime. The math runs in JavaScript; the optional GitHub/Vercel setup uses a single JSON ledger.

**Never put real financial information in this public template.** Each installation needs its own **private** GitHub repository and protected Vercel project. No shared service is provided. The MIT software license does not guarantee accuracy or provide financial advice. [Brand rights](BRAND.md) · [Third-party licenses](THIRD-PARTY-NOTICES.md).

## 1. Try it locally, no account required

Install [Node.js 24 LTS](https://nodejs.org/) and [Git](https://git-scm.com/). Download the repository as a ZIP, extract it, and open a terminal in the folder containing `package.json`.

```sh
npm ci
npm test
npm run demo
```

Open the generated `BrokeGPT-Demo-Preview.html` directly from your file browser. This is a fully interactive **fictional example** (not a real shared wallet). Changes stay in your browser's local demo storage when supported; the Reset demo control clears demo state. No GitHub or Vercel credentials are needed. The demo cannot connect to or replace your real ledger. Keep demo and actual finances separate.

`npm run dev` serves the actual application at http://127.0.0.1:3000; it deliberately cannot read live financial records from local or preview environments. For an interactive localhost version using a synthetic, temporary GitHub mock, run `node tests/local-mock-server.mjs` and open http://127.0.0.1:32147. Restarting it resets the mock. Never enter your real information there.

## 2. Create your own private repository

1. On the release repository, click **Use this template → Create a new repository**. Choose your account and your own name (for example `my-finance`), and select **Private**. Leave Include all branches unchecked. Do not fork it publicly. See [GitHub's template instructions](https://docs.github.com/en/repositories/creating-and-managing-repositories/creating-a-repository-from-a-template).
2. Confirm the new repository visibly says **Private**. Clone **that new repository**, not the public template. Substitute your own owner/repo in the following example; use GitHub's normal sign-in flow if prompted:

```sh
git clone https://github.com/YOUR-OWNER/YOUR-PRIVATE-REPO.git
cd YOUR-PRIVATE-REPO
npm ci
npm test
git branch --show-current
```

Your branch should be `main`. Your code stays there; the financial ledger belongs only on a separate branch named `finance-data`. Never merge that branch into the template, share it, deploy it, or make your private repository public.

## 3. Initialize your own ledger once

Use Git to create a separate working directory for the data branch, from the root of your private app's main branch:

```sh
git worktree add -b finance-data ../my-finance-data
npm run init:data -- ../my-finance-data/data.json UTC 50
```

The last command creates a **blank** ledger with zero balances, required account and reserve identities, zero income entries and a generic contribution tracker. `UTC` is your IANA timezone (replace with e.g. `America/New_York`, `Europe/Madrid` or `America/Bogota`); `50` sets your daily spending target in USD. Set them to your own values. The script validates the complete schema, refuses to overwrite an existing record or write under `public/`, and never contacts a service.

If you have an existing complete BrokeGPT/PFOS JSON export instead, use the following **instead of** init:data (never overwrite an existing ledger):
```sh
npm run prepare:data -- /private/path/my-full-export.json ../my-finance-data/data.json
```
The script requires every supported table and configuration, and rejects demo records. Inspect your own data locally before proceeding.

Then in the new private worktree:
```sh
cd ../my-finance-data
git branch --show-current
git remote -v
```
Verify the branch is **finance-data** and the remote points only to YOUR **private** repository. If either is wrong, stop. If a data file already exists remotely, do not overwrite it. Only on the correct new private branch:
```sh
git add -f data.json
git commit -m "Initialize private financial ledger"
git push -u origin finance-data
cd ../YOUR-PRIVATE-REPO
```

The explicit `-f` is needed because the template deliberately ignores `data.json`. Verify on GitHub that the file is present only on **finance-data**, not `main` or any public branch. Do not store financial backups in the template or app's public folder. The supplied Vercel branch rule prevents automatic data-branch deployments.

## 4. Deploy to your own Vercel project

1. Sign up/sign in to [Vercel](https://vercel.com/) with your own account. Import your **private** GitHub repository. Select the `main` production branch, framework preset **Other** (not Next.js), root directory `./`, and Node **24.x**. Output directory `public`; no build command or special install command is required. The supplied `vercel.json` specifies the static directory, function and branch rules. Deploy without any credentials first; shared data is unavailable by design.
2. Before supplying a token, in project Settings → **Deployment Protection** enable Vercel Authentication for **All Deployments**, including production. No shareable links, protection exceptions, or bypass tokens. In a signed-out/private browser verify that your production URL, its `/api/pfos`, generated deployment URLs and any preview domains all require authentication. Do not add credentials or real records to a publicly reachable deployment. If protection cannot be enabled and verified, stop. Invite only people you intend to share your records with via Vercel's access management. Any approved viewer can technically edit when writes are enabled; the app has no separate per-user editor role.
3. In GitHub Settings → Developer settings → Personal access tokens → Fine-grained tokens, create a token for **only your new private repository**, with repository Contents read/write and Metadata read. Use an expiration and rotate it when needed. Do not share the token in chat or commit it. Do not give broader permissions. 
4. In Vercel project Settings → Environment Variables, create these **Production only** variables. Keep the token a Secret. Never put it in Preview/Development or public/browser code.

| Name | Value |
| --- | --- |
| `BROKEGPT_GITHUB_OWNER` | Your GitHub owner/login |
| `BROKEGPT_GITHUB_REPO` | Your independent private repo name |
| `BROKEGPT_GITHUB_TOKEN` | Fine-grained token (secret) |
| `BROKEGPT_ALLOWED_ORIGIN` | Exact protected HTTPS URL origin without trailing slash or path |
| `BROKEGPT_PROTECTION_CONFIRMED` | `true` only after the signed-out verification in step 2 |
| `BROKEGPT_ENABLE_WRITES` | `false` initially |

5. Redeploy `main` using the current settings. Check signed-out protection again. Sign in and open the app: the shared workspace should load zero balances or your own imported records, as appropriate. Verify totals, accounts and settings, then export a backup from **Data & backup**. Verify `finance-data` has not triggered a deployment. If an access/record check fails, keep writes disabled and troubleshoot.
6. Only when satisfied, set `BROKEGPT_ENABLE_WRITES=true` in **Production** and redeploy `main`. Perform one small intentional update, refresh, and verify the same saved value from a second authorized session and exactly one new commit to `finance-data/data.json`. A stale version or failure is reported explicitly, not silently merged. Your real ledger is never initialized or reset by the deployed application.

**Important:** `BROKEGPT_PROTECTION_CONFIRMED` is an operator assertion, not authentication. Vercel itself must actually block access. The backend separately refuses unconfirmed protection, preview/local runtimes and public GitHub repositories. The data branch must never be manually deployed; do not add deployment hooks or protection bypasses. GitHub data files are whole-file JSON with a 900 KiB limit.

Official help: [Vercel Authentication](https://vercel.com/docs/deployment-protection/methods-to-protect-deployments/vercel-authentication) · [Vercel Node versions](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions) · [Git configuration](https://vercel.com/docs/project-configuration/git-configuration) · [Environment variables](https://vercel.com/docs/environment-variables) · [GitHub fine-grained tokens](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens).

## 5. Customize and use

- **Accounts:** Edit to add, rename or remove accounts and credit cards. Required checking/reserve stay. Archiving retains history and excludes the balance from tracked totals. Remove active funding links before archiving their destinations.
- **Budget:** Edit/add/remove expense lines, edit income and its frequency, add/rename/remove funding allocations. The Master Budget shows only active, required expenses. The automatic remainder allocation remains available.
- **Adjustments:** Record expenses and signed reimbursements; notes are required for reimbursements. Monthly reset preserves reimbursements. Export before resetting. Checking/card balances are independently maintained.
- **Today / Caps / Simulate:** Review daily cash availability and caps. Simulate is read-only; it does not save hypothetical transactions.
- **Settings:** Initial timezone/daily target are supplied via `init:data`. For existing configuration changes or adding a contribution tracker, export a full backup from Data & backup, edit only the intended `Config`/tracker records in a copy locally, validate with `prepare:data` into a new file, and import that validated copy only after backing up and confirming REPLACE. Do not edit the saved JSON concurrently with the app.
- **Appearance:** Customize CSS in `public/styles.css` and the generic wallet icon and matching PNGs/manifest in `public/icons` / `public/index.html`. The template does not include the original Human, Above All logo. Preserve third-party font notices and see [Brand rights](BRAND.md).
- **Recovery:** Disable writes first. Export current records if readable. Restore only a known complete backup via the guarded import using current version, or restore the verified Git revision manually on the private data branch with explicit owner review. Never roll back a deployment to reset data.

### Financial conventions

Daily allowance includes today through calendar month end in configured timezone. Checking balances, credit-card liabilities, spending adjustments, obligations and savings are distinct. Recorded category spending reduces category remaining amounts; it does not independently debit tracked checking/card balances. Paychecks allocate to matching priorities and sweep remainder to Monthly Reserve, without changing the manually maintained checking balance. Budget daily baseline uses 31 days and twice-monthly income counts twice. Signed reimbursements affect available cash and aren't checking deposits. This is a transparent manual planning tool, not a bank ledger or financial advice.

## Tests and development

```sh
npm ci
npm test
```

No npm runtime dependencies. The suite uses Node's native test runner, including deterministic financial regressions, synthetic HTTP/API persistence, stale-write handling, UI interaction harness, brand assets and blank-ledger initialization. To run optional browser tests on your own machine, install Playwright as a local **test-only** dependency and its Chromium browser:

```sh
npm install --no-save --package-lock=false playwright@1.62.1
npx playwright install chromium
npm run test:browser
```

Browser tests use only synthetic localhost mocks; they must never contact your private repository. An installed Chromium executable can be supplied via `BROWSER_EXECUTABLE`. Do not commit node_modules, private exports or modified secrets.

## License

[MIT](LICENSE) — software and documentation. [Brand rights](BRAND.md) and [OFL font licenses](THIRD-PARTY-NOTICES.md) are separate.
