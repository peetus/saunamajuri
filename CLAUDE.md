# Saunamajuri

## Working rule

**Make the edits, then stop.** Stage the work and hand it over — the maintainer
reads every diff and commits it themselves.

- **Never commit until asked, and asked for that commit.** Permission to commit
  one piece of work does not carry to the next. "Commit this" means this, not
  the work that follows it. If in doubt, stage and stop.
- **Multi-step work on a branch is the exception: commit as it goes.** One
  commit per concern, without asking for each, and the handover comes when the
  unit of work is done. The maintainer reviews the branch's commits before
  pushing it. Small changes on `main` keep the rule above.
- **Never push. Ever.** Not after a commit, not to finish a task, not because it
  is obviously the next step. Pushing is the maintainer's own act. Give them the
  command and stop.
- **Hand over the commit message with the staged diff**, in a fenced block in
  the reply, for anything but a one-line change. It is there to be read, edited
  and disagreed with before it becomes history — not shown afterwards. A message
  produced at commit time has already skipped the review it exists for.
- **Run the tests before handing over a code change.** The pre-commit hook
  checks types, lint and formatting only. Run `npm run mutate` as well when
  `src/rules/` or `src/time.ts` changed, and read any new survivor.
- **Small changes go straight to `main`, longer work through a pull request.**
  A dependency bump, a doc edit, a small refactor or bug fix lands on `main`
  directly. A feature, a larger refactor or anything done in several steps goes
  on a branch, so CI checks the whole before `main` sees any of it. The
  `git-workflow` skill carries the mechanics.
- **Unpushed history may be rewritten. Pushed history is final.** Fold a
  correction into the unpushed commit that introduced it rather than adding a
  follow-up, as the `git-workflow` skill describes. `main` refuses force pushes,
  so nothing already on `origin/main` is rewritten.

## AWS constraints

The deployment is designed to cost nothing, which rules out more than it allows.

- **Nothing always-on and nothing in a VPC.** No NAT Gateway, RDS, EC2 or load
  balancer.
- **Region `eu-north-1`.**
- **The account's Lambda concurrency limit is 10, not the usual 1000**, and with
  it `reservedConcurrentExecutions` cannot be set on any function.

## Coding standards

See `CODING_STANDARDS.md` — layering, dependency injection, code style and
conventions. It is the source of truth for how code in this repo is written, and
`npm run check` enforces most of it.

## Code review

Reviewed in PR-sized chunks, which here means one session's work.

| When                | What                                                            |
| ------------------- | --------------------------------------------------------------- |
| Every commit        | `npm run check:static`, run by `.githooks/pre-commit`           |
| Every push          | `npm test`, run by `.githooks/pre-push`                         |
| End of each session | `/code-review high` over that session's diff, before the commit |

Not per commit. The hook already gates every commit deterministically, and a deep
review that repeatedly finds nothing teaches the reflex of skimming it - which
costs exactly on the commit where it would have mattered.

The push gate is the one that is mandatory rather than advisory: everything else
is recoverable, and a secret that reaches a public remote stays reachable after
a later commit removes it.

`/code-review` is the built-in and reviews a local diff at the effort level given.
`/code-review:code-review` is the marketplace plugin, which reviews an open GitHub
pull request through `gh`, and is not a substitute for the built-in.

## Agent skills

`.claude/skills/` carries five skills scoped to this repository. They hold
procedure; the rules they enforce live in the tracked docs, so neither states
the other's content.

| Skill            | Use when                                                                                          |
| ---------------- | ------------------------------------------------------------------------------------------------- |
| `comment-check`  | After code edits, before staging. Reads the diff's comments against `CODING_STANDARDS.md`.        |
| `commit-message` | Drafting or rewording any commit message. Carries this repo's conventions, measured from its log. |
| `git-workflow`   | Splitting commits, folding fixups, rewriting history. Carries the traps that have cost time here. |
| `test-writing`   | Writing or strengthening a suite. Carries the ordered passes, which prose compresses away.        |
| `pr-description` | Drafting a PR body. Carries what a public PR body must not carry, which no gate checks.           |

`.claude/hooks/comment-gate.sh` is a Stop hook that refuses to end a turn while
comments have not been read against the rules, wired locally through the
gitignored `.claude/settings.local.json`.

`.githooks/pre-push` is the same idea at the other end: it derives this
deployment's real identifiers from AWS and GitHub and refuses to push a range
that contains one. It is tracked and installed by `npm ci`, unlike the comment
gate, because a security gate should be on by default rather than opt-in.

**Never print those identifiers**, in tool output or in a reply: the account id,
the API URL, resource names, the alert address, the repository ids. To check
whether one appears somewhere, count matches against `.git/identifiers` rather
than showing them.

## Domain docs

`CONTEXT.md` holds the domain glossary and `docs/adr/` the architecture
decisions, one per file as `docs/adr/NNNN-<slug>.md`.
