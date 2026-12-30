# web-shell agent. Started as `bash --noprofile --norc agent.bash`, or piped into
# `bash --noprofile --norc -s` with the requests following the script on the same stdin.
# Needs bash 4.2 or later and coreutils.
#
# Request: one line, `<id> <deadline-ms> <field>...`; the first field names the request. A field is
# `_` followed by its bytes, percent-encoded outside [A-Za-z0-9_./,:@+=-], or `@` followed by its
# bytes in base64, which the worker gets as the path of a file that holds them: a program takes no
# argument over 128 kB.
# Reply: `<id> <ok|error|timeout> <length>` and a newline, then <length> bytes of payload.

agent_main() {
  agent_take_streams
  agent_make_runtime_directory || exit 1
  trap agent_clean_up EXIT
  trap 'exit 129' HUP
  trap 'exit 130' INT
  trap 'exit 141' PIPE
  trap 'exit 143' TERM
  agent_write_scripts
  agent_serve
  if [[ -n ${agent_goodbye:-} || ! -e $agent_runtime/keep-sessions-when-cut-off ]]; then
    agent_remove_kept_sessions
  fi
}

agent_take_streams() {
  exec {agent_requests}<&0 {agent_replies}>&1 </dev/null >/dev/null
}

agent_make_runtime_directory() {
  local base=${XDG_RUNTIME_DIR:-}
  [[ -n $base && -d $base && -w $base ]] || base=${TMPDIR:-/tmp}
  agent_runtime=$(mktemp -d "$base/web-shell.XXXXXXXXXX") || return 1
  chmod 700 -- "$agent_runtime"
}

# Sessions kept for a client live beside the runtime directory, so that an agent killed after a
# timeout leaves them to the next agent of the same client. An agent whose input ends removes them,
# unless its client asked to keep them when the input is cut off, as a lost connection does; then
# the client's goodbye removes them, or the next agent of that client drops the sessions it is not
# told to keep, or an agent of any client removes them once they lie untouched for 30 days.
agent_remove_kept_sessions() {
  [[ -L $agent_runtime/sessions ]] && rm -rf -- "$(readlink -- "$agent_runtime/sessions")"
}

agent_clean_up() {
  [[ -n ${agent_worker:-} ]] && kill -TERM "$agent_worker" 2>/dev/null
  [[ -n ${agent_runtime:-} ]] && rm -rf -- "$agent_runtime"
}

agent_write_scripts() {
  agent_write_script worker.bash 'agent_worker_main "$@"' \
    $(compgen -A function agent_) $(compgen -A function __ws_state_)
  agent_write_script launcher.bash "$(agent_launcher_trailer)" \
    $(compgen -A function __ws_state_) $(compgen -A function __ws_block_)
  agent_write_script in-session.bash '__ws_session_main "$@"' \
    $(compgen -A function __ws_state_) $(compgen -A function __ws_session_)
  agent_write_script completer.bash "$(agent_completer_trailer)" \
    $(compgen -A function __ws_state_) $(compgen -A function __ws_complete_)
}

agent_write_script() {
  local name=$1 trailer=$2
  shift 2
  {
    declare -f -- "$@"
    printf '%s\n' "$trailer"
  } >"$agent_runtime/$name"
}

# The state is saved right after the line, as the line may have replaced the EXIT trap, and on the
# eval's own input line, which a `set -v` the line turned on no longer echoes.
agent_launcher_trailer() {
  printf '%s\n' \
    '__ws_block_begin "$@"' \
    'builtin set --' \
    'builtin eval "$__ws_block_line"; { __ws_block_status=$?; builtin set +o xtrace +o verbose; } 2>/dev/null; __ws_block_end'
}

agent_completer_trailer() {
  printf '%s\n' \
    '__ws_complete_prepare "$@"' \
    'builtin set --' \
    'if [[ -n $__ws_complete_library ]]; then builtin source "$__ws_complete_library"; fi </dev/null >/dev/null 2>&1' \
    'compopt() { __ws_complete_record_options "$@"; }' \
    '__ws_complete_answer'
}

agent_serve() {
  local request
  while IFS= read -r -u "$agent_requests" request; do
    agent_answer "$request"
  done
}

agent_answer() {
  local -a fields arguments=() files=()
  local field value escape='\x'
  IFS=' ' read -r -a fields <<<"$1"
  local id=${fields[0]:-} deadline=${fields[1]:-}
  if ! [[ $id =~ ^[0-9]+$ && $deadline =~ ^[0-9]+$ ]]; then
    printf 'malformed request\n' >"$agent_runtime/reply-errors"
    agent_send "${id//[^0-9]/}" error "$agent_runtime/reply-errors"
    return
  fi
  for field in "${fields[@]:2}"; do
    if [[ $field == @* ]]; then
      value=$agent_runtime/field-${#arguments[@]}
      files+=("$value")
      arguments+=("$value")
      agent_write_field "${field#@}" "$value" && continue
      rm -f -- "${files[@]}"
      agent_send "$id" error "$agent_runtime/reply-errors"
      return
    fi
    field=${field#_}
    printf -v value '%b' "${field//[%]/$escape}"
    arguments+=("$value")
  done
  if [[ ${arguments[0]:-} == goodbye ]]; then
    agent_goodbye=1
    agent_send "$id" ok /dev/null
    return
  fi
  agent_run_worker "$deadline" "${arguments[@]}"
  ((${#files[@]} == 0)) || rm -f -- "${files[@]}"
  agent_reply "$id" "$agent_worker_status"
}

agent_write_field() {
  printf '%s' "$1" | base64 -d >"$2" 2>"$agent_runtime/reply-errors"
}

agent_run_worker() {
  timeout -k 1 "$(agent_seconds "$1")" "$BASH" --noprofile --norc "$agent_runtime/worker.bash" "$agent_runtime" "$@" \
    </dev/null >"$agent_runtime/reply" 2>"$agent_runtime/reply-errors" &
  agent_worker=$!
  wait "$agent_worker"
  agent_worker_status=$?
  agent_worker=
}

agent_seconds() {
  printf '%d.%03d' $(($1 / 1000)) $(($1 % 1000))
}

agent_seconds_within_deadline() {
  local limit=$((agent_deadline_ms - 300))
  ((limit > 0)) || limit=1
  agent_seconds $(($1 < limit ? $1 : limit))
}

agent_reply() {
  case $2 in
    0) agent_send "$1" ok "$agent_runtime/reply" ;;
    124 | 137) agent_send "$1" timeout "$agent_runtime/reply-errors" ;;
    *) agent_send "$1" error "$agent_runtime/reply-errors" ;;
  esac
}

agent_send() {
  local length
  length=$(wc -c <"$3")
  printf '%s %s %d\n' "${1:-0}" "$2" "$length" >&"$agent_replies"
  cat -- "$3" >&"$agent_replies"
}

agent_worker_main() {
  agent_runtime=$1
  agent_deadline_ms=$2
  local request=$3
  shift 3
  case $request in
    hello) agent_hello "$@" ;;
    echo-fields) printf '%s\0' "$@" ;;
    facts) agent_facts ;;
    open-session) agent_open_session "$1" ;;
    resume-session) agent_resume_session "$1" ;;
    close-session) agent_close_session "$1" ;;
    signal-block) agent_signal_block "$1" "$2" ;;
    session-cwd) agent_in_session "$1" cwd ;;
    list-directory) agent_in_session "$1" list "$2" 5000 ;;
    browse-directory) agent_browse_directory "$1" "$2" ;;
    measure-folder) agent_measure_folder "$1" "$2" ;;
    read-file) agent_read_file "$1" "$2" ;;
    stat-file) agent_stat_file "$1" ;;
    read-text-file) agent_read_text_file "$1" "$2" ;;
    write-file) agent_write_file "$1" "$2" "$3" ;;
    make-directory) agent_make_directory "$1" ;;
    complete) agent_complete "$@" ;;
    capture) agent_capture "$@" ;;
    *)
      printf 'unknown request %q\n' "$request" >&2
      return 2
      ;;
  esac
}

