# web-shell

A shell for the phone, served as a PWA. It is not a terminal emulator with a
keyboard bolted on: it has its own command loop, shows each command as a block,
and builds the command from tap menus fed by the machine's own completions.

## How it works

- **Session**: a directory, exported variables, aliases and functions, kept on
  the machine the session runs on. Each command line runs as a block of its own
  and leaves the session state behind for the next one.
- **Block**: one command line under a terminal of its own, with its output, exit
  status and duration. Several blocks can run side by side.
- **Target**: a machine. The server reaches it through a bash agent it starts
  there; on the local machine as a child process, on a remote one over ssh.
  "Remote machines" lists what the agent needs there.
- **Exploring**: on connect the agent reports the machine: its commands and
  which completion sources it has.
- **Completions**: asked from the target for the line typed so far:
  bash-completion first, the program itself where it can answer (cobra), fish
  where the machine has it and bash-completion has nothing for the program,
  files. Flags and subcommands get their descriptions from fish's candidates or
  from the program's `--help`. That runs on its own while you type, so
  only for a program a package manager installed: one in `/usr/bin`,
  `/usr/sbin`, `/bin`, `/sbin`, `/run/current-system/sw/bin` or `/nix/store`,
  whose links resolve into one of those too. Never one in `/usr/local`, `/opt`,
  `/snap`, a home or the current directory. Every candidate has a kind, and the
  page groups them into a tap menu. Words used before on that machine come
  first.

Bash on the target launches the programs: it expands the words, wires the pipes
and gives the program a terminal. The loop, the parser, the session and the
completion table are the shell's own.

The app opens on what was on screen when it was left: a file, or a shell the
server still has. With neither it opens on the start screen, which offers a
file, a folder, a shell, scratch, a command, and the open buffers when there
are any. No shell starts by itself.

The folder button in the bar opens Files, as `C-x d` does: a sheet that walks
a machine's folders from the one of the shell or the file on screen, and from
home with neither. It needs no shell. A tap on a folder enters it. While the
last shell used runs on that machine "cd here" runs a `cd` to it. There the
dots on a row rename or delete it, and New folder makes one. Each runs as
a line in that shell, with full paths: `mv -nT`, `rm` or `mkdir`. A rename never
overwrites. A delete asks first and says how much a folder holds. A file open in the
editor follows a rename. After a delete it closes, or stays open when it has unsaved
text. A tap on a file opens it in the editor. A file the editor refuses shows in a viewer
instead: the first 128 kB of its text, with Previous and Next for the files
beside it. The plus on a row adds the path to the command line and leaves the
sheet open for the next one. The list narrows to one file ending or to a part of
a name, and Places jumps to home, root and the folders used last, which the
browser remembers until the login ends. The agent on the machine lists and
reads, so it works the same on a remote one.

Several files at once are changed in the Files buffer, which fills the screen.
"Manage files" in the menu or `C-x C-j` opens it. So do the button at the end of
the path in the Files sheet and "Move, copy or mark more…" under the dots of a
row. A check on a row marks it, and Move, Copy, Rename and Delete act on what is
marked. Move and Copy carry the marked entries while you walk to the folder they
go to, and "Move here" or "Copy here" puts them there. It is refused, with the
reason above the path, in the folder they came from, in a folder that is carried
itself and where a name is already taken. Nothing is overwritten. Delete names
what it deletes before it runs. Each change is one line in the shell: `mv -n`,
`cp -a -n` or `rm`. Afterwards the folders are read again, and when an entry
stayed behind a panel names it and where it is, with "Show it" for the line in
the shell. The buffer needs a shell on its machine for changes and none for
looking. A reload brings it back on its folder, with nothing marked.

