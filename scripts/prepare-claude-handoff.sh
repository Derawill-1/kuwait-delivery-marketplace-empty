#!/usr/bin/env bash
set -euo pipefail

# Create a source-only ZIP and a Claude starter prompt from the current commit.
# Run from anywhere inside the RABTA Git repository in Termux/Linux/macOS.

ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || {
  echo "ERROR: Run this script from inside the RABTA Git repository."
  exit 1
}
cd "$ROOT"

BRANCH="$(git branch --show-current)"
SHORT_SHA="$(git rev-parse --short HEAD)"\nSAFE_BRANCH="${BRANCH//\\//-}"
FULL_SHA="$(git rev-parse HEAD)"
OUT_DIR="$ROOT/claude-handoff"
mkdir -p "$OUT_DIR"

# Prevent obvious credential-bearing files from entering the archive.
if git ls-files | grep -E '(^|/)(\.env($|\.)|.*\.(pem|p12|pfx|jks|keystore)$|.*(service[-_]?role|private[-_]?key|credentials))' >/tmp/rabta-sensitive-files.txt; then
  echo "ERROR: Potentially sensitive tracked files found:"
  cat /tmp/rabta-sensitive-files.txt
  echo "Review/remove or untrack these files before creating an AI handoff archive."
  rm -f /tmp/rabta-sensitive-files.txt
  exit 1
fi
rm -f /tmp/rabta-sensitive-files.txt

ZIP="$OUT_DIR/RABTA-source-$SAFE_BRANCH-$SHORT_SHA.zip"
git archive --format=zip --output="$ZIP" HEAD

cat > "$OUT_DIR/CLAUDE-START-HERE.txt" <<EOF
RABTA PROJECT HANDOFF

Repository: Derawill-1/kuwait-delivery-marketplace-empty
Branch: $BRANCH
Commit: $FULL_SHA

Read these files first:
1. CLAUDE.md
2. docs/RABTA_CLAUDE_HANDOFF.md

Target architecture:
- Rider: native Android and iOS.
- Vendor: website portal plus native Android and iOS.
- Admin: website portal only.
- Shared backend: existing Supabase project.
- Native builds: Codemagic. Do not trigger GitHub Actions.

Do not start coding immediately. First audit the source, routes, native roles,
Supabase migrations/RPCs/RLS, Codemagic workflows and web/native parity.
Do not assume iOS workflows already exist. Do not expose secrets or personal data.
EOF

echo
echo "Claude handoff files created:"
echo "  $ZIP"
echo "  $OUT_DIR/CLAUDE-START-HERE.txt"
echo
echo "Branch: $BRANCH"
echo "Commit: $FULL_SHA"
echo
echo "IMPORTANT: This ZIP contains committed files only. Commit and push desired"
echo "changes first. Review the repository for hardcoded personal data and secrets"
echo "before uploading it to Claude. The ZIP does not contain Git history."