agent_hello() {
  local client=${1:-} sessions=$agent_runtime/sessions
  if [[ ${2:-} == keep-when-cut-off ]]; then
    : >"$agent_runtime/keep-sessions-when-cut-off" || return
  fi
  if [[ ! -e $sessions ]]; then
    if [[ -n $client ]]; then
      agent_link_kept_sessions "$client" || return
      agent_remove_sessions_not_in_use "$sessions" "${@:3}"
    else
      mkdir -m 700 -- "$sessions" || return
    fi
  fi
  mkdir -p -m 700 -- "$sessions/blocks" || return
  agent_remove_abandoned_kept_sessions
  printf '%s\0' "$agent_runtime" "$BASH" "$BASH_VERSION" "$(cd -P -- "$sessions" && pwd)"
}

agent_link_kept_sessions() {
  local pattern='^[0-9a-f]{1,64}$' kept=${agent_runtime%/*}/web-shell-sessions.$1
  if ! [[ $1 =~ $pattern ]]; then
    printf 'invalid client id\n' >&2
    return 1
  fi
  mkdir -m 700 -- "$kept" 2>/dev/null
  if ! [[ -d $kept && ! -L $kept && -O $kept ]]; then
    printf '%s is not a directory of this user\n' "$kept" >&2
    return 1
  fi
  chmod 700 -- "$kept" && touch -- "$kept" && ln -s -- "$kept" "$agent_runtime/sessions"
}

# A session the client does not name was opened by an earlier server process, which is gone.
agent_remove_sessions_not_in_use() {
  local sessions=$1 entry name pattern='^[0-9a-f]{1,128}$'
  shift
  local -A in_use=()
  for name in "$@"; do in_use[$name]=1; done
  for entry in "$sessions"/*; do
    name=${entry##*/}
    [[ $name =~ $pattern && -z ${in_use[$name]:-} ]] && rm -rf -- "$entry"
  done
  return 0
}

# Kept sessions of a client that never came back: nothing in them changed for 30 days and no
# running agent uses them.
agent_remove_abandoned_kept_sessions() {
  local base=${agent_runtime%/*} kept recent pattern='/web-shell-sessions\.[0-9a-f]{1,64}$'
  for kept in "$base"/web-shell-sessions.*; do
    [[ $kept =~ $pattern && -d $kept && ! -L $kept && -O $kept ]] || continue
    agent_is_kept_sessions_in_use "$base" "$kept" && continue
    recent=$(find "$kept" -mtime -30 -print -quit 2>/dev/null) || continue
    [[ -z $recent ]] && rm -rf -- "$kept"
  done
  return 0
}

agent_is_kept_sessions_in_use() {
  local link
  for link in "$1"/web-shell.*/sessions; do
    [[ -L $link && $(readlink -- "$link") == "$2" ]] && return 0
  done
  return 1
}

agent_facts() {
  agent_ensure_login_environment || return
  local library
  library=$(agent_completion_library)
  (
    source "$agent_runtime/login-environment.bash"
    printf '%s\0' "$(uname -n)" "$(id -un)" "$HOME" "$(agent_os_name)" "$(uname -sr)" \
      "$(uname -m)" "$BASH_VERSION" "$library" \
      "$(agent_has_command carapace)" "$(agent_has_command fish)"
  )
  agent_command_names
}

agent_os_name() {
  local line pretty= name=
  if [[ -r /etc/os-release ]]; then
    while IFS= read -r line || [[ -n $line ]]; do
      case $line in
        PRETTY_NAME=*) pretty=$(agent_os_release_value "${line#PRETTY_NAME=}") ;;
        NAME=*) name=$(agent_os_release_value "${line#NAME=}") ;;
      esac
    done </etc/os-release
  fi
  printf '%s' "${pretty:-${name:-$(uname -s)}}"
}