The editor holds a file as a text buffer with the Emacs keys. It opens UTF-8
text up to 200 kB, by a tap in Files or by name with `C-x C-f`, which opens a
folder in Files, and `C-x C-s` saves it. The question for a name starts in the
folder of the buffer on screen, or in home with none, and lists the names there,
folders first. A tap on a folder goes into it and a tap on a file opens it. The
list narrows as you type, `Tab` completes, and names that start with a dot show
once you type the dot. Of a folder with over 5000 names the first 5000 are
listed, and any path can be typed. A name such as `/nas:/etc/hosts` is a file on
the machine `nas` of Machines and settings; one with no machine in front is on
the machine the server runs on. A machine's names are listed while it is
connected. A save asks first when the file changed on disk, and replaces it in
one step. Text not saved yet is kept in the browser's
storage and comes back after a reload; Log out asks about it and then removes
it.

A tap on a word in the output of a finished block picks it: a row above the
composer adds the word to the command line, copies it, or opens it when it is a
web address. A word such as `src/main.ts:12` also offers its pieces.

A slide in from the right edge of the screen picks the next word: slide in, then
up or down through the list in letter order, and lift on the word. When the list
is too long for the screen, up and down goes by letter and a slide to the left
goes name by name. Sliding back to the right edge and lifting there cancels.
Slide list under Machines and settings switches to a list of only what fits the
screen, the most used first.

Swipe in the head of the suggestions swaps the list for a small keyboard. A
swipe across its letters picks the offered word they spell, or the one that
starts with them, and adds it to the line; the other matches stay one tap
away. A tap on a key types into the filter, and the choice of list or keys
is kept on the device. The hide key at the end of its bottom row folds the
composer to one line, and a tap on that line brings the keyboard back.

The sheet that asks for a name lists the names above its field, the best one
nearest to it; the up arrow goes to the next one. Where it takes only a listed
name, as `M-x` and `C-x b` do, it has the small keyboard too, shown unasked on a
touch screen at least 560 pixels high. A swipe spells the name or the words of
its row and fills the field, erase takes that back, and OK runs it. The hide key
puts the keyboard away for that question, and Swipe beside the field until it is
tapped again, apart from the choice made in the shell. A question for a path or
for free text keeps the phone's own keyboard, and so does a form.

Around the shell is a small frame in the manner of Emacs. Each session is a
buffer named `*shell* <machine>`, and lists such as the buffers, the keys and
the messages are buffers too. The row under the composer holds Ctrl, Alt, ESC,
`C-x`, Command (`M-x`), Buffer (`C-x b`) and Quit, which lets go of a chord half
typed. The same chords work on a physical keyboard, and every plain key goes
into the command line. `C-x` therefore opens the frame's keys in the command
line too, and Shift-Delete cuts there. `C-x k` closes the buffer on screen,
whether a session, a file or a list, and so does Close buffer in the menu.
It asks first when a program runs in the session or the file has changes not
saved. `C-x t` starts a shell. The row hides while a running program has
the keys, and in a shell on a screen too low for it. A file and a list keep it
with the keyboard up, unless no line of text would fit beside it.

A list is sorted with Sort in the key row, or `s`, which asks for the order, and
on a wide screen by a tap on the head of a column. The order picked twice is
turned round. Filter, or `/`, keeps the rows that hold the text typed. Buffers
shows the kind, the folder and the state of each buffer, and a box on each row
marks it: Save and Close then act on every marked row, and Close asks once for
all of them. `m` marks the row at the cursor, `u` takes its mark away and `U`
takes away every mark.

One thing is shown as a card: its name, its facts and the buttons that act on it.
Describe function opens one, with Run for a command, and so does About for the one
buffer marked in Buffers. A value in blue leads on, as a buffer's mode does to its
keys. `g` reads the facts again and `q` closes the card.

The bar is one line, at the bottom of a phone's screen, where the thumb is, and
on top of a wide one. It is hidden on a phone while a program takes the whole
screen. The bar names the buffer, with a dot while a file has text
not saved yet, and then its mode, or the folder of a shell, cut at its left end
when the screen is narrow. A ring turns while a command works. A tap on the name
lists the buffers. Menu at the right end opens the commands with their keys,
upward from the bar on a phone, so `M-x` reaches every one of them. Its row
Show machines and settings opens the drawer with the machines, their sessions, the
notifications of this device, the text size and the build.

