#!/usr/bin/env bash
# Puts the promoted build in _site/ and the newest build in _site/test/.
# GitHub Pages replaces the whole site on every deploy, so both are always published together.
set -euo pipefail

# A build is a release with a site.tar.gz attached. Other releases are ignored.
builds=$(gh api --paginate "repos/$GITHUB_REPOSITORY/releases" \
  --jq '.[] | select(.draft | not) | select(any(.assets[]; .name == "site.tar.gz")) | "\(.tag_name) \(.prerelease)"')
test_version=$(awk '{print $1}' <<<"$builds" | sort -V | tail -1)
production_version=$(gh api "repos/$GITHUB_REPOSITORY/releases/latest" --jq .tag_name)

if ! grep -qxF "$production_version false" <<<"$builds"; then
  echo "::error::The latest release ($production_version) has no build. Mark the version production should run as latest."
  exit 1
fi

unpack() {
  mkdir -p "$2" "downloads/$1"
  gh release download "$1" --repo "$GITHUB_REPOSITORY" --pattern site.tar.gz --dir "downloads/$1" --clobber
  tar -xzf "downloads/$1/site.tar.gz" -C "$2"
}

rm -rf _site
unpack "$production_version" _site
unpack "$test_version" _site/test

echo "production=$production_version" >>"$GITHUB_OUTPUT"
echo "test=$test_version" >>"$GITHUB_OUTPUT"