agent_os_release_value() {
  local value=${1#[\"\']}
  printf '%s' "${value%[\"\']}"
}

agent_has_command() {
  if type -P -- "$1" >/dev/null; then printf 1; else printf 0; fi
}

agent_command_names() {
  env -i "$BASH" --noprofile --norc -c 'builtin source "$1" && builtin compgen -c' \
    web-shell-commands "$agent_runtime/login-environment.bash" 2>/dev/null |
    LC_ALL=C sort -u | tr '\n' '\0'
}

agent_ensure_login_environment() {
  local file=$agent_runtime/login-environment.bash
  [[ -s $file ]] && return 0
  local draft=$file.$$
  agent_dump_environment "$draft" -l
  [[ -s $draft ]] || agent_dump_environment "$draft" --noprofile --norc
  [[ -s $draft ]] || return 1
  printf '%s\n' 'export TERM=xterm-256color' 'export COLORTERM=truecolor' >>"$draft"
  mv -f -- "$draft" "$file"
}

agent_dump_environment() {
  local draft=$1 name
  shift
  local -a kept=()
  for name in HOME USER LOGNAME SHELL PATH LANG LANGUAGE TZ MAIL XDG_RUNTIME_DIR SSH_AUTH_SOCK \
    $(compgen -A variable LC_); do
    [[ -n ${!name+set} ]] && kept+=("$name=${!name}")
  done
  timeout -k 1 "$(agent_seconds_within_deadline 10000)" env -i "${kept[@]}" "$BASH" "$@" -c \
    "$(declare -f __ws_state_print_exports __ws_state_exported_names)"$'\n''__ws_state_print_exports >"$1"' \
    web-shell-login "$draft" </dev/null >/dev/null 2>&1
}

agent_completion_library() {
  local cache=$agent_runtime/completion-library
  if [[ ! -f $cache ]]; then
    (
      source "$agent_runtime/login-environment.bash"
      agent_find_completion_library
    ) >"$cache.$$"
    mv -f -- "$cache.$$" "$cache"
  fi
  printf '%s' "$(<"$cache")"
}

agent_find_completion_library() {
  local candidate directory
  local -a directories candidates=(
    /usr/share/bash-completion/bash_completion
    /usr/local/share/bash-completion/bash_completion
    /etc/bash_completion
  )
  IFS=: read -r -a directories <<<"${XDG_DATA_DIRS:-}"
  for directory in "${directories[@]}"; do
    [[ -n $directory ]] && candidates+=("$directory/bash-completion/bash_completion")
  done
  candidates+=(
    "$HOME/.nix-profile/share/bash-completion/bash_completion"
    /run/current-system/sw/share/bash-completion/bash_completion
  )
  for candidate in "${candidates[@]}"; do
    if [[ -f $candidate && -r $candidate ]]; then
      printf '%s' "$candidate"
      return 0
    fi
  done
  agent_find_completion_library_in_files /etc/bashrc /etc/profile.d/bash_completion.sh
}

agent_find_completion_library_in_files() {
  local file line path pattern='(/[^[:space:]"'\'';]*/bash_completion(\.sh)?)'
  for file in "$@"; do
    [[ -r $file ]] || continue
    while IFS= read -r line || [[ -n $line ]]; do
      [[ $line =~ $pattern ]] || continue
      path=${BASH_REMATCH[1]}
      agent_resolve_completion_library "$path" && return 0
    done <"$file"
  done
  return 1
}

agent_resolve_completion_library() {
  local wrapper_suffix=/etc/profile.d/bash_completion.sh
  case $1 in
    *"$wrapper_suffix")
      agent_print_readable_file "${1%"$wrapper_suffix"}/share/bash-completion/bash_completion" ||
        agent_find_completion_library_in_wrapper "$1"
      ;;
    *.sh) agent_find_completion_library_in_wrapper "$1" ;;
    *) agent_print_readable_file "$1" ;;
  esac
}