A new version of the app never loads by itself. A toast over the row offers
Reload, and its ✕ moves the offer to the first row of the menu, whose button then
wears a dot.

### Notifications

Notifications under Machines and settings is Off on every device until you tap
On. From then on the server tells that device when a command that ran for 30
seconds or more ends, unless its shell is on the screen of a device at that
moment. The notification names the command, its exit status, how long it ran,
the machine and the folder. A tap on it opens the shell. The text is encrypted
for the device and goes through the push service of its browser's maker, which
sees when a notification is sent and to which device, but not what it says.

The server keeps two files in `WEB_SHELL_HOME`, which only its account can read:
`push-key.json`, the key that signs the calls, and `push-subscriptions.json`, the
devices that are on. Off, a log out on the device and a push service that no
longer knows it take a device off the list. While every device is Off the server
calls no push service.

## Your own commands

Menu, Open init file opens `~/.config/web-shell/init.lisp`, in the home of the account
the server runs as, as a diagram: one card for each command with its steps. While
there is no such file the diagram is empty, and Start from the example fills it.
The line above the bar says whether the file is saved and loaded. Save and load,
at the end of that line, saves the file and runs it, and the app runs it at every
start. A mistake is said with its line, and the app works on with what the file
defined above it. A missing bracket or quote is found first, so then nothing of the
file runs. A file that did not finish is skipped at the next start until Load runs
it.

A tap selects a command or a step, and the bar under the diagram holds what can
be done with it. Add opens one list: a new command, or a step for the selected
command. Put on key row puts a command into the row of keys. Text shows the file
as text, where Load is the first button of the row, and Diagram leads back, as in
every Lisp file. Style draws the same file as blocks or as a tree. A part that
does not read is shown with its line and can be repaired there. Showing or
changing a file as a diagram runs nothing of it.

`(shell-run "grep -rn --" text)` runs a line on its own and quotes the words behind the
line. It needs no shell: the line runs in the folder of the buffer on screen, in the
environment of a new shell, and what it prints opens in a buffer named after it, where
`g` runs it again and `q` closes it. A line gets ten seconds, and of what it prints the
first 200 kB are kept; one that runs longer belongs in a shell. Run command lists it as
Shell run, on `M-!`. `shell-send` runs the line in the shell used last, as if you had
typed it there, and `shell-insert` puts it on the command line instead. While the file
loads all of them are refused, so a line belongs inside a `defcommand`.

`(shell-lines "git branch --format='%(refname:short)'")` returns the lines a line
prints, as a list for `completing-read`. It runs in the folder of the shell used
last and shows no block. A line that fails, prints more than 1000 lines or 1 MB,
or runs past ten seconds stops the command with a sentence in the echo area. A
program the line leaves running keeps it from ending, here and in `shell-run`,
unless its output goes elsewhere, as in `>/dev/null 2>&1 &`. Quit ends the wait,
and the program runs on to its end or to the ten seconds. What a line prints is text: put a picked name
back into a line as a word, `(shell-send "git switch --" branch)`, and never with
`concat`.

A command with one question asks it on a sheet, and a command with more asks them
all on one form. Enter goes to the next field and runs from the last one. An
optional field left empty gives `nil`, and Run waits for every other field. In a
form of more than four fields the optional ones wait behind one row, which a tap
or Tab in the last field opens. A command that asks for a key still asks its
questions one after another. `(read-form "New note" '((title string "Title: ")
(folder directory "In folder: ")))` opens a form from inside a command and returns
the answers as a property list, read with `(plist-get answers :title)`.

