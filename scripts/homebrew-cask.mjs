#!/usr/bin/env node
// Writes the Homebrew cask for a published Mac build:
//   node scripts/homebrew-cask.mjs <version> <sha256 of the .dmg> [repository]
// .github/workflows/homebrew-tap.yml runs it after Desktop publish and pushes
// the result to the tap (docs/desktop-release.md, "Homebrew").
import { fileURLToPath } from "node:url";

const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u;
const SHA256 = /^[0-9a-f]{64}$/u;
const REPOSITORY = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/u;

export function homebrewCask({ version, sha256, repository = "jmsundin/margin-chat" }) {
  if (!VERSION.test(version ?? "")) throw new Error(`Not a version: ${version}`);
  if (!SHA256.test(sha256 ?? "")) throw new Error(`Not a SHA-256: ${sha256}`);
  if (!REPOSITORY.test(repository)) throw new Error(`Not a repository: ${repository}`);
  return `cask "margin-chat" do
  version "${version}"
  sha256 "${sha256}"

  url "https://github.com/${repository}/releases/download/desktop-v#{version}/Margin-Chat-#{version}-mac-universal.dmg",
      verified: "github.com/${repository}/"
  name "Margin Chat"
  desc "Markdown notes with margin notes, maps and AI"
  homepage "https://www.marginchat.com/"

  livecheck do
    url :url
    regex(/^desktop-v(\\d+(?:\\.\\d+)+)$/i)
    strategy :github_latest
  end

  # The app updates itself, so \`brew upgrade\` leaves it alone.
  auto_updates true
  depends_on macos: ">= :monterey"

  app "Margin Chat.app"

  # Margin Chat is signed ad hoc, not notarized by Apple. Homebrew marks the
  # download as quarantined, and macOS would block the first open; installing
  # with brew is the person's choice to trust this app, so the mark is removed
  # from Margin Chat alone.
  postflight do
    system_command "/usr/bin/xattr",
                   args: ["-dr", "com.apple.quarantine", "#{appdir}/Margin Chat.app"],
                   must_succeed: false
  end

  zap trash: [
    "~/Library/Application Support/Margin Chat",
    "~/Library/Caches/com.marginchat.desktop",
    "~/Library/Caches/com.marginchat.desktop.ShipIt",
    "~/Library/Logs/Margin Chat",
    "~/Library/Preferences/com.marginchat.desktop.plist",
    "~/Library/Saved Application State/com.marginchat.desktop.savedState",
  ]
end
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [version, sha256, repository] = process.argv.slice(2);
  try {
    process.stdout.write(homebrewCask({ version: version?.replace(/^desktop-v|^v/u, ""), sha256: sha256?.toLowerCase(), repository }));
  } catch (error) {
    console.error(error.message);
    console.error("Usage: node scripts/homebrew-cask.mjs <version> <sha256> [owner/repo]");
    process.exit(1);
  }
}
