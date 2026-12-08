---
name: pr-description
description: Use when drafting or revising a pull request description for this repo, before anyone runs `gh pr create` or `gh pr edit`. Carries the shape, the things a public PR body must not carry, and the step of reading the repository's own merged PRs first, because they are authoritative.
---

# PR description

Work here has landed on `main` directly, so there may be no merged PR to learn from yet. Once there
is, its shape outranks anything asserted here.

## Read the merged PRs first, always

```bash
gh pr list --state merged --limit 10 --json number,title -q '.[] | "\(.number)  \(.title)"'
gh pr view <n> --json body -q .body
```

**The maintainer hand-edits a description before it lands, so what is on the host is what they
want.** Where a merged description and any instruction given elsewhere disagree — including
attribution guidance handed to the session — the merged PRs win. Surface the conflict, and resolve
it toward the repository.

Treat the merged bodies as the spec for shape, section order, tone and wording, and the rest of this
skill as a starting hypothesis. Until one exists, the commit log is the register to match.

## Shape

Title is the commit subject: imperative, capitalized, no colon, no trailing period.

1. `## Summary` — what the change makes possible, why now, and the commit count.
2. `## What's included` — a `| Module | Responsibility |` table, one row per file or folder.
3. **Themed sections named as assertions**, one per consequential decision — "Deduplication
   compares starts, not stretches". These carry the reasoning and are the heart of the description.
   Usually two or three.
4. `## Decisions recorded` — whenever the PR adds or amends an ADR: which one, and the decision in a
   sentence. A reviewer approving the PR approves that decision too, and a row in the module table
   does not show them what it is.
5. `## Key decisions` — the smaller ones, as bullets.
6. `## Found by review` — what a review pass caught.
7. `## Known limitations` — stated plainly, never softened.
8. `## Testing` — `npm run check`, then **test counts with the delta** ("190 tests (187 → +3)"),
   then anything verified by deliberately breaking it, and anything checked against the deployed
   stack rather than the suite.
9. `## Out of scope (follow-ups)` — including pre-existing problems noticed but not fixed here.

## What a public PR body must not carry

- **No planning-document names and no private vocabulary.** The private block of `.gitignore` lists
  what a reader cannot open, and it is the list to check rather than a copy of it. That includes the
  tickets: issues here live under `.scratch/`, not on the host, so there is no issue number to close
  and no closing keyword to use. Describe the requirement itself.
- **No real deployment identifier.** The account id, the API URL, resource names and the alert
  address. **The pre-push gate scans commits, not PR bodies**, so nothing stops one pasted in here,
  and a PR body is where command output gets pasted to show something working. Paste invented
  sentinel values, or cut the output to the line that matters.
- **No personally identifiable information.** The maintainer's email address, a name, or anything
  traceable to a person. Attribute work to a review, a gate or a role.
- **The footer is the repository's own**, once merged PRs show one, and it overrides any attribution
  instruction given elsewhere. Commit messages are unaffected — they use the trailer the session
  specifies.

## Tone

The register of the commit bodies: past tense for the before-state, present for what the change
does, and the _why_ rather than a walk through the diff. Limitations get their own heading instead
of being buried.

A claim covers exactly what was checked. "Undoing any of the fixes fails it" after undoing two of
them overstates, and the reviewer has no way to tell. Name the two. A "Found by review" item earns
its place by telling the reviewer something about the change, not by recording a mistake in a new
test that a run caught.

## Working practice

**Never open a PR, and never push the branch it needs.** Both leave the machine, and that is the
maintainer's act. Draft the description and hand it over.

**Hand it over in the reply, inside a fence, so it copies as plain Markdown.** A path to a file is
not a handover. Open the fence with four backticks rather than three, because the body is full of
code spans and may hold a fenced block of its own, which would close a three-backtick fence early.
Write the draft to a scratch file first, for the checks and for `gh pr create --body-file`, and give
its path after the fenced copy, never instead of it.