`(show-list "Branches" rows)` opens a list of your own. A row is a property list with
`:title`, and `:detail`, `:keys` and `:command` or `:action` where it has them.
Options behind the rows make it work as Buffers does. `:fields '((:changed "Last
commit") (:ahead "Ahead" number))` names the values each row carries beside its title,
`:sort :ahead` the field the list opens sorted by, and `:open 'switch-to-branch` what a
tap on a row calls with its title. `:actions '(("Delete" delete-branches))` puts a box
on each row, and Delete then calls `delete-branches` with the list of marked titles, so
two rows of one list need two titles. `rows` can also be the name of a function that
returns the rows. Refresh calls it again, and so does the end of an action, which takes
the deleted rows off the list.

`(show-card "main" '(("Last commit" "2 days ago") ("Ahead" 3)))` opens a card of your
own, its facts pairs of a name and a value. A value of `nil` is left out. `:kind
"Branch"` puts a word beside the name, and `:actions '(("Delete" delete-branch))` a
button under the facts that calls `delete-branch` with the card's name. The facts can
also be a function that returns them: Refresh card calls it again, and so does the end
of an action.

Menu, Show messages also lists the commands that ran, between what the app said, newest last. Each
has the key, button or command that started it and the file it comes from. A line that one of
your commands ran stands under it, also the lines of `shell-run` and `shell-lines`, which no
shell shows. The list is kept in the page and is empty after a reload.

The Lisp runs in the browser and can do what you can do in the app. It is read from
this one file on disk and from what you type at `M-:`. Opening a file never runs
it.

A command has one name. Lists show it as words: `disk-space` reads Disk space in
the menu, in Run command and in Messages, and typing those words finds it.
`:button "Disk"` gives its button in the row of keys a shorter text. A file
written before commands had one name loads as it is: its `:label` is read as
the button text, and an old name of an app command still runs it.

## Layout

| Path                         | What                                                                                      |
| ---------------------------- | ----------------------------------------------------------------------------------------- |
| `src/shared/`                | Types and code both sides use: wire protocol, completion types, the shell language parser |
| `src/server/agent/`          | The bash agent and its client                                                             |
| `src/server/target/`         | `Target`: local and ssh                                                                   |
| `src/server/completion/`     | Turns a line and a cursor into candidates                                                 |
| `src/server/session/`        | Sessions, blocks, history                                                                 |
| `src/server/http/`           | HTTP, passkey login, the websocket                                                        |
| `src/server/notifications/`  | Sends a notification to the devices that asked for one                                    |
| `src/web/`                   | The Svelte page                                                                           |
| `src/web/lib/kernel/`        | The frame: buffers, modes, keymaps, commands, the minibuffer                              |
| `src/web/lib/lisp/`          | The small Lisp the frame's commands and keys are written in                               |
| `src/web/lib/lists/`         | The lists that are buffers: buffers, keys, commands, messages                             |
| `src/web/lib/screen/`        | The frame's parts on screen: buffer host, echo area, sheets, key row                      |
| `src/web/lib/text/`          | The editor: text buffers, their commands and keys                                         |
| `src/web/lib/diagram/`       | A Lisp text buffer drawn and changed as a diagram, which runs nothing of it               |
| `src/web/lib/files/`         | The Files sheet and the Files buffer, and the shell lines that change files               |
| `src/web/lib/machine/`       | Reads and writes files of a machine over the websocket                                    |
| `src/web/lib/shell/`         | The shell's screen, and what joins its sessions to the frame                              |
| `src/web/lib/notifications/` | Turns notifications on for this device, and opens the shell of a tapped one               |
| `e2e/`                       | Playwright walks, phone and desktop                                                       |

## Run

Development runs in the repo's container. A web shell runs any command as the
account its server runs under, so do not start the server on a host you care
about without the login in front of it.

```
docker compose up -d
docker compose exec app pnpm install
docker compose exec app pnpm build
docker compose exec app pnpm start            # http://localhost:7482
docker compose exec app node dist/server/main.js enroll   # prints a one-time code for /enroll
```

