# DRIC Grants — University of Cape Coast

Grant and consultancy management for the Directorate of Research, Innovation and Consultancy (DRIC).

- **Public site** (`/`): DRIC's request forms filled in online, a request tracker, and printable completed forms.
- **Portal** (`/admin`): funders, projects (phases, activities, kick-off checklist, final report, balance sheet), investigators, personnel, claims (requests for disbursement) with supporting documents and office advice, tranche payments and their retirement with receipts, funder remittances, the exchange-rate register, finance reports (expenditure by activity and balance statements in project currency and GHS, with Excel export), form requests, user accounts and an activity log.

## Stack

TanStack Start (React 19, file routes, SSR) with a Hono API mounted at `/api`, MySQL via `mysql2`, Tailwind CSS v4 with shadcn-style components (Radix), TipTap for rich text and Recharts for charts. It is an npm-workspaces and Turborepo monorepo:

```
apps/web            TanStack Start app (UI + /api)
  src/routes          pages: public site, /admin portal, /print/* printouts, /api/$
  src/server/api      Hono app: modules/ (one per area) and lib/ (db, auth, storage…)
  src/lib             shared by client and server: zod schemas, form definitions, permissions
packages/db         MySQL pool, SQL migrations, seed scripts
packages/ui         brand tokens (tokens.css) and cn()
packages/tsconfig   shared TypeScript configs
```

## Setup

```bash
npm install
cp packages/db/.env.example packages/db/.env   # set DATABASE_URL (database: dricms)
cp apps/web/.env.example apps/web/.env         # set DATABASE_URL, SESSION_SECRET, CREDENTIALS_KEY
npm run db:setup        # create database, run migrations, seed countries and the first administrator
npm run db:seed-demo    # optional: demo data (only runs on a database with no projects)
npm run dev             # http://localhost:3010
```

Generate the secrets with `openssl rand -hex 32`. `CREDENTIALS_KEY` encrypts funder portal passwords; if you change it, passwords already stored can no longer be read.

The first administrator comes from `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` in `packages/db/.env`. Re-running `npm run db:seed` resets that password. The demo seed adds the accounts `director@`, `accountant@`, `grants@` (grant officer) and `clerk@dric.ucc.edu.gh` (assistant administrator), plus the investigator `ama.mensah@ucc.edu.gh`, all with the password `Demo1234!`.

**Setting up from Excel** (administrators: *System → Setup import*): download the sample workbook, fill in its Funders, Projects, Phases, Activities, Remittances and Expenditure sheets, and upload it. Every row is checked against the workbook and the database first (nothing is saved while any row has a problem); then everything is saved in one transaction. Rows refer to each other by funder name, a project *Ref* (or an existing project code) and phase number. Remittances not in cedis need the day's GHS rate, which is added to the rate register. Expenditure is recorded the way the portal records spending: per phase, one approved claim paid in tranches from the project's remittances (oldest money first unless a remittance is named), with each row an accepted retirement line on its activity, so balance sheets and finance reports start from these figures. Columns are defined once in `apps/web/src/lib/setup-sheets.ts`; the import is `server/api/modules/setup.ts`.

Production: `npm run build`, then `npm start` (serves `apps/web/.output`, on the port in `PORT`). Set `STORAGE_DIR` to a persistent absolute path for uploaded documents.

## Roles

| Role          | Can                                                                                                      |
| ------------- | -------------------------------------------------------------------------------------------------------- |
| Administrator | Everything, including user accounts                                                                       |
| Director      | View everything, including every project's balance sheet and the finance reports; set claim/request status (sending claims to an office for advice, with a remark) and record Director/VC decisions |
| Accountant    | Record tranche payments and funder remittances; keep the exchange-rate register; review (accept/reject) retirement receipts; give the finance office's advice on claims sent to it; finance reports; read-only claims, funders, projects and phases; sees only their own activity log; no access to investigators, personnel or form requests |
| Grant officer | Read the grant portfolio and its money (projects, funders, people, claims, payments, remittances, rates, form requests, finance reports); give the grant office's advice on claims sent to it; sees only their own activity log |
| Assistant Administrator (`clerk`) | Maintain funders and projects; add and edit investigators and personnel (not delete them or create portal accounts); handle form requests (status and receipt); no access to claims, payments or remittances |
| Investigator  | Only projects they lead (PI) or co-investigate: view them and their balance sheet, manage activities, submit claims with supporting documents, retire their tranches with receipts; see own payments/requests |

