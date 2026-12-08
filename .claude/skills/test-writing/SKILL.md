---
name: test-writing
description: Use when writing tests for any new feature or fix in this repo, and when asked to review or strengthen an existing suite. Carries the ordered passes a suite goes through - fake-test checks, completeness, exhaustiveness, edge/chaos/adversarial - before it counts as done.
---

# Test writing

**The rules live in `CODING_STANDARDS.md` § Tests** — what a fake test is, the three levels, and
why a fixture must vary what its name claims. This skill is the order the passes run in.

The passes are separate reads of the suite, not one. A suite written once alongside the
implementation asserts what the code happens to do rather than what it must do, and the passes exist
to break that symmetry.

## The order

1. **Write the full suite before the implementation.** Not a sketch — the cases you expect to hold.
2. **Check for fake tests.** Before any implementation exists, most tests should fail for the right
   reason. One that passes already is either trivial or fake.
3. **Implement, then review and update the tests against what was built.** The implementation always
   teaches something the tests were written without.
4. **Cover the three levels** — unit, integration, user story. See `CODING_STANDARDS.md`.
5. **Check for fake tests again.** Steps 3 and 4 are where they appear, because a test adjusted to
   match an implementation is a test that has stopped being independent of it.
6. **Check completeness, then exhaustiveness.** Two different questions, in this order:
   - _Completeness_ — is every function, parameter, input, output and return path exercised at all?
     Walk the implementation and tick them off.
   - _Exhaustiveness_ — for each of those, is every **meaningful case** covered, not just one? A
     parameter with a boundary has at least three cases around it. A branch has both sides. An
     optional argument has present and absent. A refusal has one case per reason it can refuse.
7. **Add edge cases, chaos tests and adversarial tests.**
   - _Edge_ — boundaries, empty, one element, exactly at the limit.
   - _Chaos_ — malformed and hostile input that should never arrive but might: `NaN`, `Infinity`,
     duplicates, unparseable dates, out-of-order data, holes.
   - _Adversarial_ — assume the implementation is wrong and try to prove it. This pass found the
     `NaN` price that slipped under a rule's ceiling and would have been emailed as a cheap window.
8. **Check for fake tests one final time.** The cases added in step 7 are the likeliest to assert
   nothing, because they are written last and under the least pressure to be right.

## Running a fake-test pass

Reading is not enough. Mutate, and watch the suite:

```bash
# break the thing the test claims to cover, run only that spec, expect failure
npm test -- src/rules/find-spans.test.ts
```

Restore from a **copy**, never with `git checkout --`, which takes uncommitted work with it.

Mutate **fixtures** as well as implementations. `CODING_STANDARDS.md` § Proving the suite can fail
says why; what belongs here is that this is the half that gets skipped, because mutating the
implementation feels like the whole job and produces a satisfying row of failures either way. A
mutation-testing tool does not cover it either: Stryker mutates implementations only.

**Pick a fault only the spec under test can catch.** A fault that breaks a shared fixture or trips
validation upstream fails a dozen unrelated specs, which proves nothing about the one the case was
for. Swap two values the validation accepts, so the only thing that can notice is the assertion.

**Make every value the code under test reads distinct.** Fixture data is free to coincide, with two
fields holding the same instant or a list of identical entries, and a coincidence hides a swap
between them. Choose values so every expected result can be worked out by hand. An expected value
computed with the function under test is a tautology, however realistic its inputs.

**A mutant someone predicts will survive is a hypothesis until it has run.** A reviewer reading
code gets these wrong in both directions, so run each one before acting on it or reporting it.

**"It used to survive" is a claim about the old suite, so check it against the old suite.** Running
a mutant against the strengthened spec shows only that the new tests catch it. To say the change
closed a gap, put the specs back to their state at the parent commit, run the mutant there, and
restore from a copy. Do the same before a commit message asserts it.

**If every spec fails at once, look at the harness before the code.** Vitest started from the
agent's Git Bash here has failed every file with `Cannot read properties of undefined (reading
'config')`, while the same suite passed from PowerShell and from the pre-commit hook. Run it from
another shell before believing a uniform failure.

## Where this repo's suite has failed

Each was invisible from inside the suite — everything green, coverage high:

- **A fixture that held the variable under test constant.** A case named for a later run used a
  frozen clock, so it ran twice at the same instant and could not have failed. The name described a
  case the setup excluded, and the name is what gets believed.
- **A snapshot regenerated whenever it disagreed.** It could not fail, because the Lambda bundle
  hash made it disagree on every edit, so `-u` became reflex. Normalising the hash fixed the test,
  not the discipline.
- **Fixtures describing a state the engine cannot produce.** The dedupe tests modelled a trough seen
  again as a span sharing no start with its first sighting. Prices are fixed a day ahead, so a real
  second sighting shares one while any reported start is still ahead. The tests then defended comparing whole stretches against a
  case that cannot happen, and that wider comparison was suppressing a separate cheap stretch. Every
  span in them also had a single start, so first and last start coincided and no fixture could
  show a range of starts at all.
- **A case covered by the wrong check.** The test for a hole in the feed used a rule two slots long,
  where each run's own contiguity check already refuses the hole. The merge that had to keep
  one-slot runs apart was never exercised, and it merged across the hole.

## Why

Coverage counts lines, not consequences. When a test cannot fail, strengthen it or delete it — one
kept for the count is worse than none, because it reads as coverage.
