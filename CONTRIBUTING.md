# Contributing

This guide says how commits are written in this repository. The [wiki](https://github.com/andreistoicescu74015/code-quest-2026/wiki) is a separate git repository and follows the same rules.

## Commit messages

Commit messages follow [Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/). Every commit has a title of this shape:

```
type(scope): description
```

For example, `docs: add the readme` and `feat(auth): add the registration endpoint`.

### Type

The type says what kind of change the commit makes. It is one of:

| Type | The commit |
|------|------------|
| `feat` | adds something a user of the application or of the API can do |
| `fix` | corrects behaviour that was wrong |
| `docs` | changes documentation only: the README, this guide, code comments or a wiki page |
| `style` | changes formatting without changing what the code does |
| `refactor` | restructures code without changing what it does |
| `perf` | makes existing behaviour faster or lighter |
| `test` | adds or corrects tests |
| `build` | changes the build setup or the dependencies |
| `ci` | changes the continuous integration workflows |
| `chore` | does upkeep that fits no other type, such as the license or `.gitignore` |
| `revert` | undoes an earlier commit and names its hash in the body |

### Scope

The scope is optional. It names the area of the application that the commit changes, in lowercase, for example `auth` or `tasks`. Leave it out when the commit is not about one area.

### Description

The description says what the commit does:

- in the imperative mood: `add the readme`, not `added the readme` or `adds the readme`
- in lowercase
- without a period at the end

### Body

A body is optional. Add one when the title does not carry the reason for the change. Leave a blank line after the title, then say what changes and why. The diff already shows how.

### Breaking changes

A commit that breaks something an earlier commit provided, such as an endpoint that changes its request format, gets `!` after the type or scope and a `BREAKING CHANGE:` footer that says what breaks:

```
feat(tasks)!: store the task deadline as a utc timestamp

Deadlines were saved in the local time of the phone, so two users in
different time zones saw different deadlines for the same task.

BREAKING CHANGE: tasks saved before this commit keep a local-time
deadline and have to be created again.
```

## What a commit holds

A commit holds one logical change. A change that needs two types is two commits: a refactoring and a change of behaviour, for example, go in separately.

These do not go into a commit:

- secrets and real credentials, such as passwords, keys and tokens
- generated files, such as build output and downloaded dependencies
- personal notes, scratch files and editor settings that only suit one machine
