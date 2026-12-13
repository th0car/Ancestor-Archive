#!/usr/bin/env bash

set -euo pipefail

if [[ "${1:-}" == "-h" || "${1:-}" == "--help" ]]; then
  echo "Usage: $0 <image.psd> | --photo <id>"
  echo
  echo "Converts a PSD to a flattened TIFF beside the source file."
  exit 0
fi

if [[ "${1:-}" == "--photo" ]]; then
  source "$(dirname -- "${BASH_SOURCE[0]}")/resolve-photo.sh"
  input="$(resolve_photo_input psd "$@")" || exit 2
else
  if [[ $# -ne 1 ]]; then
    echo "Usage: $0 <image.psd> | --photo <id>" >&2
    exit 1
  fi
  input=$1
fi

if [[ ! -f "$input" ]]; then
  echo "Error: input file not found: $input" >&2
  exit 1
fi

if ! command -v magick >/dev/null 2>&1; then
  echo "Error: ImageMagick 'magick' command not found" >&2
  exit 1
fi

case "${input,,}" in
  *.psd) ;;
  *)
    echo "Error: input must be a PSD file" >&2
    exit 1
    ;;
esac

output="${input%.*}.tif"
depth=$(magick identify -format '%z' "$input[0]" 2>/dev/null)

if [[ ! "$depth" =~ ^[0-9]+$ ]]; then
  echo "Error: could not determine color depth for: $input" >&2
  exit 1
fi

printf 'Converting %s -> %s (%s-bit)\n' "$input" "$output" "$depth"

magick "$input[0]" -flatten -depth "$depth" -compress LZW -strip "$output"

printf 'Created: %s\n' "$output"