agent_find_completion_library_in_wrapper() {
  local line pattern='(/[^[:space:]"'\'';]*/bash_completion)([[:space:]"'\'';]|$)'
  [[ -r $1 ]] || return 1
  while IFS= read -r line || [[ -n $line ]]; do
    [[ $line =~ $pattern ]] && agent_print_readable_file "${BASH_REMATCH[1]}" && return 0
  done <"$1"
  return 1
}

agent_print_readable_file() {
  [[ -f $1 && -r $1 ]] && printf '%s' "$1"
}

agent_select_session() {
  local pattern='^[0-9a-f]{1,128}$'
  if ! [[ $1 =~ $pattern ]]; then
    printf 'invalid session id\n' >&2
    return 1
  fi
  agent_session=$agent_runtime/sessions/$1
}

agent_select_existing_session() {
  agent_select_session "$1" || return
  if [[ ! -f $agent_session/exports.bash ]]; then
    printf 'unknown session\n' >&2
    return 1
  fi
}

agent_open_session() {
  agent_select_session "$1" || return
  agent_ensure_login_environment || return
  local home=~
  rm -rf -- "$agent_session"
  mkdir -m 700 -- "$agent_session" || return
  cp -- "$agent_runtime/login-environment.bash" "$agent_session/exports.bash" || return
  : >"$agent_session/functions.bash"
  : >"$agent_session/aliases.bash"
  printf 'builtin cd -- %q\n' "$home" >"$agent_session/cwd.bash"
  printf '%s' "$home"
}

agent_resume_session() {
  agent_select_session "$1" || return
  if [[ -f $agent_session/exports.bash ]]; then
    printf kept
  else
    agent_open_session "$1" >/dev/null && printf reset
  fi
}

agent_close_session() {
  agent_select_session "$1" && rm -rf -- "$agent_session"
}

agent_signal_block() {
  local block=$1 signal=$2 launcher
  if ! [[ $block =~ ^[0-9a-f]{1,64}$ && $signal =~ ^(INT|TERM|HUP|KILL|QUIT)$ ]]; then
    printf 'invalid block signal\n' >&2
    return 1
  fi
  local launcher_file=$agent_runtime/sessions/blocks/$block
  [[ -f $launcher_file ]] && launcher=$(<"$launcher_file")
  if ! [[ $launcher =~ ^[0-9]+$ ]]; then
    printf 'the block is not running\n' >&2
    return 3
  fi
  if [[ $signal == INT ]]; then
    agent_interrupt_whole_line "$launcher"
  else
    agent_signal_foreground_job "$signal" "$launcher"
  fi
}

agent_interrupt_whole_line() {
  trap "agent_stop_rest_of_paused_line $1" EXIT
  trap 'trap "" TERM; exit 143' TERM
  agent_signal_launcher STOP "$1"
  agent_signal_foreground_job INT "$1"
}

agent_stop_rest_of_paused_line() {
  trap '' TERM
  agent_signal_launcher URG "$1"
  agent_signal_launcher CONT "$1"
}

agent_signal_foreground_job() {
  local signal=$1 launcher=$2 group
  group=$(agent_terminal_foreground_group "$launcher")
  kill -s "$signal" -- "-${group:-$launcher}" 2>/dev/null ||
    kill -s "$signal" -- "-$launcher" 2>/dev/null ||
    kill -s "$signal" -- "$launcher"
}

agent_signal_launcher() {
  kill -s "$1" -- "$2" 2>/dev/null || true
}

agent_terminal_foreground_group() {
  local stat fields
  if stat=$(<"/proc/$1/stat") 2>/dev/null; then
    read -r -a fields <<<"${stat##*) }"
    ((fields[5] > 0)) && printf '%s' "${fields[5]}"
  else
    ps -o tpgid= -p "$1" 2>/dev/null | tr -d ' '
  fi
}

agent_in_session() {
  agent_select_existing_session "$1" || return
  shift
  "$BASH" --noprofile --norc "$agent_runtime/in-session.bash" "$agent_session" "$@"
}

agent_complete() {
  agent_select_existing_session "$1" || return
  shift
  local library answer=$agent_runtime/answer.$$
  library=$(agent_completion_library)
  if timeout -k 1 "$(agent_seconds_within_deadline 3000)" "$BASH" --noprofile --norc "$agent_runtime/completer.bash" \
    "$agent_session" "$library" "$@" </dev/null >"$answer" 2>/dev/null; then
    cat -- "$answer"
  else
    printf '%s\0' '' 0 0 0
  fi
  rm -f -- "$answer"
}

agent_capture() {
  local session=$1 cwd=$2 timeout_ms=$3 max_bytes=$4 output status timed_out=0
  shift 4
  if ! [[ $timeout_ms =~ ^[0-9]+$ && $max_bytes =~ ^[0-9]+$ && $# -gt 0 ]]; then
    printf 'invalid capture\n' >&2
    return 1
  fi
  if [[ -n $session ]]; then
    agent_select_existing_session "$session" || return
  else
    agent_session=
  fi
  output=$agent_runtime/capture.$$
  agent_run_captured "$(agent_seconds_within_deadline "$timeout_ms")" "$cwd" "$@" </dev/null 2>/dev/null |
    head -c "$max_bytes" >"$output"
  status=${PIPESTATUS[0]}
  [[ $status == 124 || $status == 137 ]] && timed_out=1
  printf '%d\0%d\0' "$status" "$timed_out"
  cat -- "$output"
  rm -f -- "$output"
}

agent_browse_directory() {
  local path=$1 limit=$2 name
  local -a names
  if ! cd -- "$path" 2>/dev/null || ! [[ -r . ]]; then
    agent_print_why_unopened "$path"
    return 0
  fi
  shopt -s dotglob nullglob
  shopt -u failglob nocaseglob
  names=(*)
  printf 'listed\0%d\0' "${#names[@]}"
  names=("${names[@]:0:limit}")
  for name in "${names[@]}"; do
    agent_print_entry_kind "$name"
    printf '%s\0' "$name"
  done
  printf '\0'
  agent_print_sizes_and_times "${names[@]/#/./}"
}

agent_print_why_unopened() {
  if [[ -d $1 ]]; then
    printf 'denied\0'
  elif [[ -e $1 || -L $1 ]]; then
    printf 'not-a-directory\0'
  else
    printf 'missing\0'
  fi
}

agent_print_entry_kind() {
  local kind=o
  if [[ -d $1 ]]; then kind=d; elif [[ -f $1 ]]; then kind=f; fi
  [[ -L $1 ]] && kind+=l
  printf '%s\0' "$kind"
}

agent_print_sizes_and_times() {
  local start
  for ((start = 0; start < $#; start += 500)); do
    stat -L --printf '%n\0%s\0%Y\0' -- "${@:start + 1:500}" 2>/dev/null
  done
  return 0
}

agent_measure_folder() {
  if ! [[ -d $1 && -r $1 && -x $1 ]]; then
    agent_print_why_unopened "$1"
    return 0
  fi
  local kind size left=$2 files=0 folders=0 bytes=0 whole=0
  while read -r kind size; do
    [[ -n $size ]] || continue
    if [[ $kind == ended ]]; then
      ((size != 0)) || whole=1
      break
    fi
    ((left-- > 0)) || break
    if [[ $kind == d ]]; then ((folders += 1)); else ((files += 1, bytes += size)); fi
  done < <(
    timeout -k 1 "$(agent_seconds_within_deadline 3000)" \
      find -H "$1" -mindepth 1 -printf '%y %s\n' 2>/dev/null
    printf '\nended %d\n' "$?"
  )
  printf 'measured\0%d\0%d\0%d\0%d\0' "$files" "$folders" "$bytes" "$whole"
}

agent_read_file() {
  local path=$1 limit=$2
  if ! [[ -f $path && -r $path ]]; then
    agent_print_why_unread "$path"
    return 0
  fi
  printf 'read\0'
  head -c "$limit" <"$path"
}

agent_print_why_unread() {
  if [[ -f $1 ]]; then
    printf 'denied\0'
  elif [[ -e $1 || -L $1 ]]; then
    printf 'not-a-file\0'
  else
    printf 'missing\0'
  fi
}

agent_stat_file() {
  if ! [[ -e $1 ]]; then
    agent_print_why_absent "$1"
    return 0
  fi
  local kind=other
  if [[ -d $1 ]]; then kind=directory; elif [[ -f $1 ]]; then kind=file; fi
  local size time
  size=$(stat -L --printf '%s' -- "$1") && time=$(agent_time_of "$1") || return
  printf 'found\0%s\0%s\0%s\0' "$kind" "$size" "$time"
}

agent_read_text_file() {
  if ! [[ -f $1 && -r $1 ]]; then
    agent_print_why_not_a_text_file "$1"
    return 0
  fi
  agent_print_time_and_text "$2" <"$1"
}

agent_print_time_and_text() {
  local time
  time=$(agent_time_of -) || return
  printf 'read\0%s\0' "$time"
  head -c "$1"
}

# Writes beside the file and swaps the new one in, so that a reader and a full disk never see half
# of it. The answers before that leave the file as it was.
agent_write_file() {
  local path=$1 expected=$2 text=$3 target folder time
  if ! target=$(readlink -nf -- "$path" && printf /); then
    agent_print_why_absent "$path"
    return 0
  fi
  target=${target%/}
  folder=${target%/*}/
  if [[ -e $target && ! -f $target ]]; then
    agent_print_why_not_a_text_file "$target"
    return 0
  fi
  if ! [[ -w $folder && -x $folder ]] || [[ -e $target && ! -w $target ]]; then
    printf 'denied\0'
    return 0
  fi
  agent_print_conflict "$target" "$expected" && return 0
  trap 'rm -f -- "${agent_new_file:-}"' EXIT
  trap 'exit 143' TERM
  agent_new_file=$(mktemp -- "$folder.web-shell.XXXXXXXXXX") || return
  cat -- "$text" >"$agent_new_file" || return
  agent_give_owner_and_mode "$target" "$agent_new_file" || return
  time=$(agent_time_of "$agent_new_file") || return
  if [[ $(readlink -nf -- "$path" && printf /) != "$target/" ]]; then
    printf 'changed\0'
    return 0
  fi
  agent_print_conflict "$target" "$expected" && return 0
  mv -fT -- "$agent_new_file" "$target" || return
  printf 'written\0%s\0' "$time"
}

agent_print_conflict() {
  case $2 in
    anything) return 1 ;;
    absent)
      [[ -e $1 ]] || return 1
      printf 'exists\0'
      ;;
    *)
      [[ $(agent_time_of "$1" 2>/dev/null) != "$2" ]] || return 1
      printf 'changed\0'
      ;;
  esac
}

# A new file is readable as the umask says. One whose group this account cannot give away grants
# that group no more than everybody has: its bits were meant for the group of the old file.
agent_give_owner_and_mode() {
  if ! [[ -e $1 ]]; then
    chmod =rw -- "$2"
    return
  fi
  local group_kept=1
  chown --reference="$1" -- "$2" 2>/dev/null || chgrp --reference="$1" -- "$2" 2>/dev/null || group_kept=
  cp --attributes-only --preserve=mode -- "$1" "$2" || return
  [[ -n $group_kept ]] || chmod g=o -- "$2"
}

agent_make_directory() {
  if [[ -e $1 && ! -d $1 ]]; then
    printf 'exists\0'
    return 0
  fi
  local parent
  parent=$(agent_nearest_existing "$1" && printf /)
  parent=${parent%/}
  if [[ -d $parent && ! -d $1 ]] && ! [[ -w $parent && -x $parent ]]; then
    printf 'denied\0'
    return 0
  fi
  mkdir -p -- "$1" || return
  printf 'made\0'
}

agent_print_why_not_a_text_file() {
  if [[ -d $1 ]]; then
    printf 'is-a-directory\0'
  elif [[ -f $1 ]]; then
    printf 'denied\0'
  elif [[ -e $1 ]]; then
    printf 'not-a-file\0'
  else
    agent_print_why_absent "$1"
  fi
}

agent_print_why_absent() {
  local nearest
  nearest=$(agent_nearest_existing "$1" && printf /)
  nearest=${nearest%/}
  if [[ -d $nearest && ! -x $nearest ]]; then
    printf 'denied\0'
  else
    printf 'missing\0'
  fi
}

agent_nearest_existing() {
  local path=$1
  while [[ $path == */* && ! -e $path ]]; do path=${path%/*}; done
  printf '%s' "${path:-/}"
}

agent_time_of() {
  local time digits
  time=$(LC_ALL=C stat -L --printf '%.6Y' -- "$1") || return
  digits=${time//[!0-9]/}
  [[ $time == -* ]] && printf '-'
  printf '%d' "$((10#$digits))"
}

agent_run_captured() {
  local seconds=$1
  shift
  if [[ -n $agent_session ]]; then
    timeout -k 1 "$seconds" "$BASH" --noprofile --norc "$agent_runtime/in-session.bash" \
      "$agent_session" exec "$@"
  else
    timeout -k 1 "$seconds" "$BASH" --noprofile --norc -c \
      'if [[ -n $1 ]]; then builtin cd -- "$1" || builtin exit 126; fi; builtin shift; builtin exec -- "$@"' \
      web-shell-capture "$@"
  fi
}

# Everything below runs inside the user's session, where the user's own functions, aliases and
# variables are loaded: builtins are called through `builtin` and every name starts with `__ws_`.

__ws_state_forget_inherited() {
  local __ws_name IFS=$' \t\n'
  for __ws_name in $(builtin compgen -e); do
    case $__ws_name in
      SHLVL | PWD | OLDPWD | _) ;;
      *) builtin unset -v -- "$__ws_name" 2>/dev/null ;;
    esac
  done
  for __ws_name in $(builtin compgen -A function); do
    [[ $__ws_name == __ws_* ]] || builtin unset -f -- "$__ws_name"
  done
}

__ws_state_load() {
  builtin source "$1/exports.bash"
  builtin source "$1/functions.bash"
  builtin source "$1/aliases.bash"
  builtin source "$1/cwd.bash" 2>/dev/null || builtin cd -- "${HOME:-/}"
}

__ws_state_remember_commands() {
  builtin hash mv mkdir rmdir rm sleep env 2>/dev/null
  __ws_state_bash=$BASH
  __ws_state_mv=${BASH_CMDS[mv]:-mv}
  __ws_state_mkdir=${BASH_CMDS[mkdir]:-mkdir}
  __ws_state_rmdir=${BASH_CMDS[rmdir]:-rmdir}
  __ws_state_rm=${BASH_CMDS[rm]:-rm}
  __ws_state_sleep=${BASH_CMDS[sleep]:-sleep}
  __ws_state_env=${BASH_CMDS[env]:-env}
}

__ws_state_remember_loaded() {
  local __ws_name IFS=$' \t\n'
  __ws_state_loaded_cwd=$PWD
  builtin declare -gA __ws_state_loaded_exports __ws_state_loaded_functions __ws_state_loaded_aliases
  for __ws_name in $(__ws_state_exported_names); do
    __ws_state_loaded_exports[$__ws_name]=${!__ws_name}
  done
  for __ws_name in $(__ws_state_function_names); do
    __ws_state_loaded_functions[$__ws_name]=$(builtin declare -f -- "$__ws_name")
  done
  for __ws_name in "${!BASH_ALIASES[@]}"; do
    __ws_state_loaded_aliases[$__ws_name]=${BASH_ALIASES[$__ws_name]}
  done
}

__ws_state_save_changes() {
  builtin set +o errexit +o nounset +o xtrace +o verbose
  local IFS=$' \t\n' __ws_state=$1
  [[ -d $__ws_state ]] || builtin return 0
  __ws_state_collect_changes
  [[ -n $__ws_state_changes || $PWD != "$__ws_state_loaded_cwd" ]] || builtin return 0
  __ws_state_lock "$__ws_state"
  if [[ $PWD != "$__ws_state_loaded_cwd" ]]; then
    __ws_state_write "$__ws_state/cwd.bash" __ws_state_print_cwd
  fi
  if [[ -n $__ws_state_changes ]]; then
    __ws_state_merge "$__ws_state"
  fi
  __ws_state_unlock "$__ws_state"
}

__ws_state_collect_changes() {
  __ws_state_changes=
  __ws_state_collect_export_changes
  __ws_state_collect_function_changes
  __ws_state_collect_alias_changes
}

__ws_state_collect_export_changes() {
  local __ws_name
  local -A __ws_present=()
  for __ws_name in $(__ws_state_exported_names); do
    __ws_present[$__ws_name]=1
    [[ ${__ws_state_loaded_exports[$__ws_name]+set} &&
      ${__ws_state_loaded_exports[$__ws_name]} == "${!__ws_name}" ]] ||
      __ws_state_note_change 'builtin export %s=%q' "$__ws_name" "${!__ws_name}"
  done
  for __ws_name in "${!__ws_state_loaded_exports[@]}"; do
    [[ ${__ws_present[$__ws_name]+set} ]] || __ws_state_note_change 'builtin unset -v -- %q' "$__ws_name"
  done
}

__ws_state_collect_function_changes() {
  local __ws_name __ws_definition
  local -A __ws_present=()
  for __ws_name in $(__ws_state_function_names); do
    __ws_present[$__ws_name]=1
    __ws_definition=$(builtin declare -f -- "$__ws_name")
    [[ ${__ws_state_loaded_functions[$__ws_name]+set} &&
      ${__ws_state_loaded_functions[$__ws_name]} == "$__ws_definition" ]] ||
      __ws_state_note_change '%s' "$__ws_definition"
  done
  for __ws_name in "${!__ws_state_loaded_functions[@]}"; do
    [[ ${__ws_present[$__ws_name]+set} ]] || __ws_state_note_change 'builtin unset -f -- %q' "$__ws_name"
  done
}

__ws_state_collect_alias_changes() {
  local __ws_name
  for __ws_name in "${!BASH_ALIASES[@]}"; do
    [[ ${__ws_state_loaded_aliases[$__ws_name]+set} &&
      ${__ws_state_loaded_aliases[$__ws_name]} == "${BASH_ALIASES[$__ws_name]}" ]] ||
      __ws_state_note_change 'builtin alias -- %q' "$__ws_name=${BASH_ALIASES[$__ws_name]}"
  done
  for __ws_name in "${!__ws_state_loaded_aliases[@]}"; do
    [[ ${BASH_ALIASES[$__ws_name]+set} ]] || __ws_state_note_change 'builtin unalias -- %q' "$__ws_name"
  done
}

__ws_state_note_change() {
  local __ws_change
  builtin printf -v __ws_change "$1" "${@:2}"
  __ws_state_changes+=$__ws_change$'\n'
}

# Blocks of one session end in any order: the lock keeps one block's read, merge and write of the
# state files apart from another's. A lock left by a killed block is taken over after a while.
__ws_state_lock() {
  local __ws_attempt
  for ((__ws_attempt = 0; __ws_attempt < 100; __ws_attempt++)); do
    "$__ws_state_mkdir" -- "$1/lock" 2>/dev/null && builtin return 0
    "$__ws_state_sleep" 0.02
  done
}

__ws_state_unlock() {
  "$__ws_state_rmdir" -- "$1/lock" 2>/dev/null
}

# The merge runs in a clean bash so that nothing of the user's shell (readonly variables, options,
# traps, functions named like builtins) bends how the state files are read back.
__ws_state_merge() {
  "$__ws_state_env" -i "$__ws_state_bash" --noprofile --norc -c \
    "$(builtin declare -f $(builtin compgen -A function __ws_state_))"$'\n''__ws_state_apply_changes "$@"' \
    web-shell-save "$1" "$__ws_state_mv" <<<"$__ws_state_changes" >/dev/null 2>&1
}

__ws_state_apply_changes() {
  local __ws_state=$1 __ws_changes
  __ws_state_mv=$2
  IFS= builtin read -r -d '' __ws_changes
  builtin source "$__ws_state/exports.bash"
  builtin source "$__ws_state/functions.bash"
  builtin source "$__ws_state/aliases.bash"
  builtin eval "$__ws_changes"
  __ws_state_write "$__ws_state/exports.bash" __ws_state_print_exports
  __ws_state_write "$__ws_state/functions.bash" __ws_state_print_functions
  __ws_state_write "$__ws_state/aliases.bash" builtin alias -p
}

__ws_state_write() {
  local __ws_file=$1
  builtin shift
  [[ -d ${__ws_file%/*} ]] || builtin return 0
  "$@" >|"$__ws_file.$$" 2>/dev/null &&
    "${__ws_state_mv:-mv}" -f -- "$__ws_file.$$" "$__ws_file" 2>/dev/null
}

__ws_state_print_cwd() {
  builtin printf 'builtin cd -- %q\n' "$PWD"
}

__ws_state_print_exports() {
  local __ws_name IFS=$' \t\n'
  for __ws_name in $(__ws_state_exported_names); do
    builtin printf 'export %s=%q\n' "$__ws_name" "${!__ws_name}"
  done
}

__ws_state_exported_names() {
  local __ws_name __ws_line IFS=$' \t\n'
  local __ws_readonly_pattern='^declare -[[:alpha:]]+ ([[:alnum:]_]+)'
  local __ws_skipped=' BASHOPTS SHELLOPTS BASHPID BASH_ARGC BASH_ARGV BASH_ARGV0 BASH_COMMAND
    BASH_EXECUTION_STRING BASH_LINENO BASH_SOURCE BASH_SUBSHELL BASH_VERSINFO BASH_VERSION BASH
    BASH_CMDS BASH_ALIASES BASH_REMATCH COMP_WORDBREAKS COLUMNS LINES DIRSTACK EPOCHREALTIME
    EPOCHSECONDS EUID FUNCNAME GROUPS HISTCMD LINENO OLDPWD PIPESTATUS PPID PWD RANDOM SECONDS
    SHLVL SRANDOM UID _ '
  while IFS= builtin read -r __ws_line; do
    [[ $__ws_line =~ $__ws_readonly_pattern ]] && __ws_skipped+="${BASH_REMATCH[1]} "
  done < <(builtin readonly -p)
  for __ws_name in $(builtin compgen -e); do
    [[ $__ws_skipped == *[[:space:]]"$__ws_name"[[:space:]]* || $__ws_name == __ws_* ]] && continue
    builtin printf '%s\n' "$__ws_name"
  done
}

__ws_state_print_functions() {
  local __ws_name IFS=$' \t\n'
  for __ws_name in $(__ws_state_function_names); do
    builtin declare -f -- "$__ws_name"
  done
}

__ws_state_function_names() {
  local __ws_name IFS=$' \t\n'
  for __ws_name in $(builtin compgen -A function); do
    [[ $__ws_name == __ws_* || $__ws_name == compopt ]] || builtin printf '%s\n' "$__ws_name"
  done
}

__ws_block_begin() {
  __ws_block_state=$1
  __ws_block_line=$2
  __ws_block_launcher_file=${3-}
  if [[ ! -f $__ws_block_state/exports.bash ]]; then
    builtin printf 'web-shell: this session is gone\n' >&2
    builtin exit 1
  fi
  if [[ -n $__ws_block_launcher_file ]]; then
    builtin printf '%s\n' "$$" >"$__ws_block_launcher_file"
  fi
  __ws_state_remember_commands
  __ws_state_forget_inherited
  __ws_state_load "$__ws_block_state"
  __ws_state_remember_loaded
  builtin shopt -s expand_aliases
  builtin trap '{ __ws_block_status=$?; builtin set +o xtrace +o verbose; } 2>/dev/null; __ws_block_end' EXIT
  __ws_block_accept_stop_requests
}

# `wait` returns early for every trapped signal, so a line that waits would lose its own interrupt
# trap to the stop request that follows the interrupt.
__ws_block_accept_stop_requests() {
  [[ $__ws_block_line != *wait* ]] || builtin return 0
  builtin trap '{ __ws_block_status=$?; __ws_block_heed_stop_request; } 2>/dev/null; [[ -z $__ws_block_stopping ]] || __ws_block_stop' URG
}

__ws_block_heed_stop_request() {
  __ws_block_stopping=
  [[ -z $(builtin trap -p INT) ]] || builtin return 0
  __ws_block_stopping=1
  builtin set +o xtrace +o verbose
}

__ws_block_stop() {
  __ws_block_save
  if __ws_block_line_traps_exit; then
    __ws_block_run_exit_trap_of_line
    builtin kill -s INT -- "$$"
  fi
  builtin exit "$__ws_block_status"
}

__ws_block_line_traps_exit() {
  [[ $(builtin trap -p EXIT) != *__ws_block_end* ]]
}

# An interrupt that kills the program may have started this trap already, and `exit` would then end
# the shell without its commands.
__ws_block_run_exit_trap_of_line() {
  local __ws_exit_trap
  builtin eval "__ws_exit_trap=($(builtin trap -p EXIT))"
  builtin trap - EXIT
  builtin eval "${__ws_exit_trap[2]-}"
}

__ws_block_end() {
  __ws_block_save
  builtin exit "$__ws_block_status"
}

__ws_block_save() {
  builtin trap '' URG
  [[ -z ${__ws_block_saved-} ]] || builtin return 0
  builtin trap '' INT
  __ws_block_saved=1
  __ws_state_save_changes "$__ws_block_state"
  if [[ -n $__ws_block_launcher_file ]]; then
    "$__ws_state_rm" -f -- "$__ws_block_launcher_file"
  fi
  builtin trap - INT
}

__ws_session_main() {
  local __ws_state=$1 __ws_mode=$2
  builtin shift 2
  __ws_state_forget_inherited
  __ws_state_load "$__ws_state"
  case $__ws_mode in
    cwd) builtin printf '%s' "$PWD" ;;
    list) __ws_session_list "$@" ;;
    exec) __ws_session_exec "$@" ;;
  esac
}

__ws_session_list() {
  local __ws_path=$1 __ws_limit=$2 __ws_entry __ws_count=0
  case $__ws_path in
    '~') __ws_path=$HOME ;;
    '~/'*) __ws_path=$HOME/${__ws_path#'~/'} ;;
    '') __ws_path=. ;;
  esac
  builtin shopt -s dotglob nullglob
  builtin shopt -u failglob nocaseglob
  for __ws_entry in "$__ws_path"/*; do
    ((__ws_count++ < __ws_limit)) || break
    if [[ -d $__ws_entry ]]; then
      builtin printf 'd\0%s\0' "${__ws_entry##*/}"
    else
      builtin printf 'f\0%s\0' "${__ws_entry##*/}"
    fi
  done
}

__ws_session_exec() {
  if [[ -n $1 ]]; then
    builtin cd -- "$1" || builtin exit 126
  fi
  builtin shift
  builtin exec -- "$@"
}

__ws_complete_prepare() {
  __ws_state_forget_inherited
  __ws_state_load "$1"
  builtin exec {__ws_complete_answer_fd}>&1 >/dev/null
  __ws_complete_library=$2
  COMP_LINE=$3$4
  COMP_POINT=${#3}
  COMP_CWORD=$5
  __ws_complete_command=$6
  __ws_complete_current=$7
  __ws_complete_previous=$8
  __ws_complete_word=$9
  COMP_WORDS=("${@:10}")
  COMP_TYPE=9
  COMP_KEY=9
  COMP_WORDBREAKS=$' \t\n"\'><=;|&(:'
  __ws_complete_dequote_like_readline
}

# compgen dequotes a word such as '' or a\ b only once readline is set up, which an
# interactive shell does at start and `bind` does here.
__ws_complete_dequote_like_readline() {
  builtin bind -V >/dev/null 2>&1
}

__ws_complete_answer() {
  __ws_complete_results=()
  if ! __ws_complete_find_spec; then
    builtin printf '%s\0' '' 0 0 1 >&"$__ws_complete_answer_fd"
    builtin return
  fi
  __ws_complete_run_spec
  if ((__ws_complete_status == 124)) && __ws_complete_find_spec; then
    __ws_complete_results=()
    __ws_complete_run_spec
  fi
  __ws_complete_print_answer
}

__ws_complete_find_spec() {
  __ws_complete_read_spec "$__ws_complete_command" && builtin return 0
  __ws_complete_load_spec "$__ws_complete_command"
  __ws_complete_read_spec "$__ws_complete_command" && builtin return 0
  local __ws_text
  __ws_text=$(builtin complete -p -D 2>/dev/null) || builtin return 1
  __ws_complete_parse_spec "$__ws_text"
}

__ws_complete_read_spec() {
  local __ws_text
  [[ -n $1 ]] || builtin return 1
  __ws_text=$(builtin complete -p -- "$1" 2>/dev/null) ||
    __ws_text=$(builtin complete -p -- "${1##*/}" 2>/dev/null) || builtin return 1
  __ws_complete_parse_spec "$__ws_text"
}

__ws_complete_load_spec() {
  if builtin declare -F _comp_load >/dev/null; then
    _comp_load -D -- "$1"
  elif builtin declare -F _completion_loader >/dev/null; then
    _completion_loader "$1"
  fi
} </dev/null >/dev/null 2>&1

__ws_complete_parse_spec() {
  local __ws_rest=${1#complete } __ws_flag __ws_value
  local __ws_with_value="^-([oAFCGWXPS]) ('([^']|'\\\\'')*'|[^ ]+) (.*)\$"
  local __ws_without_value='^-([[:alpha:]]+) (.*)$'
  __ws_complete_function=
  __ws_complete_spec_command=
  __ws_complete_compgen=()
  __ws_complete_option_filenames=0
  __ws_complete_option_nospace=0
  __ws_complete_option_default=0
  __ws_complete_option_bashdefault=0
  __ws_complete_option_dirnames=0
  while :; do
    if [[ $__ws_rest =~ $__ws_with_value ]]; then
      __ws_flag=${BASH_REMATCH[1]}
      __ws_value=${BASH_REMATCH[2]}
      __ws_rest=${BASH_REMATCH[4]}
      __ws_complete_unquote "$__ws_value"
      __ws_complete_take_option "$__ws_flag" "$__ws_complete_unquoted"
    elif [[ $__ws_rest =~ $__ws_without_value ]]; then
      __ws_rest=${BASH_REMATCH[2]}
      __ws_complete_compgen+=("-${BASH_REMATCH[1]}")
    else
      builtin return 0
    fi
  done
}

__ws_complete_unquote() {
  __ws_complete_unquoted=$1
  if [[ $1 == \'*\' ]]; then
    __ws_complete_unquoted=${1:1:${#1}-2}
    __ws_complete_unquoted=${__ws_complete_unquoted//"'\\''"/"'"}
  fi
}

__ws_complete_take_option() {
  case $1 in
    o) __ws_complete_set_option -o "$2" ;;
    F) __ws_complete_function=$2 ;;
    C) __ws_complete_spec_command=$2 ;;
    *) __ws_complete_compgen+=("-$1" "$2") ;;
  esac
}

__ws_complete_record_options() {
  while (($#)); do
    case $1 in
      -o | +o)
        __ws_complete_set_option "$1" "${2:-}"
        builtin shift
        ;;
    esac
    builtin shift
  done
  builtin return 0
}

__ws_complete_set_option() {
  local __ws_enabled=0
  [[ $1 == -o ]] && __ws_enabled=1
  case $2 in
    filenames | nospace | default | bashdefault | dirnames)
      builtin printf -v "__ws_complete_option_$2" '%s' "$__ws_enabled"
      ;;
  esac
}

__ws_complete_run_spec() {
  __ws_complete_status=0
  if ((${#__ws_complete_compgen[@]})); then
    __ws_complete_collect < <(builtin compgen "${__ws_complete_compgen[@]}" -- "$__ws_complete_word" 2>/dev/null)
  fi
  if [[ -n $__ws_complete_function ]]; then
    COMPREPLY=()
    "$__ws_complete_function" "$__ws_complete_command" "$__ws_complete_current" \
      "$__ws_complete_previous" </dev/null >/dev/null 2>&1
    __ws_complete_status=$?
    __ws_complete_results+=("${COMPREPLY[@]}")
  fi
  if [[ -n $__ws_complete_spec_command ]]; then
    __ws_complete_collect < <(__ws_complete_run_command "$__ws_complete_command" \
      "$__ws_complete_current" "$__ws_complete_previous" </dev/null 2>/dev/null)
  fi
}

__ws_complete_run_command() {
  builtin export COMP_LINE COMP_POINT COMP_TYPE COMP_KEY
  builtin eval "$__ws_complete_spec_command"' "$@"'
}

__ws_complete_collect() {
  local __ws_line
  while IFS= builtin read -r __ws_line; do
    __ws_complete_results+=("$__ws_line")
  done
}

__ws_complete_print_answer() {
  local __ws_fallback=0
  if ((${#__ws_complete_results[@]} == 0)) &&
    ((__ws_complete_option_default || __ws_complete_option_bashdefault || __ws_complete_option_dirnames)); then
    __ws_fallback=1
  fi
  builtin printf '%s\0' "$__ws_complete_function" "$__ws_complete_option_filenames" \
    "$__ws_complete_option_nospace" "$__ws_fallback" "${__ws_complete_results[@]}" \
    >&"$__ws_complete_answer_fd"
}

agent_main "$@"; exit