Settings, all environment variables: `WEB_SHELL_HOME` (default
`~/.local/share/web-shell`), `WEB_SHELL_LISTEN` (default `127.0.0.1:7482`),
`WEB_SHELL_ORIGIN` (the address the browser uses; the passkey is bound to its
host), `WEB_SHELL_MACHINE_NAME` (the name the page shows for the local machine;
default its host name), `WEB_SHELL_SSH_CONFIG` (the ssh config whose hosts the
page offers; default `~/.ssh/config`, and when set it is passed to ssh as `-F`).
Give `WEB_SHELL_HOME` and `WEB_SHELL_SSH_CONFIG` as absolute paths. A relative
one is resolved against the directory `serve` or `enroll` is started in, so the
two can end up with different homes and the server never sees the code.

### Nix package

`nix/package.nix` builds the page and the server into one command, to run the
shell on a Linux machine outside the container. It is built with nixpkgs 25.11:

```
nix-build -E 'with import <nixpkgs> {}; callPackage ./nix/package.nix {}'
result/bin/web-shell serve
result/bin/web-shell enroll   # prints a one-time code and the address to enter it at
```

Both read the settings above. Run `enroll` as the account the server runs as and
with the server's settings, so the code lands where the server looks and the
address is the one the browser uses.

Start the server from a login shell of that account: it takes `bash`, `ssh`,
coreutils and `find` from its `PATH`.

After a change to `pnpm-lock.yaml`, set `hash` in `nix/package.nix` to `""`,
build, and copy in the hash the error prints.

## Environment of a session

A session does not start with everything the server has set. The agent runs a
login bash with only these variables and keeps what it exports: `HOME`, `USER`,
`LOGNAME`, `SHELL`, `PATH`, `LANG`, `LANGUAGE`, `LC_*`, `TZ`, `MAIL`,
`XDG_RUNTIME_DIR` and `SSH_AUTH_SOCK`. On the local machine their values come
from the server, on a remote one from the ssh login. `TERM` and `COLORTERM` are
always `xterm-256color` and `truecolor`.

To give every session a variable, export it in the account's bash profile. The
profile is read once per connection to a machine, so new sessions see an edit
after a reconnect, or after a server restart for the local machine.

## Remote machines

Every `Host` alias of the ssh config of the account the server runs as is
offered as a machine; wildcard patterns are skipped and `Include` is followed.
The config is read when the server starts. A machine connects when a session is
opened on it, and needs bash 4.2 or later and coreutils there. The agent script
travels over the connection and leaves nothing installed. Two more programs are
used where they exist:

- `find` removes the sessions abandoned for 30 days, and GNU `find` counts what a folder
  holds before Files deletes it. Without it the sessions stay, and the question says that
  it could not count.
- `ps` matters only without `/proc`: it finds the program in the foreground, so
  that a signal reaches one that has a process group of its own.

How the connection behaves:

- One ssh connection per machine carries the agent and every block. Its control
  socket lives in `$WEB_SHELL_HOME/ssh`, or in a private directory under `/tmp`
  when that path is too long for a socket.
- ssh runs in batch mode and never prompts: the login needs a key without a
  passphrase or a running ssh agent. An unknown host key is never accepted on
  the server's behalf: connect once from a terminal on the server's machine.
- When the connection drops, running blocks end and the machine shows as
  disconnected; the next command reconnects and the sessions keep their
  directory and variables.
- Errors name the machine by its alias alone.
- What stays on a machine: the agent's scripts in a private directory under
  `$XDG_RUNTIME_DIR`, else `$TMPDIR`, else `/tmp`, removed when the agent ends,
  and beside it `web-shell-sessions.<id>`, one directory per session with its
  directory, aliases, functions and exported variables, which can hold secrets.
  It goes when the server disconnects from the machine or the session is closed. After
  a lost connection or a server restart the next connection finds it again
  (the id is kept in `$WEB_SHELL_HOME/agent-client-seed`) and removes the
  sessions the server no longer has. A directory nothing touched for 30 days is
  removed by the next agent of that account, whatever server started it.

## Gate

```
docker compose exec app pnpm check
```
