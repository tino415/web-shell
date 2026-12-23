#!/usr/bin/env bash
# Builds the made-up home the recording runs in: a small notes app under git.
set -euo pipefail

home=$1
project=$home/notes-app

mkdir -p "$home/website" "$project/src/components" "$project/docs" "$project/old drafts"
cat >"$home/.gitconfig" <<'GIT'
[user]
	name = Demo
	email = demo@example.com
[init]
	defaultBranch = main
[advice]
	detachedHead = false
GIT
echo '<h1>Coming soon</h1>' >"$home/website/index.html"

cd "$project"
git init -q

commit() {
  local day=$1 message=$2
  shift 2
  git add -A
  GIT_AUTHOR_DATE="2026-11-$day 10:00:00 +0100" GIT_COMMITTER_DATE="2026-11-$day 10:00:00 +0100" \
    git commit -q -m "$message"
}

printf '# Notes\n\nA small app to keep notes on the phone.\n' >README.md
printf '{\n  "name": "notes-app",\n  "version": "0.3.0"\n}\n' >package.json
commit 02 "Start the notes app"

printf 'export function createNote(text) {\n  return { text, at: Date.now() };\n}\n' >src/notes.js
commit 03 "Create a note from its text"

printf 'export function save(notes) {\n  localStorage.notes = JSON.stringify(notes);\n}\n' >src/storage.js
commit 05 "Save the notes in the browser"

printf 'import { createNote } from "./notes.js";\n' >src/app.js
commit 06 "Wire the app to the notes"

printf '<li class="note">{text}</li>\n' >src/components/NoteItem.html
printf '<ul class="notes"></ul>\n' >src/components/NoteList.html
commit 09 "Show the notes as a list"

printf '# Guide\n\nTap + to add a note.\n' >docs/guide.md
commit 11 "Write a short guide"

printf 'Ideas from the meeting\n- search\n- tags\n- dark mode\n' >"meeting notes.txt"
commit 12 "Keep the meeting notes"

printf 'A first idea: notes that sync.\n' >"old drafts/first idea.md"
printf 'Sync later, local first.\n' >"old drafts/second idea.md"
commit 14 "Keep the old drafts"

printf '.notes { padding: 0; }\n' >src/style.css
commit 16 "Give the list some style"

printf 'export function load() {\n  return JSON.parse(localStorage.notes ?? "[]");\n}\n' >>src/storage.js
commit 18 "Load the saved notes"

for version in 0.3.0 0.2.0 0.1.0; do
  printf '## %s\n\n' "$version"
  for change in "Add notes from the home screen" "Keep notes after a reload" "Sort notes by date" \
    "Show the time of each note" "Delete a note with a long press" "Fix the list on small screens"; do
    for part in one two three four five six seven eight; do
      printf -- '- %s, part %s\n' "$change" "$part"
    done
  done
  printf '\n'
done >CHANGELOG.md
commit 20 "Write the changelog"

git branch feature/search
git checkout -q feature/search
printf 'export function search(notes, word) {\n  return notes.filter((note) => note.text.includes(word));\n}\n' >src/search.js
commit 21 "Search the notes by a word"
git checkout -q main

printf 'export function count(notes) {\n  return notes.length;\n}\n' >>src/notes.js
commit 22 "Count the notes"
printf '\nTap a note to edit it.\n' >>docs/guide.md
