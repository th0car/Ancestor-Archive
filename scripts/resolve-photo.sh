resolve_photo_input() {
  local operation="$1"
  shift
  if [[ "${1:-}" != "--photo" || ( $# -ne 2 && $# -ne 4 ) ]]; then
    echo "Usage: --photo <id> [--extension <ext>]" >&2
    return 2
  fi
  local id="$2"
  local extension=""
  if [[ $# -eq 4 ]]; then
    if [[ "$3" != "--extension" || -z "$4" ]]; then
      echo "Usage: --photo <id> [--extension <ext>]" >&2
      return 2
    fi
    extension="$4"
  fi
  local script_dir
  script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
  if [[ -n "$extension" ]]; then
    node "$script_dir/../dist/photo-path-cli.js" "$operation" "$id" "$extension"
  else
    node "$script_dir/../dist/photo-path-cli.js" "$operation" "$id"
  fi
}
