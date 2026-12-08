---
name: commit-message
description: Use when drafting, amending or rewording any git commit message in this repo, including a `fixup!` or `amend!` message and one being redrafted after review. Carries this repo's commit conventions, measured from its own log, and the checklist every draft is scanned against.
---

# Commit message

**Read this for every draft, including the second draft in the same session.** Drafting against the
previous draft rather than against the rules is how the same defect survives a rewrite.

## This repo's conventions, measured from its log

Re-measure if the log grows much past its current length. Where the log and this skill disagree,
the log wins, except where a convention below says it replaces what the older log did.

```bash
git log --no-merges -n 30 --format='%h%n%s%n%b%n---'
git log --no-merges -n 50 --format=%b | awk 'length()>0 {print length()}' | sort -n | tail -3
```

- **Body wrap: 74 columns.** Measured across the whole log, consistently.
- **Subjects: imperative, capitalized, no trailing period, no `:` or `;`.** "Add the rule engine and
  the Finnish day it reasons in", "Persist collected prices to DynamoDB". The longest in the log is
  72 characters. Shorter is better, but not at the cost of meaning.
- **When a change replaces one thing with another, the subject names both** ("Send X instead of Y")
  rather than justifying the new one in a clause. The why goes in the body.
- **No `:` or `;` in the body either.** Reword with commas and periods. This replaces the older log,
  where bodies use both.
- **A subject alone is preferred when the change explains itself.** Writing an ADR or updating a
  skill is the typical case: the document carries its own reasoning, and a body would restate it.
  Do not manufacture a body to look thorough. This replaces the older log, where every commit has
  one.
- **Match detail to substance.** A mechanical, comment-only or documentation change gets a subject
  and at most one short sentence of why. A change to code that fixes or adds behaviour gets the
  shape below.
- **Bodies are a short paragraph, then points**, in the shape below. Commits from before the shape
  was adopted are paragraphs only. They are not the model for new ones.
- **Work verified against the deployed stack or a live service gets a brief note**, on its own line
  after the points: "Verified against the deployed stack and the GitHub repository." A run of the
  test suite is not such a verification, since every commit has one.
- **Trailer:** the `Co-Authored-By:` line the session specifies, naming the model that did the work.
  It changes with the model, so copy it from the session rather than from an older commit.

## Bodies

- The body explains **why the change was needed**, not a play-by-play of the diff.
- **Tense splits on the commit boundary.** Past for the state before, present for what the commit
  does. "Slots **were** partitioned by the UTC date. The key now **comes from** the instant rendered
  in Europe/Helsinki."
- **Open with the defect, not with how it was found.** Name the discovery only when it is worth
  knowing, in a clause.

### The shape of a body

A short paragraph, then one point per change. It reads quickly when the log is read a day at a
time, and it keeps the reasons a later reader cannot recover from the diff.

- **The paragraph says what was wrong or missing before, and why it mattered**, in the past tense,
  in one or two sentences. How the defect came about belongs to the points, or to the diff.
- **Each point is one change, in the imperative.** "Scan the whole history when the remote tip is
  unknown", not "Scans" or "Scanned".
- **A point carries its reason** in a `since`, `so that` or `rather than` clause wherever the reason
  is not obvious from the change itself. A point whose reason is obvious stays bare.
- **When a point runs long, cut what was done before cutting why.** The diff shows the first, and
  nothing else shows the second.
- Points start with `-`, wrap with a two-space hanging indent, and end without a full stop.

A body with one change and nothing to enumerate stays a paragraph. The points are for a commit that
makes several changes, not a format to force on one that makes one.

### The defect first, the discovery when it is worth knowing

This is the mirror image of the code-comment rule. A code comment states the standing rule. A
commit body records the state before the change and why it had to change, which a comment must not
carry, and that history can include how the problem was found.

**Mention the discovery when it is worth knowing.** A gate, a hook or a review that caught a problem
before it shipped is worth a clause, because it shows a standing decision paying off and a later
reader learns something from it. A discovery that is only the route the work happened to take is
not: "a review found" in front of every fix adds a word and tells the reader nothing.

**The discovery is a clause, the defect a sentence, and the evidence chain nothing.** Even a
discovery worth naming does not license retelling the investigation, meaning what was run, what it
printed, what was tried next. Each of those is true, and together they bury the one fact the reader
needs. An opening from this log that gets it right:

> Making the repository public would have published the API URL.

State the defect as a fact, name the discovery in a clause if it earns one, and leave the evidence
to the code and the tests. The points saying what the commit changes are where remaining detail
goes.

### No personally identifiable information

A pushed message cannot be corrected, and this repository is public. Concretely here: never the
maintainer's email address, and never a real address as an example — `ALERT_EMAIL` examples use
`you@example.com`. Nor a real deployment identifier — an account id, the API URL, a resource name
— which the pre-push gate refuses but which should never reach a draft. Attribute work to a review,
a gate or a role, not to a person, and quote invented values rather than copied ones.

Two things stay. The author and committer fields carry the only identity Git needs, and a path that
happens to contain an account name is an address rather than a mention.

### Body wrap

**Do not wrap by eye.** In a scratch file, write the paragraph as one continuous line and each point
as one line starting `- `, with a blank line between the paragraph and the points, then reflow it
mechanically. Judging a column by hand fails in both directions, and a hand-wrapped body routinely
needs a repass of every line. Filled to 74, not merely under it: any word that still fits stays.

