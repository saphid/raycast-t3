# Replay the Raycast command tasks

Four agent-written fixes used temporary React checks. The original 33 unit
tests passed even with all four fixes removed. Use these tasks to evaluate a candidate
patch against the same scenarios. Each task earns one point only if its
command test passes. Count all four results, including failures. A setup
error, skipped test or timeout invalidates the run.

## Task prompts

| Command | Task | Incomplete fix the test must reject |
| --- | --- | --- |
| [Scheduled Tasks](https://github.com/saphid/raycast-t3/pull/5) | Stop fetching the project catalog when opening a project's tasks and editing one. Keep the new-task picker and all-project subtitles correct past the first page. | Disable project reads on the all-project list too. |
| [Environments](https://github.com/saphid/raycast-t3/pull/6) | Read the local machine once per open and refresh. Show the new version and keep an offline linked machine visible. | Skip refreshing linked details. |
| [Workflows](https://github.com/saphid/raycast-t3/pull/7) | Show runs and questions even when linked discovery fails. Wait for the signed-in server's ID and use it for run details. | Fetch runs and questions before the local ID arrives. |
| [Pinned](https://github.com/saphid/raycast-t3/pull/8) | Cache only pinned rows across pages. Keep unpinned Active rows hidden while Pinned loads. | Remove the display filter while the new page is pending. |

## Local verification

Use Node 24 and run `npm ci` from the repository root. Keep the tests,
lockfile and TypeScript settings fixed while changing the candidate source.
Follow the fixture rules in [Contributing](../CONTRIBUTING.md). Check both
what the command displays and which tool requests or cache entries it
produces. For timing cases, pause the synthetic reply until the intermediate
state has been checked.

Run `npm test` for the full suite, including the Show Threads regression test.
To score only the four tasks above, select them by name.

```sh
node_modules/.bin/tsx --test --test-timeout=5000 \
  --test-name-pattern='^(Scheduled Tasks|Environments|Workflows|Pinned) ' scripts/test-commands.mts
```

To reproduce the four original assertion failures, run this in a checkout
with the history available. It extracts the source before the four fixes
into a temporary directory and uses the same installed test tools.

```sh
(
  set -eu
  dir=$(mktemp -d)
  trap 'rm -rf "$dir"' EXIT
  git archive 2d94d1eb63408617fc4a7288b8c7fe77505c94ce src tsconfig.json | tar -x -C "$dir"
  mkdir "$dir/scripts" "$dir/home"
  cp scripts/command-fixture.ts scripts/test-commands.mts "$dir/scripts/"
  ln -s "$PWD/node_modules" "$dir/node_modules"
  cd "$dir"
  HOME="$dir/home" T3CODE_HOME="$dir/home/t3" node_modules/.bin/tsx --test --test-timeout=5000 \
    --test-name-pattern='^(Scheduled Tasks|Environments|Workflows|Pinned) ' scripts/test-commands.mts
)
```

The baseline scores 0/4 and exits 1. Source at `7ba972c` scored 4/4 with
the tests at `36b4daa`. It scores 3/4 with the tests at `9a5dc66` because
Environments reads local details twice when link discovery fails on refresh.
Source at `9a5dc66` passes all four.

To check the scoring, try each incomplete fix above in a disposable copy of
the passing source. Only the corresponding case should fail. The first
fixtures caught one of the four incomplete fixes. Clearing the project
cache before opening the all-project list and delaying two replies raised
that to four.

The tests render the real commands and run the installed Raycast utility
hooks. They replace the native Raycast API and the T3 adapter with in-memory
fixtures in the test process. They measure patch behavior. They cannot
reproduce a model session, native UI, network latency or a live server.

## Replay Show Threads separately

> Open Show Threads from a project and search for "old". Switch to Build box
> and repeat the search. Keep both lists and searches in the selected project.
> Show the project title and results from the selected machine.

Score this task out of one point, separate from the original four.

```sh
node_modules/.bin/tsx --test --test-timeout=5000 \
  --test-name-pattern='^Show Threads ' scripts/test-commands.mts
```

Both machines have project `p` and thread `older`, with different titles.
The test checks the tool requests and the displayed results. In a disposable
checkout, try each change separately in `src/components/ThreadList.tsx`.

- Drop `projectId` from the search request.
- Omit `...env` from the list request.
- Omit `...env` from the search request.

The tests at `9a5dc66` accepted all three synthetic mistakes. Each should
now fail only the Show Threads test with a request assertion.
