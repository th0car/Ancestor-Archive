read_metadata_tag() {
  local file="$1"
  local tag="$2"
  local value
  if ! value="$(exiftool -s3 -struct "-$tag" "$file")"; then
    echo "ERROR: Failed to read $tag from $file" >&2
    return 1
  fi
  printf '%s' "$value" | tr -d '\r'
}
