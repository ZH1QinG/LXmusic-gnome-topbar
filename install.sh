#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# LXMusic Topbar — Install script
#
# Symlinks the extension directory into GNOME Shell's extensions folder,
# compiles the GSettings schema, and enables the extension.
# ---------------------------------------------------------------------------

set -euo pipefail

EXT_UUID="lxmusic-topbar@toside.cn"
EXT_DIR="${HOME}/.local/share/gnome-shell/extensions/${EXT_UUID}"
SCHEMA_DIR="${HOME}/.local/share/glib-2.0/schemas"
SCHEMA_FILE="org.gnome.shell.extensions.lxmusic-topbar.gschema.xml"
SRC_DIR="$(cd "$(dirname "$0")" && pwd)"

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

info()  { echo -e "${GREEN}[INFO]${NC}  $*"; }
warn()  { echo -e "${YELLOW}[WARN]${NC}  $*"; }
error() { echo -e "${RED}[ERROR]${NC} $*"; }

# ---------------------------------------------------------------------------
# 1. Symlink extension directory
# ---------------------------------------------------------------------------
info "Installing ${EXT_UUID}..."

if [ -L "${EXT_DIR}" ] || [ -d "${EXT_DIR}" ]; then
    warn "Removing existing extension at ${EXT_DIR}"
    rm -rf "${EXT_DIR}"
fi

ln -s "${SRC_DIR}" "${EXT_DIR}"
info "Symlinked ${SRC_DIR} → ${EXT_DIR}"

# ---------------------------------------------------------------------------
# 2. Compile schemas
# ---------------------------------------------------------------------------
if [ -f "${SRC_DIR}/schemas/${SCHEMA_FILE}" ]; then
    mkdir -p "${SCHEMA_DIR}"
    cp "${SRC_DIR}/schemas/${SCHEMA_FILE}" "${SCHEMA_DIR}/"
    info "Installed schema to ${SCHEMA_DIR}/${SCHEMA_FILE}"

    if command -v glib-compile-schemas &>/dev/null; then
        glib-compile-schemas "${SCHEMA_DIR}"
        info "Compiled schemas"
    else
        warn "glib-compile-schemas not found — schema not compiled"
    fi
else
    warn "Schema file not found at schemas/${SCHEMA_FILE}"
fi

# ---------------------------------------------------------------------------
# 3. Enable extension
# ---------------------------------------------------------------------------
if command -v gnome-extensions &>/dev/null; then
    if gnome-extensions list 2>/dev/null | grep -q "${EXT_UUID}"; then
        gnome-extensions enable "${EXT_UUID}" 2>/dev/null || true
        info "Extension enabled"
    fi
fi

# ---------------------------------------------------------------------------
# Done
# ---------------------------------------------------------------------------
cat <<EOF

${GREEN}[INFO]${NC}  Install complete!

  Extension UUID : ${EXT_UUID}
  Install path   : ${EXT_DIR}
  Schema path    : ${SCHEMA_DIR}/${SCHEMA_FILE}

${YELLOW}[WARN]${NC}  IMPORTANT: Restart GNOME Shell to load the extension:
  • X11  → Alt+F2, type 'r', press Enter
  • Wayland → Log out and log back in (or restart gnome-shell)

  To view logs:
  journalctl -f -o cat /usr/bin/gnome-shell | grep lxmusic

EOF