The matrix lives in `apps/web/src/lib/permissions.ts`, and the API enforces it on every route.

A user account can carry an optional UCC **staff number**; it is used only to show the person's UCC staff photo (in the sidebar and on User accounts). Investigator accounts without one use the staff number and photo on their investigator record.

## The DRIC forms

| Paper form (`files/forms`)                        | In the system                                                                  | Printout                     |
| ------------------------------------------------- | ------------------------------------------------------------------------------ | ---------------------------- |
| Request for Disbursement of Project Funds         | **Claims**: breakdown table, amount in words, Director/VC decisions            | `/print/claim/:id`           |
| Intent to Submit a Proposal                       | Public form → Form requests                                                     | `/print/request/:ref`        |
| Request for Institutional Letter of Support       | Public form → Form requests (Director + VC decision)                            | `/print/request/:ref`        |
| Request for Proposal Review, Approval & Submission | Public form → Form requests                                                    | `/print/request/:ref`        |
| Request for Project Close-Out                     | Public form; approving it closes the linked project                            | `/print/request/:ref`        |
| Project Equipment Transfer                        | Public form with equipment table and DRIC inspection of condition              | `/print/request/:ref`        |
| Kick-Off Meeting Checklist                        | Per project (Project → ⋯ → Kick-off checklist)                                  | `/print/kickoff/:projectId`  |
| (new) Tranche payment voucher                     | Each payment                                                                    | `/print/payment/:id`         |
| (new) Tranche retirement statement                | Each payment: receipts by activity and what is left to retire                   | `/print/retirement/:id`      |
| (new) Project balance sheet                       | Project → Funds & balance: remittances in, tranches out, running balance        | `/print/ledger/:projectId`   |
| (new) Remittance history                          | Each remittance: tranches and claims paid from it, net balance                  | `/print/remittance/:id`      |
| (new) Project balance statement                   | Finance reports: debit/credit/balance in GHS and project currency (+ Excel)     | `/print/statement/:projectId` |
| (new) Project expenditure report                  | Finance reports: spending by phase and activity in project currency and GHS     | `/print/expenditure/:projectId` |

Form wording, fields and notices are defined once in `apps/web/src/lib/forms.ts`. That file drives the public form, the admin review screen and the printout.

## Business rules worth knowing

