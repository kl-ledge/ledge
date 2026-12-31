cd "$(dirname "$0")" && python3 make.py && node marks.mjs src.html index.html "$(git rev-parse --show-toplevel)"