```bash
python -c "import io,re,sys,textwrap; s=io.open(sys.argv[1],encoding='utf-8').read().strip(); \
f=lambda t,a,b: textwrap.fill(' '.join(t.split()),width=74,initial_indent=a, \
subsequent_indent=b,break_long_words=False,break_on_hyphens=False); \
io.open(sys.argv[2],'w',encoding='utf-8',newline='\n').write('\n\n'.join( \
'\n'.join(f(q[2:],'- ','  ') for q in re.split(r'\n(?=- )',p)) if p.startswith('- ') \
else f(p,'','') for p in s.split('\n\n'))+'\n')" <body-in> <body-out>
```

It writes to a file rather than printing, because Python on Windows translates a redirected `print`
to CRLF, and the reflowed body then differs from its source on every line. Keep the subject and the
trailer out of the reflow: the trailer must stay on one line.

## Scan every draft against this list before sending it

The marked entries recur. Knowing a rule does not gate writing prose — negatives are weak at
generation time and reliable at check time, which is why this list is separate from the conventions
above.

- **Body lines over 74 columns (recurs).** Count them, do not eyeball.
- **Lines broken early (recurs).** A draft can sit entirely under the width and still be wrong on
  every line. This is the check most often absent while the previous one passes. A one-word edit
  after the reflow reintroduces it, so reflow again after any edit.
- **A missing or stale `Co-Authored-By` trailer.**
- **A point in the wrong form.** Not imperative, ending in a full stop, or wrapped without the
  two-space hanging indent.
- **Points forced onto a one-change commit**, or several changes run together in a paragraph.
- **A body on a change that explains itself (recurs).** An ADR, a skill or a convention document
  needs a subject, and at most one sentence. A body that retells how the rule came about, or lists
  what the document now says, restates the diff.
- **A discovery named when it is not worth knowing (recurs).** A review or probe that was only the
  route the work took. Keep it when it credits a gate or a practice that paid off, as a clause, and
  never as a retelling of the investigation.
- **An opening paragraph of more than two sentences.** The middle sentence is usually the mechanism,
  which the points or the diff already show.
- **`:` or `;` anywhere in the message**, subject or body.
- **Verification against something live that the message does not mention**, or a note claiming one
  that was only a test run.
- **Present tense for the state before the commit (recurs).** Check every sentence describing the
  defect.
- A play-by-play of the diff rather than why the change was needed.
- **A claim wider than what was checked (recurs).** "Any", "every", "all of", "always" and "without
  changing behaviour" each state a result for the whole set. Name what was actually run or changed.
  A count is a claim too: count the fixtures, files or cases before writing the number.
- **A before-state claim nobody checked.** "The old test passed throughout" states a fact about the
  parent commit, and a run against the new code does not establish it. Check it against the parent,
  or cut it. The same goes for "nothing tested Y" and "Z was never read".
- **A finding or a TODO in the body.** "Writing this turned up that X is broken" is a defect report,
  not a description of the change. The body covers what this commit does and why, never what it
  revealed and left undone.
- **The author written about in the third person.** The commit carries its author's name, so "the
  maintainer decided" reads as the author talking about themselves. State the decision as it stands.
- **A banned form quoted in the body.** A message adding a rule describes the form it bans rather
  than quoting it, or it fails its own check.
- **Personally identifiable information or a real identifier**, per the section above.

Mechanical checks on the drafted message file:

```bash
python -c "import io,sys; L=io.open(sys.argv[1],encoding='utf-8').read().splitlines(); \
[print('long', i+1, len(l)) for i,l in enumerate(L) if i>1 and len(l)>74 and not l.startswith('Co-Authored-By')]; \
[print('early', i, len(L[i-1]), L[i].split()[0]) for i in range(2,len(L)) \
 if L[i-1] and L[i] and not L[i].startswith('- ') \
 and not L[i-1].startswith('Co-Authored-By') and not L[i].startswith('Co-Authored-By') \
 and len(L[i-1])+1+len(L[i].split()[0])<=74]" <file>

grep -nE "[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}" <file> | grep -v "noreply@anthropic"

grep -niE "the (maintainer|author|developer) (decided|chose|asked|wanted|approved)" <file>

grep -n "[:;]" <file> | grep -v "Co-Authored-By"

grep -niE "(review|hook|gate|probe|scan|test) (found|caught|showed|flagged|turned up)" <file>
```

The first four should print nothing. The last is a prompt rather than a failure: a hit is a
discovery named, which stays if it is worth knowing.

Prove that they can fail before trusting them. Run them against a message with an 80-column line, a
short line followed by a word that would have fitted, a colon in the body, and the phrases "the
maintainer decided" and "a review found". Also check that a new point after a short one is not
reported as an early break.

## Working practice in this repo

**The maintainer reads the staged diff before every commit, and commits it themselves.** Make the
edits, stage them, and hand the work over. Do not commit until asked, and treat the permission as
covering that commit only: agreement to commit one piece of work is not agreement to commit what
comes after it. Never push, under any circumstances - hand over the command instead.

**The message is handed over with the diff, not after it.** Put it in a fenced code block in the
reply so it copies as plain text, for anything larger than a one-line change. The point is that it
can be read, edited and argued with before it becomes history; a message written at commit time has
already missed the review it exists for. A path to a file is not a handover, since it makes the
reader go and fetch the text. Write the draft to a scratch file, run the mechanical checks against
it, then paste the result. The file is a working copy, never the thing handed over.

## Splitting a dirty tree into several commits

See `git-workflow`, which carries the recipe and the verification this repo's pre-commit hook does
not provide.

## Why

A log that reads well in the Git CLI, and — for this repository specifically — a history that is
itself an explanation of the decisions, since that is what the project is for.