- Project codes are `DRIC-<year>-<nnn>`, claim references `CLM-XXXXXX`, request references `RQ-XXXXXX`, and payment references five characters.
- A new phase's suggested **balance brought forward** is the previous phase's balance b/f + budget − spent.
- A claim's amount is the sum of its breakdown lines (quantity × days × unit cost), when lines are given.
- Payments are allowed only against **approved** claims. A tranche in another currency carries a conversion rate into the claim's currency, and the converted total can never exceed the claim. A claim that has payments can no longer be edited or declined.
- Claims carry supporting documents (invoices, quotations…) uploaded with the form; like the rest of the claim they are fixed once a tranche has been paid.
- **Funder remittances** (`RMT-XXXXXX`) record money a funder sends to a project, with an exchange rate into the project's currency. Each project keeps a **balance sheet** in its own currency: remittances in, tranches out, closing balance = received − paid out. It is computed live from the rows (`server/api/lib/ledger.ts`) and shown on the project's *Funds & balance* tab, the projects list, the funder page and the dashboards.
- **Bank of Ghana rates** prefill the rate fields (`server/api/lib/bog.ts`, `GET /api/rates/bog`): the New-rate popup, the rates page and any rate field with no register rate start from BoG's interbank mid-rate for the transaction date (crossed through GHS for other pairs), source "Bank of Ghana", and can always be changed. BoG has no documented API, so the server reads the table behind its *Historical interbank FX rates* page; results are cached for an hour, and if BoG can't be reached the forms simply ask for the rate.
- A remittance is **recorded in its project's currency** (the form locks the currency to the project's, and the API refuses another; remittances recorded earlier in another currency keep theirs).
- Every remittance is **tied to an exchange-rate register entry** between the project's currency and GHS (`ghs_rate`, 1 project currency = ? GHS); GHS projects use 1. The remittance form picks the rate in effect on the date received and has a small *New rate* popup that adds a dated rate to the register before the remittance is saved. A register entry tied to remittances can't be deleted or have its figure changed (add a new dated rate instead).
- Every tranche is **paid out of one remittance** of the claim's project. The remittance's rates convert it (tranche → project currency, and tranche → claim currency) whenever the currencies involved are the project's, GHS or the remittance's own; only other currencies need a rate typed. Each remittance keeps a live **net balance** (received − tranches paid from it, in project currency); the payment form lists the project's remittances with their net balances and disables any that can't cover the tranche, and the API refuses one that would overdraw it. A remittance that has tranches can't be deleted, moved to another project, re-rated, or reduced below what was paid from it. Its *History* popup (remittances list, project balance sheet, payment form) shows the tranches and claims paid from it, with how far each tranche is retired, and prints.
- Claims can be sent for **advice** before a decision: *Finance office advice* (answered by the accountant), *Grant office advice* (the grant officer) or *Administration advice* (the administrator). Whoever changes the status can leave a remark; the office then leaves its advice on the claim. A claim is "awaiting advice" until that office answers after the claim entered the stage (claims list → *Awaiting my advice*). Notes and advice print with the claim.
- **Cedi equivalents on cards**: every card figure in a currency other than GHS shows its GHS equivalent beneath it (`components/admin/ghs.tsx`). Money received and paid out is converted at the rate of the remittance it came from ("Received from funder" is the sum of each remittance at its own rate, broken down per remittance on the Funds tab); figures not tied to a remittance (award, budgets, spent, claims) use the project's latest remittance rate. Projects with no remittance rate yet say so.
- **Finance reports** (`/admin/reports`, for administrators, the Director, the accountant and the grant officer) show every project's received / paid out / expended / net balance, and per project the expenditure by phase and activity (from accepted retirement receipts) and the balance statement, in the project's currency and in GHS. Cedi values use the GHS rate of the remittance each tranche was paid from; older records not tied to a remittance borrow the nearest remittance's rate or the register's rate for the day and are flagged. The balance statement exports to Excel in DRIC's ledger layout (`files/TEST.xlsx`), with live formulas.
- A tranche is charged to the balance sheet at its **project rate** (tranche currency → project currency). It is 1 when the tranche is in the project's currency and the claim conversion rate when the claim is; otherwise the accountant enters it (as "1 USD = ? GHS"). Tranches recorded before this existed and in neither currency show as "no rate" until edited.
- Every tranche is **retired** line by line against the activities of its claim's phase, each line with at least one receipt. Lines can't exceed the tranche; the accountant or an administrator accepts or rejects them (a rejection needs a reason, and the investigator can correct and resubmit). Only accepted lines count as retired, and accepted lines are locked.
- Once a project has received or paid out money its currency can't change; a tranche with retirement lines can't be deleted, moved to another claim or re-currencied; an activity with retirement lines can't be deleted.
- Applicants track requests with their reference and email. Viewing or printing a submission without signing in requires its private access key, which is included in the confirmation and tracker links.
- Uploads (PDF, Word, Excel, JPG and PNG, up to 10 MB) are checked by content, not just extension, and are served only to signed-in users.
# dricms
