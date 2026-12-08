# Shared by bin/prevideo and bin/hf: pick a Node >= 22.19 and switch HyperFrames to local-only mode.
# Node comes from PREVIDEO_NODE_BIN (a bin directory), which may be set in a git-ignored .prevideo.env.
if [ -f "$ROOT/.prevideo.env" ]; then
  # shellcheck disable=SC1091
  . "$ROOT/.prevideo.env"
fi
if [ -n "${PREVIDEO_NODE_BIN:-}" ]; then export PATH="$PREVIDEO_NODE_BIN:$PATH"; fi
NODE_V="$(node -p 'process.versions.node' 2>/dev/null || echo 0)"
if ! node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=19)?0:1)' 2>/dev/null; then
  echo "prevideo needs Node >= 22.19 (found ${NODE_V}). Set PREVIDEO_NODE_BIN to a newer Node's bin directory, for example in .prevideo.env." >&2
  exit 1
fi
export HYPERFRAMES_NO_TELEMETRY=1 DO_NOT_TRACK=1 HYPERFRAMES_SKIP_SKILLS=1
